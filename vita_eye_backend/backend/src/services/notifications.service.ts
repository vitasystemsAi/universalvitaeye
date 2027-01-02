import { Op, type WhereOptions } from 'sequelize';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { redis } from '../config/redis';
import { Camera, DetectionEvent, Notification, RegisteredPerson, Role, User, UserDevice } from '../models';
import { resolveTenant } from './tenancy.service';
import type { NotificationChannel } from '../models/Notification';
import { enqueueNotification } from '../jobs/queues';
import { emitToUser } from '../sockets/emitter';
import { AppError } from '../utils/errors';
import { pageMeta } from '../utils/http';
import { alertKind, SUSPENDED_TITLE, UNRECOGNIZED_TITLE } from '../utils/alertKind';
import { suspensionKind } from '../utils/suspension';
import { audit } from './audit.service';
import { emailConfigured } from './email.service';
import { pushUnavailableReason } from './push.service';
import { getSettings, updateSettings } from './settings.service';
import type { AuthContext } from '../types/auth';

export function eventLink(eventId: string) {
  return `${env.PUBLIC_APP_URL.replace(/\/$/, '')}/events/${eventId}`;
}

function presentNotification(n: Notification) {
  return {
    id: n.id,
    eventId: n.eventId,
    channel: n.channel,
    kind: alertKind(n.title),
    title: n.title,
    message: n.message,
    deliveryStatus: n.deliveryStatus,
    attempts: n.attempts,
    lastError: n.lastError,
    sentAt: n.sentAt,
    readAt: n.readAt,
    createdAt: n.createdAt,
  };
}

async function recipientsFor(organizationId: string, roles: string[], site: string | null) {
  const users = await User.findAll({
    where: { organizationId, status: 'ACTIVE' },
    include: [{ model: Role, as: 'role', where: { name: { [Op.in]: roles } } }],
  });
  return users.filter((u) => !u.siteScope?.length || (site !== null && u.siteScope.includes(site)));
}

/** Initial state for non-in-app channels; unavailable providers are recorded honestly as SKIPPED. */
function channelState(channel: NotificationChannel, userId: string, withDevices: ReadonlySet<string>): { status: 'PENDING' | 'SKIPPED'; reason?: string } {
  if (channel === 'EMAIL') {
    return emailConfigured() ? { status: 'PENDING' } : { status: 'SKIPPED', reason: 'SMTP not configured' };
  }
  if (channel === 'PUSH') {
    const reason = pushUnavailableReason();
    if (reason) return { status: 'SKIPPED', reason };
    return withDevices.has(userId) ? { status: 'PENDING' } : { status: 'SKIPPED', reason: 'No registered push devices' };
  }
  return { status: 'PENDING' };
}

/** Which of these people have a device registered for push, in one query. */
async function usersWithDevices(userIds: string[], channels: NotificationChannel[]): Promise<Set<string>> {
  if (!userIds.length || !channels.includes('PUSH') || pushUnavailableReason()) return new Set();
  const rows = await UserDevice.findAll({ where: { userId: { [Op.in]: userIds } }, attributes: ['userId'] });
  return new Set(rows.map((row) => row.userId));
}

async function createAndDispatch(
  userIds: string[],
  eventId: string | null,
  channels: NotificationChannel[],
  title: string,
  message: string,
) {
  let created = 0;
  const withDevices = await usersWithDevices(userIds, channels);
  for (const userId of userIds) {
    for (const channel of channels) {
      const state = channel === 'IN_APP' ? { status: 'SENT' as const } : channelState(channel, userId, withDevices);
      let row: Notification;
      try {
        row = await Notification.create({
          userId,
          eventId,
          channel,
          title,
          message,
          deliveryStatus: state.status,
          lastError: 'reason' in state ? (state.reason ?? null) : null,
          sentAt: channel === 'IN_APP' ? new Date() : null,
          attempts: channel === 'IN_APP' ? 1 : 0,
        });
      } catch (err) {
        if ((err as Error).name === 'SequelizeUniqueConstraintError') continue; // already notified for this event
        throw err;
      }
      created++;
      if (channel === 'IN_APP') emitToUser(userId, 'notification:new', presentNotification(row));
      else if (row.deliveryStatus === 'PENDING') {
        await enqueueNotification(row.id, alertKind(title) === 'SUSPENDED').catch((e) =>
          logger.error({ err: (e as Error).message, notificationId: row.id }, 'Failed to enqueue notification (will remain PENDING)'),
        );
      }
    }
  }
  return created;
}

/** Midnight at the start of `at` in an IANA time zone, as a UTC instant. */
function startOfZonedDay(timeZone: string, at: Date): Date {
  let zone = timeZone || 'UTC';
  try {
    Intl.DateTimeFormat(undefined, { timeZone: zone });
  } catch {
    zone = 'UTC';
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour) === 24 ? 0 : Number(parts.hour);
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const zonedAsUtc = Date.UTC(year, month - 1, day, hour, Number(parts.minute), Number(parts.second));
  const offsetMs = zonedAsUtc - at.getTime();
  return new Date(Date.UTC(year, month - 1, day) - offsetMs);
}

/** Unrecognized faces recorded today, including `at`. Only double-verified events are stored. */
export async function countUnrecognizedToday(organizationId: string, at: Date): Promise<number> {
  const tenant = await resolveTenant(organizationId);
  const from = startOfZonedDay(tenant?.timezone || 'UTC', at);
  return DetectionEvent.count({
    where: { organizationId, eventType: 'UNKNOWN', eventTimestamp: { [Op.gte]: from } },
  });
}

/**
 * Called after a detection event has been committed. Never throws: notification problems must
 * not affect the persisted event.
 */
export async function notifyForEvent(event: DetectionEvent, camera: Camera, unrecognizedToday?: number) {
  try {
    const settings = await getSettings(event.organizationId);
    const n = settings.notifications;
    const suspension = suspensionKind(event.resolution);
    const eligible =
      (event.eventType === 'UNKNOWN' && n.unknownAlerts) ||
      (event.eventType === 'UNCERTAIN' && n.uncertainAlerts) ||
      (suspension !== null && n.suspendedAlerts);
    if (!eligible) return;

    if (n.alertCooldownSec > 0) {
      // Each suspended person has their own cooldown, so one does not hide another.
      const about = suspension ? `SUSPENDED:${event.registeredPersonId}` : event.eventType;
      const ok = await redis.set(`vita:alert:cooldown:${camera.id}:${about}`, event.id, 'EX', n.alertCooldownSec, 'NX');
      if (!ok) {
        logger.info({ eventId: event.id }, 'Alert suppressed by cooldown (event persisted)');
        return;
      }
    }

    const channels: NotificationChannel[] = [];
    if (n.channels.inApp) channels.push('IN_APP');
    // Suspended people are an app and web alert only.
    if (n.channels.email && !suspension) channels.push('EMAIL');
    if (n.channels.push) channels.push('PUSH');
    if (!channels.length) return;

    const recipients = await recipientsFor(event.organizationId, n.recipientRoles, camera.site);
    const when = event.eventTimestamp.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const place = `${camera.location}${camera.site ? ` (${camera.site})` : ''}`;
    if (suspension) {
      const person = event.registeredPersonId
        ? await RegisteredPerson.findByPk(event.registeredPersonId, { attributes: ['id', 'personName', 'department'] })
        : null;
      const who = `${person?.personName ?? 'A suspended person'}${person?.department ? ` (${person.department})` : ''}`;
      await createAndDispatch(
        recipients.map((u) => u.id),
        event.id,
        channels,
        `${SUSPENDED_TITLE} — ${camera.cameraName}`,
        `${who} is suspended${suspension === 'RENT_DUE' ? ' for unpaid rent' : ''} and was seen at ${place} on ${when}. Review: ${eventLink(event.id)}`,
      );
      return;
    }
    let tally: number | undefined;
    if (event.eventType === 'UNKNOWN') {
      try {
        tally = unrecognizedToday ?? (await countUnrecognizedToday(event.organizationId, event.eventTimestamp));
      } catch (err) {
        logger.warn({ err, eventId: event.id }, 'Unrecognized tally unavailable; notification will omit the count');
      }
    }
    const label = event.eventType === 'UNKNOWN' ? UNRECOGNIZED_TITLE : 'Uncertain detection requires review';
    const title = `${label} — ${camera.cameraName}`;
    const verified = event.eventType === 'UNKNOWN' ? ' Confirmed on sight.' : '';
    const countLine = tally != null ? ` Unrecognized today: ${tally}.` : '';
    const message = `${label} at ${place} on ${when}.${verified}${countLine} Event ID: ${event.id}. Review: ${eventLink(event.id)}`;
    await createAndDispatch(recipients.map((u) => u.id), event.id, channels, title, message);
  } catch (err) {
    logger.error({ err, eventId: event.id }, 'Notification orchestration failed (event remains persisted)');
  }
}

/** Tells the administrators, in the app and by email, about a privacy request. Not sent by push. */
export async function notifyPrivacyAdmins(organizationId: string, title: string, message: string) {
  try {
    const admins = await User.findAll({
      where: { organizationId, status: 'ACTIVE' },
      include: [{ model: Role, as: 'role', where: { name: { [Op.in]: ['SUPER_ADMIN', 'SECURITY_ADMIN'] } } }],
    });
    await createAndDispatch(admins.map((user) => user.id), null, ['IN_APP', 'EMAIL'], title, message);
  } catch (err) {
    logger.error({ err, organizationId }, 'Privacy request saved, but administrators could not be notified');
  }
}

export async function listMine(ctx: AuthContext, q: { page: number; pageSize: number; unread?: boolean; kind?: 'SUSPENDED' | 'UNRECOGNIZED' | 'NOT_SUSPENDED' }) {
  const where: WhereOptions<Notification> = { userId: ctx.userId, channel: 'IN_APP' };
  if (q.unread) Object.assign(where, { readAt: null });
  if (q.kind === 'SUSPENDED') Object.assign(where, { title: { [Op.startsWith]: SUSPENDED_TITLE } });
  if (q.kind === 'UNRECOGNIZED') Object.assign(where, { title: { [Op.startsWith]: UNRECOGNIZED_TITLE } });
  if (q.kind === 'NOT_SUSPENDED') Object.assign(where, { title: { [Op.notLike]: `${SUSPENDED_TITLE}%` } });
  const [{ rows, count }, unread] = await Promise.all([
    Notification.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: q.pageSize, offset: (q.page - 1) * q.pageSize }),
    Notification.count({ where: { userId: ctx.userId, channel: 'IN_APP', readAt: null } }),
  ]);
  return { items: rows.map(presentNotification), meta: pageMeta(q.page, q.pageSize, count), unread };
}

export async function markRead(ctx: AuthContext, id: string) {
  const [n] = await Notification.update({ readAt: new Date() }, { where: { id, userId: ctx.userId, readAt: null } });
  if (!n && !(await Notification.findOne({ where: { id, userId: ctx.userId } }))) throw AppError.notFound('Notification');
}

export async function markAllRead(ctx: AuthContext) {
  const [n] = await Notification.update({ readAt: new Date() }, { where: { userId: ctx.userId, channel: 'IN_APP', readAt: null } });
  return n;
}

export async function deliveryLogs(
  ctx: AuthContext,
  q: { page: number; pageSize: number; channel?: NotificationChannel; status?: string; eventId?: string },
) {
  const where: WhereOptions<Notification> = {};
  if (q.channel) Object.assign(where, { channel: q.channel });
  if (q.status) Object.assign(where, { deliveryStatus: q.status });
  if (q.eventId) Object.assign(where, { eventId: q.eventId });
  const { rows, count } = await Notification.findAndCountAll({
    where,
    include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email'], where: { organizationId: ctx.organizationId } }],
    order: [['createdAt', 'DESC']],
    limit: q.pageSize,
    offset: (q.page - 1) * q.pageSize,
  });
  return {
    items: rows.map((n) => ({ ...presentNotification(n), recipient: n.user ? { id: n.user.id, name: n.user.name, email: n.user.email } : null })),
    meta: pageMeta(q.page, q.pageSize, count),
  };
}

export async function getNotificationSettings(ctx: AuthContext) {
  const s = await getSettings(ctx.organizationId);
  return {
    ...s.notifications,
    knownCooldownSec: s.events.knownCooldownSec,
    unknownCooldownSec: s.events.unknownCooldownSec,
    providers: { email: emailConfigured(), push: !pushUnavailableReason(), pushReason: pushUnavailableReason() },
  };
}

export async function patchNotificationSettings(
  ctx: AuthContext,
  patch: { knownCooldownSec?: number; unknownCooldownSec?: number } & Record<string, unknown>,
  ip: string | null,
) {
  const { knownCooldownSec, unknownCooldownSec, ...notifications } = patch;
  const events: Record<string, number> = {};
  if (knownCooldownSec !== undefined) events.knownCooldownSec = knownCooldownSec;
  if (unknownCooldownSec !== undefined) events.unknownCooldownSec = unknownCooldownSec;
  await updateSettings(ctx.organizationId, { notifications, events }, { userId: ctx.userId, ip }, 'NOTIFICATION_SETTINGS_UPDATED');
  return getNotificationSettings(ctx);
}

export async function sendTest(ctx: AuthContext, ip: string | null) {
  const s = await getSettings(ctx.organizationId);
  const channels: NotificationChannel[] = ['IN_APP'];
  if (s.notifications.channels.email) channels.push('EMAIL');
  if (s.notifications.channels.push) channels.push('PUSH');
  const ts = new Date();
  const created = await createAndDispatch(
    [ctx.userId],
    null,
    channels,
    'VITA EYE test notification',
    `This is a test notification requested by ${ctx.name} at ${ts.toISOString()}. No detection event is associated with it.`,
  );
  await audit({ organizationId: ctx.organizationId, userId: ctx.userId, action: 'NOTIFICATION_TEST_SENT', entityType: 'notification', ipAddress: ip, metadata: { channels } });
  const rows = await Notification.findAll({ where: { userId: ctx.userId, eventId: null, createdAt: { [Op.gte]: new Date(ts.getTime() - 1000) } }, order: [['createdAt', 'DESC']], limit: channels.length });
  return { created, notifications: rows.map(presentNotification) };
}

export async function registerDevice(ctx: AuthContext, token: string, userAgent: string | null) {
  const existing = await UserDevice.findOne({ where: { fcmToken: token } });
  if (existing) {
    await existing.update({ userId: ctx.userId, userAgent: userAgent?.slice(0, 255) ?? null });
    return;
  }
  await UserDevice.create({ userId: ctx.userId, fcmToken: token, userAgent: userAgent?.slice(0, 255) ?? null });
}

/** Removes a push token of the signed-in user (called on logout so the device stops receiving alerts). */
export async function unregisterDevice(ctx: AuthContext, token: string) {
  await UserDevice.destroy({ where: { fcmToken: token, userId: ctx.userId } });
}

export { presentNotification };
