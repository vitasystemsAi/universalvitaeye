/**
 * BIC-046 — gate visitor: photo + OTP to tenant phone → checked_in + in_time.
 */
const crypto = require('crypto');
const dayjs = require('dayjs');
const { generateOtp } = require('../helpers/token');

const OTP_TTL_MIN = 10;

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

const serializeVisitor = (row) => {
  const json = typeof row.toJSON === 'function' ? row.toJSON() : { ...row };
  delete json.otp_hash;
  // A guest photo is private, so it goes out as a link that works for a short time.
  json.photo = require('./uploadAccess').signPrivateUrl(json.photo) || null;
  return json;
};

const MAX_WRONG = 5;
const RESEND_WAIT_SEC = 30;
/** Wrong codes per guest. Kept in memory: a restart only gives a fresh count until the code expires. */
const wrongTries = new Map();

const sendOtp = async ({ tenant, visitor, otp }) => {
  const { User } = require('../models');
  const user = tenant.user_id ? await User.findByPk(tenant.user_id, { attributes: ['id', 'phone'] }) : null;
  const msg = `Gate OTP ${otp} for visitor ${visitor.name}. Valid ${OTP_TTL_MIN} min. Share only if you accept this guest.`;
  if (user) {
    await require('./deskNotify').push([user.id], {
      title: 'Visitor at the gate',
      message: msg,
      type: 'visitor',
      data: { kind: 'visitor_gate_otp', visitor_id: visitor.id, hostel_id: visitor.hostel_id },
    });
  }
  let bySms = false;
  if (user?.phone) {
    const { isConfigured, sendSms } = require('./smsService');
    if (isConfigured()) bySms = Boolean((await sendSms({ to: user.phone, text: msg }).catch(() => null))?.success);
  }
  return { bySms, inApp: Boolean(user) };
};

const sentMessage = ({ bySms, inApp }) => {
  if (bySms) return 'OTP sent to the resident by SMS. Enter it to check the guest in.';
  if (inApp) return 'The OTP is in the resident\u2019s Vita Stay notifications. If they cannot open it, ask the owner to approve this guest.';
  return 'This resident has no login, so no OTP could be sent. Ask the owner to approve this guest.';
};

const newCode = () => {
  const otp = generateOtp(6);
  return { otp, fields: { otp_hash: hashOtp(otp), otp_expires_at: dayjs().add(OTP_TTL_MIN, 'minute').toDate() } };
};

const triesKey = (visitor) => `${visitor.hostel_id}:${visitor.id}`;

/** The code itself is never sent to the desk: it proves the resident agreed. Tests read it from the answer. */
const withTestCode = (payload, otp) => (process.env.NODE_ENV === 'test' ? { ...payload, debug_otp: otp } : payload);

/** Guest at the gate: photo taken, code goes to the resident, and the guest waits until the code is entered. */
const createGateVisitor = async ({ ctx, tenant, actor, guest, photoPath }) => {
  const { otp, fields } = newCode();
  const visitor = await ctx.models.Visitor.create({
    ...guest,
    ...fields,
    hostel_id: ctx.hostel.id,
    tenant_id: tenant.id,
    room_id: tenant.room_id || null,
    photo: photoPath,
    in_time: null,
    status: 'pending',
    created_by: actor.id,
    gate_entry: true,
    otp_verified_at: null,
  });
  const sent = await sendOtp({ tenant, visitor, otp });
  await require('./deskNotify').notifyManagers(ctx.hostel.id, 'guests', {
    title: 'Guest at the gate', message: `${visitor.name} is here to see ${tenant.full_name || 'a tenant'}.`, type: 'visitor', data: { kind: 'guest_new', visitor_id: visitor.id },
  }, { except: actor.id });
  return {
    visitor: withTestCode(serializeVisitor(visitor), otp),
    otp_sent: sent.bySms || sent.inApp,
    otp_ttl_minutes: OTP_TTL_MIN,
    message: sentMessage(sent),
  };
};

const loadGate = async (ctx, visitorId) => {
  const visitor = await ctx.models.Visitor.unscoped().findOne({ where: { id: visitorId, hostel_id: ctx.hostel.id } });
  if (!visitor) httpError(404, 'Visitor not found');
  if (!visitor.gate_entry) httpError(422, 'This visitor is not waiting for a gate OTP');
  if (visitor.status !== 'pending') httpError(422, `This guest is already ${visitor.status.replace(/_/g, ' ')}`);
  return visitor;
};

const verifyGateOtp = async ({ ctx, actor, visitorId, otp }) => {
  const visitor = await loadGate(ctx, visitorId);
  const key = triesKey(visitor);
  if (!visitor.otp_hash) httpError(422, 'Too many wrong codes. Send a new OTP.');
  if (visitor.otp_expires_at && dayjs(visitor.otp_expires_at).isBefore(dayjs())) httpError(422, 'OTP expired. Send a new one.');

  const code = String(otp || '').replace(/\D/g, '');
  if (code.length < 4 || hashOtp(code) !== visitor.otp_hash) {
    const wrong = (wrongTries.get(key) || 0) + 1;
    wrongTries.set(key, wrong);
    if (wrong >= MAX_WRONG) {
      wrongTries.delete(key);
      await visitor.update({ otp_hash: null });
      httpError(422, 'Too many wrong codes. Send a new OTP.');
    }
    httpError(422, 'Invalid OTP');
  }

  wrongTries.delete(key);
  const now = new Date();
  await visitor.update({
    otp_verified_at: now, otp_hash: null, status: 'checked_in', in_time: now, approved_by: actor.id, approved_at: now,
  });
  return serializeVisitor(visitor);
};

const resendGateOtp = async ({ ctx, visitorId }) => {
  const visitor = await loadGate(ctx, visitorId);
  const sentAt = visitor.otp_expires_at ? dayjs(visitor.otp_expires_at).subtract(OTP_TTL_MIN, 'minute') : null;
  if (sentAt && dayjs().diff(sentAt, 'second') < RESEND_WAIT_SEC) httpError(429, 'Wait 30 seconds before sending a new OTP');
  const tenant = await ctx.models.Tenant.findByPk(visitor.tenant_id);
  if (!tenant) httpError(404, 'Tenant not found');
  const { otp, fields } = newCode();
  await visitor.update(fields);
  wrongTries.delete(triesKey(visitor));
  const message = sentMessage(await sendOtp({ tenant, visitor, otp }));
  return { ...withTestCode(serializeVisitor(visitor), otp), message };
};

module.exports = {
  createGateVisitor,
  verifyGateOtp,
  resendGateOtp,
  serializeVisitor,
  hashOtp,
};
