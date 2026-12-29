/**
 * Persist Vita Eye events, then deliver them with HMAC and backoff.
 * Callers never wait on Vita Eye; a down receiver leaves the row pending.
 */
const crypto = require('crypto');
const { Op } = require('sequelize');
const logger = require('../config/logger');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { mobileDigits } = require('./eyeStanding');

const MAX_ATTEMPTS = 12;
const BACKOFF_MS = [15, 30, 60, 120, 300, 900, 1800, 3600, 7200, 14400, 21600, 43200]
  .map((seconds) => seconds * 1000);

let timer = null;
let draining = false;

const master = () => require('../models');

const signPayload = (secret, timestamp, rawBody) => crypto
  .createHmac('sha256', String(secret || ''))
  .update(`${timestamp}.${rawBody}`)
  .digest('hex');

const backoffMs = (attempts) => BACKOFF_MS[Math.min(Math.max(attempts, 1), BACKOFF_MS.length) - 1];

async function tenantSnapshot(hostelId, tenantId) {
  const { Hostel, User } = master();
  const hostel = await Hostel.findByPk(hostelId);
  if (!hostel) return null;
  const ctx = await getModelsForHostel(hostel);
  const tenant = await ctx.models.Tenant.findByPk(tenantId, {
    include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number'], required: false }],
  });
  if (!tenant) return { hostel, tenant: null, user: null };
  const user = tenant.user_id
    ? await User.findByPk(tenant.user_id, { attributes: ['id', 'first_name', 'last_name', 'phone'] })
    : null;
  const name = String(tenant.full_name || '').trim()
    || [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim()
    || `Tenant ${tenant.id}`;
  return {
    hostel,
    tenant: {
      stayTenantId: tenant.id,
      name,
      roomNumber: tenant.room?.room_number || '',
      mobile: mobileDigits(user?.phone),
      status: tenant.status,
    },
    user,
  };
}

async function enqueue(hostelId, eventType, payload) {
  try {
    const { VitaEyeOutbox } = master();
    if (!VitaEyeOutbox) return null;
    const eventId = crypto.randomUUID();
    const body = {
      id: eventId,
      type: eventType,
      occurredAt: new Date().toISOString(),
      hostelId: Number(hostelId),
      ...payload,
    };
    const row = await VitaEyeOutbox.create({
      event_id: eventId,
      hostel_id: hostelId,
      event_type: eventType,
      payload: body,
      status: 'pending',
      attempts: 0,
      next_attempt_at: new Date(),
    });
    setImmediate(() => {
      drainOutbox().catch((err) => logger.warn(`Vita Eye outbox drain skipped: ${err.message}`));
    });
    return row;
  } catch (err) {
    logger.warn(`Vita Eye outbox enqueue failed: ${err.message}`);
    return null;
  }
}

async function emitTenantEvent(hostelId, tenantId, eventType, extra = {}) {
  try {
    const snap = await tenantSnapshot(hostelId, tenantId);
    if (!snap?.hostel) return null;
    const previousMobile = extra.previousMobile ? mobileDigits(extra.previousMobile) : null;
    return enqueue(hostelId, eventType, {
      hostelCode: snap.hostel.eye_link_code || null,
      tenant: snap.tenant ? { ...snap.tenant, previousMobile } : snap.tenant,
    });
  } catch (err) {
    logger.warn(`Vita Eye tenant event skipped: ${err.message}`);
    return null;
  }
}

async function emitGateEvent(pass, eventType, extra = {}) {
  try {
    if (!pass || pass.person_type !== 'resident') return null;
    const snap = await tenantSnapshot(pass.hostel_id, pass.person_id);
    return enqueue(pass.hostel_id, eventType, {
      hostelCode: snap?.hostel?.eye_link_code || null,
      tenant: snap?.tenant || { stayTenantId: pass.person_id },
      gate: {
        access: pass.access,
        holdReason: pass.hold_reason || null,
        exemptionUntil: pass.exemption_until || null,
        ...extra,
      },
    });
  } catch (err) {
    logger.warn(`Vita Eye gate event skipped: ${err.message}`);
    return null;
  }
}

/** A retried event may be hours old. Send the gate state as it is now, so a paid person is not suspended again. */
async function currentPayload(row) {
  const { payload } = row;
  const tenantId = Number(payload?.tenant?.stayTenantId);
  if (!payload?.gate || !tenantId) return payload;
  const pass = await master().GatePass.findOne({
    where: { hostel_id: row.hostel_id, person_type: 'resident', person_id: tenantId },
    order: [['updatedAt', 'DESC']],
  });
  if (!pass) return payload;
  return {
    ...payload,
    gate: {
      ...payload.gate,
      access: pass.access,
      holdReason: pass.hold_reason || null,
      exemptionUntil: pass.exemption_until || null,
    },
  };
}

let warnedNoUrl = false;

async function deliver(row) {
  const client = require('./vitaEyeClient');
  const secret = String(process.env.VITA_LINK_SECRET || '').trim();
  const rawBody = JSON.stringify(await currentPayload(row));
  const timestamp = String(Date.now());
  const signature = signPayload(secret, timestamp, rawBody);
  await client.request('/api/v1/link/events', {
    method: 'POST',
    retries: 1,
    headers: {
      'Content-Type': 'application/json',
      'X-Vita-Timestamp': timestamp,
      'X-Vita-Signature': `sha256=${signature}`,
      'X-Vita-Event-Id': row.event_id,
    },
    body: rawBody,
  });
}

async function drainOutbox(hostelId) {
  if (draining) return 0;
  draining = true;
  let delivered = 0;
  try {
    const { VitaEyeOutbox } = master();
    if (!VitaEyeOutbox) return 0;
    if (process.env.NODE_ENV !== 'test' && !require('./vitaEyeClient').configStatus().urlConfigured) {
      if (!warnedNoUrl) logger.warn('VITA_EYE_URL is not set. Vita Eye updates wait here; Vita Eye still collects them every 2 minutes.');
      warnedNoUrl = true;
      return 0;
    }
    const where = {
      status: 'pending',
      next_attempt_at: { [Op.lte]: new Date() },
    };
    if (hostelId) where.hostel_id = hostelId;
    const due = await VitaEyeOutbox.findAll({
      where,
      order: [['id', 'ASC']],
      limit: 25,
    });
    for (const row of due) {
      const attempts = Number(row.attempts || 0) + 1;
      try {
        await deliver(row);
        await row.update({
          status: 'delivered',
          attempts,
          delivered_at: new Date(),
          last_error: null,
        });
        delivered += 1;
      } catch (err) {
        const failed = attempts >= MAX_ATTEMPTS;
        await row.update({
          status: failed ? 'failed' : 'pending',
          attempts,
          last_error: String(err.message || 'delivery failed').slice(0, 500),
          next_attempt_at: new Date(Date.now() + backoffMs(attempts)),
        });
      }
    }
  } finally {
    draining = false;
  }
  return delivered;
}

async function requeueHostelEvents(hostelId) {
  const { VitaEyeOutbox } = master();
  if (!VitaEyeOutbox || !hostelId) return 0;
  const [count] = await VitaEyeOutbox.update(
    { status: 'pending', next_attempt_at: new Date(), last_error: null },
    { where: { hostel_id: hostelId, status: { [Op.in]: ['failed', 'pending'] } } },
  );
  setImmediate(() => {
    drainOutbox(hostelId).catch((err) => logger.warn(`Vita Eye outbox drain skipped: ${err.message}`));
  });
  return count;
}

const startOutboxWorker = () => {
  if (timer) return;
  const run = () => drainOutbox().catch((err) => logger.warn(`Vita Eye outbox failed: ${err.message}`));
  setTimeout(run, 8000).unref();
  timer = setInterval(run, 15000);
  timer.unref();
};

module.exports = {
  signPayload,
  enqueue,
  emitTenantEvent,
  emitGateEvent,
  drainOutbox,
  requeueHostelEvents,
  startOutboxWorker,
  tenantSnapshot,
};
