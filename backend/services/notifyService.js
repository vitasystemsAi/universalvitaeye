/**
 * In-app row always (unless skipped). SMS goes through mailQueue so HTTP never waits on it.
 * Nothing here sends email: email is for OTPs only.
 */
const { Op } = require('sequelize');
const dayjs = require('dayjs');
const logger = require('../config/logger');
const { getNotificationSettings } = require('./notifySettings');
const { enqueue } = require('./mailQueue');
const { isConfigured: smsConfigured } = require('./smsService');
const { dueName, isOldDue } = require('./oldDues');

const asData = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (Buffer.isBuffer(raw)) {
    try {
      return JSON.parse(raw.toString('utf8'));
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') return raw;
  return {};
};

const sentKey = (userId, kind, entityId) => `${Number(userId)}:${kind}:${Number(entityId)}`;

const alreadySent = async ({ userId, type, kind, entityId, hours = 20, sentKeys }) => {
  if (sentKeys) return sentKeys.has(sentKey(userId, kind, entityId));
  const { Notification } = require('../models');
  const rows = await Notification.findAll({
    where: {
      user_id: userId,
      type,
      created_at: { [Op.gte]: dayjs().subtract(hours, 'hour').toDate() },
    },
    attributes: ['id', 'data', 'channel'],
    limit: 40,
  });
  return rows.some((row) => {
    const data = asData(row.data);
    return data.kind === kind && Number(data.entity_id) === Number(entityId);
  });
};

const insertInApp = async ({ userId, title, message, type, data }) => {
  if (!userId) return null;
  const { Notification } = require('../models');
  return Notification.create({
    user_id: userId,
    title,
    message,
    type: type || 'info',
    channel: 'in_app',
    data: data || null,
  });
};

const queueSms = ({ to, text }) => {
  if (!to || !smsConfigured()) return;
  enqueue({ channel: 'sms', to, text, subject: text });
};

/** The tenant lives in the PG's own database, where the same number can be a different person elsewhere. */
const complaintTenant = async (complaint) => {
  const { models } = await require('../helpers/hostelContext').getModelsForHostel(Number(complaint.hostel_id));
  return models.Tenant.findByPk(complaint.tenant_id);
};

const notifyComplaintAssigned = async (complaint) => {
  try {
    const { User, Hostel } = require('../models');
    const prefs = await getNotificationSettings(complaint.hostel_id);
    const tenant = await complaintTenant(complaint);
    const hostel = await Hostel.findByPk(complaint.hostel_id, { attributes: ['id', 'name', 'owner_id'] });
    const tenantUser = tenant?.user_id ? await User.findByPk(tenant.user_id) : null;

    const { assigneesFor, pickAssignee } = require('../helpers/staffScope');
    const assigneeUserId = complaint.assigned_to
      ? pickAssignee(await assigneesFor(complaint.hostel_id), complaint.assigned_to)?.user_id
      : null;
    const assignee = assigneeUserId ? await User.findByPk(assigneeUserId) : null;

    const title = complaint.title || 'Complaint';
    const hostelName = hostel?.name || '';
    const data = { kind: 'complaint_assigned', entity_id: complaint.id, complaint_id: complaint.id };

    if (tenantUser) {
      await insertInApp({
        userId: tenantUser.id,
        title: 'Complaint assigned',
        message: `"${title}" is being looked at${hostelName ? ` at ${hostelName}` : ''}.`,
        type: 'complaint',
        data,
      });
      if (prefs.sms_enabled) {
        queueSms({
          to: tenantUser.phone,
          text: `Vita Stay: your complaint "${title}" has been assigned.`,
        });
      }
    }

    if (assignee && assignee.id !== tenantUser?.id) {
      await insertInApp({
        userId: assignee.id,
        title: 'Complaint assigned to you',
        message: `"${title}"${hostelName ? ` at ${hostelName}` : ''} needs your attention.`,
        type: 'complaint',
        data,
      });
    }
  } catch (err) {
    logger.warn(`notifyComplaintAssigned failed: ${err.message}`);
  }
};

const notifyComplaintResolved = async (complaint) => {
  try {
    const { User, Hostel } = require('../models');
    const prefs = await getNotificationSettings(complaint.hostel_id);
    const tenant = await complaintTenant(complaint);
    const hostel = await Hostel.findByPk(complaint.hostel_id, { attributes: ['id', 'name'] });
    const tenantUser = tenant?.user_id ? await User.findByPk(tenant.user_id) : null;
    if (!tenantUser) return;

    const title = complaint.title || 'Complaint';
    const data = { kind: 'complaint_resolved', entity_id: complaint.id, complaint_id: complaint.id };
    await insertInApp({
      userId: tenantUser.id,
      title: 'Complaint resolved',
      message: `"${title}" is marked done. Open your room issues and tell us if it is fixed.`,
      type: 'complaint',
      data,
    });
    if (prefs.sms_enabled) {
      queueSms({
        to: tenantUser.phone,
        text: `Vita Stay: your complaint "${title}" is resolved.`,
      });
    }
  } catch (err) {
    logger.warn(`notifyComplaintResolved failed: ${err.message}`);
  }
};

/** During the 3-day gate grace, warn about the hold date instead of repeating the due-date reminder. */
const rentNoticeKind = (daysPastDue, graceDays = 3) => {
  if (daysPastDue >= 0 && daysPastDue <= graceDays) return 'gate_grace';
  return 'rent_due';
};

const notifyGateGrace = async ({ user, invoice, hostelName, prefs, payBy, sentKeys }) => {
  if (!user?.id) return false;
  const kind = 'gate_grace';
  if (await alreadySent({
    userId: user.id, type: 'rent', kind, entityId: invoice.id, sentKeys,
  })) return false;

  const dueDate = dayjs(invoice.due_date).format('DD MMM YYYY');
  const payByLabel = dayjs(payBy).format('DD MMM YYYY');
  const balance = Math.max(0, Number(invoice.total_amount || 0) - Number(invoice.paid_amount || 0));
  const amount = balance.toFixed(2);
  const data = { kind, entity_id: invoice.id, rent_payment_id: invoice.id, pay_by: payBy };

  await insertInApp({
    userId: user.id,
    title: 'Pay before the gate holds',
    message: `₹${amount} was due ${dueDate}. The gate stays open until ${payByLabel}.`,
    type: 'rent',
    data,
  });
  if (prefs.sms_enabled) {
    queueSms({
      to: user.phone,
      text: `Vita Stay: ₹${amount} is in the grace period. Pay by ${payByLabel} or the gate will hold your face.`,
    });
  }
  return true;
};

const notifyRentReceipt = async (payment) => {
  try {
    if (!payment || payment.status !== 'paid') return false;
    const master = require('../models');
    const hostelRow = await master.Hostel.findByPk(payment.hostel_id, { attributes: ['id', 'name', 'database_name'] });
    const { opsFor } = require('./gateSync');
    const ops = await opsFor(hostelRow);
    const tenant = payment.tenant?.user_id
      ? payment.tenant
      : await ops.Tenant.findByPk(payment.tenant_id);
    if (!tenant?.user_id) return false;
    const user = await master.User.findByPk(tenant.user_id);
    if (!user) return false;
    if (await alreadySent({
      userId: user.id, type: 'rent', kind: 'rent_receipt', entityId: payment.id, hours: 48,
    })) return false;
    const prefs = await getNotificationSettings(payment.hostel_id);
    const month = payment.month_year
      ? dueName(payment)
      : dayjs(payment.paid_date || undefined).format('MMM YYYY');
    const amount = Number(payment.paid_amount || 0).toFixed(2);
    const receiptNumber = payment.receipt_number || payment.invoice_number || '';
    await insertInApp({
      userId: user.id,
      title: 'Rent received',
      message: `₹${amount} received${receiptNumber ? ` · ${receiptNumber}` : ''}.`,
      type: 'rent',
      data: { kind: 'rent_receipt', entity_id: payment.id, rent_payment_id: payment.id },
    });
    if (prefs.sms_enabled) {
      queueSms({
        to: user.phone,
        text: `Vita Stay: received ₹${amount} for ${month}.${receiptNumber ? ` Receipt ${receiptNumber}.` : ''}`,
      });
    }
    return true;
  } catch (err) {
    logger.warn(`Rent receipt notice skipped: ${err.message}`);
    return false;
  }
};

const notifyRentDue = async ({ user, invoice, hostelName, prefs, sentKeys }) => {
  if (!user?.id) return false;
  const kind = 'rent_due';
  if (await alreadySent({
    userId: user.id,
    type: 'rent',
    kind,
    entityId: invoice.id,
    sentKeys,
  })) return false;

  const dueDate = dayjs(invoice.due_date).format('DD MMM YYYY');
  const balance = Math.max(
    0,
    Number(invoice.total_amount || 0) - Number(invoice.paid_amount || 0)
  );
  const amount = balance.toFixed(2);
  const data = { kind, entity_id: invoice.id, rent_payment_id: invoice.id };

  await insertInApp({
    userId: user.id,
    title: isOldDue(invoice) ? 'Old due' : 'Rent due',
    message: `₹${amount} due on ${dueDate}${hostelName ? ` · ${hostelName}` : ''}.`,
    type: 'rent',
    data,
  });

  if (prefs.sms_enabled) {
    queueSms({
      to: user.phone,
      text: `Vita Stay: ${isOldDue(invoice) ? 'old due' : 'rent'} ₹${amount} is due on ${dueDate}. Pay in the tenant portal.`,
    });
  }
  return true;
};

const sendDueRentNotices = async (db) => {
  const master = require('../models');
  const models = db || master;
  const unpaid = await models.RentPayment.findAll({
    where: { status: { [Op.in]: ['pending', 'partial', 'overdue'] } },
    include: [{ model: models.Tenant, as: 'tenant' }],
  });

  const userIds = [...new Set(unpaid.map((invoice) => invoice.tenant?.user_id).filter(Boolean))];
  const hostelIds = [...new Set(unpaid.map((invoice) => invoice.hostel_id).filter(Boolean))];
  const [users, hostels, recent] = userIds.length ? await Promise.all([
    master.User.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'phone'] }),
    master.Hostel.findAll({ where: { id: { [Op.in]: hostelIds } }, attributes: ['id', 'name'] }),
    master.Notification.findAll({
      where: {
        user_id: { [Op.in]: userIds },
        type: 'rent',
        created_at: { [Op.gte]: dayjs().subtract(20, 'hour').toDate() },
      },
      attributes: ['user_id', 'data'],
    }),
  ]) : [[], [], []];
  const userById = new Map(users.map((user) => [Number(user.id), user]));
  const hostelById = new Map(hostels.map((hostel) => [Number(hostel.id), hostel]));
  const sentKeys = new Set(recent.map((row) => {
    const data = asData(row.data);
    return sentKey(row.user_id, data.kind, data.entity_id);
  }));

  const prefsByHostel = new Map();
  let sent = 0;
  const today = dayjs().startOf('day');

  for (const invoice of unpaid) {
    const hostelId = invoice.hostel_id;
    if (!prefsByHostel.has(hostelId)) {
      prefsByHostel.set(hostelId, await getNotificationSettings(hostelId));
    }
    const prefs = prefsByHostel.get(hostelId);
    const due = dayjs(invoice.due_date).startOf('day');
    const daysUntil = due.diff(today, 'day');
    const daysPastDue = today.diff(due, 'day');
    const { GATE_GRACE_DAYS } = require('./gateRules');
    if (daysPastDue < 0 && daysUntil > prefs.rent_reminder_days) continue;

    const tenant = invoice.tenant;
    if (!tenant?.user_id) continue;
    const user = userById.get(Number(tenant.user_id));
    if (!user) continue;
    const hostel = hostelById.get(Number(hostelId));
    const hostelName = hostel?.name || '';
    const did = rentNoticeKind(daysPastDue, GATE_GRACE_DAYS) === 'gate_grace'
      ? await notifyGateGrace({
        user,
        invoice,
        hostelName,
        prefs,
        sentKeys,
        payBy: due.add(GATE_GRACE_DAYS, 'day').format('YYYY-MM-DD'),
      })
      : await notifyRentDue({ user, invoice, hostelName, prefs, sentKeys });
    if (did) sent += 1;
  }
  if (sent) logger.info(`Rent reminders queued for ${sent} invoice(s)`);
  return sent;
};

const sendTestRentReminder = async (owner) => {
  await insertInApp({
    userId: owner.id,
    title: 'Test rent reminder',
    message: 'Sample rent due notice. Tenants were not notified.',
    type: 'rent',
    data: { kind: 'rent_due_test' },
  });
  return { user_id: owner.id };
};

const notifyUser = async ({
  userId,
  title,
  message,
  type = 'info',
  kind,
  entityId,
  hours = 24,
  extraData,
}) => {
  if (!userId) return false;
  if (await alreadySent({ userId, type, kind, entityId, hours })) return false;
  await insertInApp({
    userId,
    title,
    message,
    type,
    data: { kind, entity_id: entityId, ...(extraData || {}) },
  });
  return true;
};

const OCCUPANCY_LABELS = {
  single: 'Single',
  double: 'Double',
  triple: 'Triple',
  dormitory: 'Dormitory',
};

const occupancyOf = (booking) => {
  const raw = String(booking.room_type || '').trim();
  if (!raw) return 'a bed';
  return OCCUPANCY_LABELS[raw.toLowerCase()] || raw;
};

const rupeeOf = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  return v.toFixed(2);
};

const payableOf = (booking) => rupeeOf(
  (Number(booking.amount_due) || 0) + (Number(booking.deposit_due) || 0)
);

const loadBookingParties = async (booking) => {
  const { User, Hostel } = require('../models');
  const hostel = await Hostel.findByPk(booking.hostel_id, {
    attributes: ['id', 'owner_id', 'name'],
  });
  const owner = hostel?.owner_id ? await User.findByPk(hostel.owner_id) : null;
  const seeker = booking.seeker_user_id ? await User.findByPk(booking.seeker_user_id) : null;
  const vars = {
    hostel: booking.listing_name || hostel?.name || '',
    occupancy: occupancyOf(booking),
    amount: payableOf(booking),
  };
  return { hostel, owner, seeker, vars };
};

const pingBookingUser = async (user, booking, spec) => {
  if (!user) return false;
  return notifyUser({
    userId: user.id,
    title: spec.title,
    message: spec.message,
    type: spec.type || 'info',
    kind: spec.kind,
    entityId: booking.id,
    hours: spec.hours,
    extraData: { booking_id: booking.id },
  });
};

const notifyBookingRequested = async (booking) => {
  try {
    const { owner, seeker, vars } = await loadBookingParties(booking);
    const summary = `${booking.code} · ${vars.occupancy} at ${vars.hostel}${vars.amount ? ` · ₹${vars.amount}` : ''}`;
    const seekerOk = await pingBookingUser(seeker, booking, {
      title: 'Request received',
      message: `We received ${booking.code} at ${vars.hostel || 'the PG'}. The PG will confirm or decline. You are not a resident until they confirm.`,
      type: 'info',
      kind: 'booking_requested',
    });
    const ownerOk = await pingBookingUser(owner, booking, {
      title: 'New booking request',
      message: summary,
      type: 'info',
      kind: 'booking_requested',
    });
    return Boolean(seekerOk || ownerOk);
  } catch (err) {
    logger.warn(`Booking request notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingConfirmed = async (booking) => {
  try {
    const { owner, seeker, vars } = await loadBookingParties(booking);
    const seekerOk = await pingBookingUser(seeker, booking, {
      title: 'Booking accepted',
      message: `${vars.hostel || 'The PG'} accepted ${booking.code}. You are now on the hostel roll. First rent/deposit is on your ledger.`,
      type: 'success',
      kind: 'booking_confirmed',
    });
    const ownerOk = await pingBookingUser(owner, booking, {
      title: 'Booking confirmed',
      message: `You confirmed ${booking.code} at ${vars.hostel}. The guest is on the hostel roll.`,
      type: 'success',
      kind: 'booking_confirmed',
    });
    return Boolean(seekerOk || ownerOk);
  } catch (err) {
    logger.warn(`Booking confirm notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingRejected = async (booking) => {
  try {
    const { owner, seeker, vars } = await loadBookingParties(booking);
    const reason = booking.reject_reason || '';
    const seekerOk = await pingBookingUser(seeker, booking, {
      title: 'Booking declined',
      message: `${vars.hostel || 'The PG'} declined ${booking.code}. ${reason}`.trim(),
      type: 'warning',
      kind: 'booking_rejected',
    });
    const ownerOk = await pingBookingUser(owner, booking, {
      title: 'Booking declined',
      message: `You declined ${booking.code} at ${vars.hostel}. That bed is vacant again.`,
      type: 'info',
      kind: 'booking_rejected',
    });
    return Boolean(seekerOk || ownerOk);
  } catch (err) {
    logger.warn(`Booking reject notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingCancelled = async (booking) => {
  try {
    const { owner, vars } = await loadBookingParties(booking);
    return pingBookingUser(owner, booking, {
      title: 'Booking cancelled',
      message: `A guest cancelled ${booking.code} at ${vars.hostel}.`,
      type: 'info',
      kind: 'booking_cancelled',
    });
  } catch (err) {
    logger.warn(`Booking cancel notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingPaid = async (booking) => {
  try {
    const { owner, vars } = await loadBookingParties(booking);
    return pingBookingUser(owner, booking, {
      title: 'Booking paid',
      message: `${booking.code} at ${vars.hostel} is paid. Confirm to put them on the roll.`,
      type: 'success',
      kind: 'booking_paid',
    });
  } catch (err) {
    logger.warn(`Booking paid notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingDisplaced = async (booking) => {
  try {
    const { seeker, vars } = await loadBookingParties(booking);
    return pingBookingUser(seeker, booking, {
      title: 'Bed taken by walk-in',
      message: `${vars.hostel || 'The PG'} assigned that bed to a walk-in. ${booking.code} is cancelled.`,
      type: 'warning',
      kind: 'booking_displaced',
    });
  } catch (err) {
    logger.warn(`Booking displace notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingRefunded = async (booking, refund) => {
  try {
    const { owner, seeker, vars } = await loadBookingParties(booking);
    const amount = Number(refund?.amount) || 0;
    const retained = Number(refund?.retained_amount) || 0;
    const seekerOk = await pingBookingUser(seeker, booking, {
      title: amount > 0.009 ? 'Refund issued' : 'Booking cancelled',
      message: amount > 0.009
        ? `${booking.code}: ₹${amount.toFixed(2)} is being returned${retained > 0.009 ? ` (₹${retained.toFixed(2)} kept as cancellation fee)` : ''}.`
        : `${booking.code} was cancelled. No refund was due under the cancellation policy.`,
      type: 'info',
      kind: 'booking_refunded',
    });
    const ownerOk = amount > 0.009
      ? await pingBookingUser(owner, booking, {
        title: 'Refund issued',
        message: `Refund of ₹${amount.toFixed(2)} for ${booking.code} at ${vars.hostel}. Subtracted from your payout.`,
        type: 'info',
        kind: 'booking_refunded',
      })
      : false;
    return Boolean(seekerOk || ownerOk);
  } catch (err) {
    logger.warn(`Booking refund notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingPaymentFailed = async (booking) => {
  try {
    const { seeker, vars } = await loadBookingParties(booking);
    return pingBookingUser(seeker, booking, {
      title: 'Payment did not go through',
      message: `${booking.code} at ${vars.hostel || 'the PG'} was not paid. That bed is free again.`,
      type: 'warning',
      kind: 'booking_payment_failed',
    });
  } catch (err) {
    logger.warn(`Booking payment-failed notify skipped: ${err.message}`);
    return false;
  }
};

const notifyBookingHoldExpired = async (booking) => {
  try {
    const { owner, seeker, vars } = await loadBookingParties(booking);
    const seekerOk = await pingBookingUser(seeker, booking, {
      title: 'Bed hold ended',
      message: `Your hold at ${vars.hostel || 'the PG'} expired. That bed is free for someone else.`,
      type: 'warning',
      kind: 'booking_hold_expired',
      hours: 72,
    });
    const ownerOk = await pingBookingUser(owner, booking, {
      title: 'Booking hold ended',
      message: `${booking.code} at ${vars.hostel} expired. That bed is vacant again.`,
      type: 'info',
      kind: 'booking_hold_expired',
      hours: 72,
    });
    return Boolean(seekerOk || ownerOk);
  } catch (err) {
    logger.warn(`Booking hold expiry notify skipped: ${err.message}`);
    return false;
  }
};

module.exports = {
  notifyComplaintAssigned,
  notifyComplaintResolved,
  notifyRentDue,
  notifyRentReceipt,
  notifyGateGrace,
  rentNoticeKind,
  notifyBookingHoldExpired,
  notifyBookingRefunded,
  notifyBookingPaymentFailed,
  notifyBookingPaid,
  notifyBookingDisplaced,
  notifyBookingRequested,
  notifyBookingConfirmed,
  notifyBookingRejected,
  notifyBookingCancelled,
  sendDueRentNotices,
  sendTestRentReminder,
  alreadySent,
  notifyUser,
};
