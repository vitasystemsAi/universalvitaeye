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
  return json;
};

const resolveTenantPhone = async (tenant) => {
  const { User } = require('../models');
  if (tenant.emergency_contact_phone) {
    /* prefer resident user phone for OTP acceptance */
  }
  let phone = null;
  if (tenant.user_id) {
    const user = await User.findByPk(tenant.user_id, { attributes: ['id', 'phone', 'email', 'first_name'] });
    phone = user?.phone || null;
    return { phone, user };
  }
  return { phone: null, user: null };
};

const notifyTenantOtp = async ({ tenant, visitor, otp, user }) => {
  const { Notification } = require('../models');
  const msg = `Gate OTP ${otp} for visitor ${visitor.name}. Valid ${OTP_TTL_MIN} min. Share only if you accept this guest.`;

  if (user?.id) {
    await Notification.create({
      user_id: user.id,
      title: 'Visitor at the gate',
      message: msg,
      type: 'visitor',
      data: {
        kind: 'visitor_gate_otp',
        visitor_id: visitor.id,
        hostel_id: visitor.hostel_id,
      },
    }).catch(() => null);
  }

  const phone = user?.phone || tenant.phone || null;
  if (phone) {
    try {
      const { isConfigured, sendSms } = require('./smsService');
      if (isConfigured() && typeof sendSms === 'function') {
        await sendSms({ to: phone, text: msg });
      }
    } catch {
      /* SMS optional in local */
    }
  }
};

/**
 * Staff/owner gate create: photo required, OTP to tenant, pending until verify.
 */
const createGateVisitor = async ({ actor, body, photoPath }) => {
  const { Visitor, Tenant, Hostel } = require('../models');
  if (!photoPath) httpError(422, 'Visitor photo is required at the gate');

  const tenantId = Number(body.tenant_id);
  if (!tenantId) httpError(422, 'tenant_id is required for gate entry');

  const tenant = await Tenant.findByPk(tenantId);
  if (!tenant) httpError(404, 'Tenant not found');
  if (tenant.status !== 'active') httpError(422, 'Tenant is not active');

  const hostelId = Number(body.hostel_id || tenant.hostel_id);
  if (hostelId !== tenant.hostel_id) httpError(422, 'Tenant does not belong to this hostel');

  const hostel = await Hostel.findByPk(hostelId);
  if (!hostel) httpError(404, 'Hostel not found');

  const name = String(body.name || body.visitor_name || '').trim();
  const phone = String(body.phone || body.visitor_phone || '').replace(/\D/g, '');
  const purpose = String(body.purpose || '').trim();
  const idType = body.id_proof_type || body.visitor_id_type || 'other';
  const idNumber = String(body.id_proof_number || body.visitor_id_number || '').trim();

  if (!name) httpError(422, 'Visitor name is required');
  if (phone.length < 10) httpError(422, 'Visitor phone is required');
  if (!purpose) httpError(422, 'Purpose is required');
  if (!idNumber) httpError(422, 'ID proof number is required');

  const otp = generateOtp(6);
  const visitor = await Visitor.create({
    hostel_id: hostelId,
    tenant_id: tenant.id,
    room_id: tenant.room_id || body.room_id || null,
    name,
    phone,
    email: body.email || null,
    id_proof_type: idType,
    id_proof_number: idNumber,
    photo: photoPath,
    purpose,
    in_time: null,
    status: 'pending',
    created_by: actor.id,
    gate_entry: true,
    otp_hash: hashOtp(otp),
    otp_expires_at: dayjs().add(OTP_TTL_MIN, 'minute').toDate(),
    otp_verified_at: null,
  });

  const { phone: tenantPhone, user } = await resolveTenantPhone(tenant);
  await notifyTenantOtp({ tenant, visitor, otp, user });

  const payload = serializeVisitor(visitor);
  const exposeOtp = process.env.NODE_ENV === 'test'
    || process.env.VISITOR_OTP_DEBUG === '1'
    || !tenantPhone;
  if (exposeOtp) payload.debug_otp = otp;

  return {
    visitor: payload,
    otp_sent: Boolean(tenantPhone || user?.id),
    otp_ttl_minutes: OTP_TTL_MIN,
    message: 'OTP sent to the resident. Confirm the code to check the guest in.',
  };
};

const verifyGateOtp = async ({ actor, visitorId, otp }) => {
  const { Visitor, Tenant } = require('../models');
  const visitor = await Visitor.unscoped().findByPk(visitorId);
  if (!visitor) httpError(404, 'Visitor not found');
  if (!visitor.gate_entry || !visitor.otp_hash) {
    httpError(422, 'This visitor is not waiting for a gate OTP');
  }
  if (visitor.otp_verified_at || ['checked_in', 'checked_out', 'approved'].includes(visitor.status)) {
    httpError(422, 'Visitor already verified');
  }
  if (visitor.otp_expires_at && dayjs(visitor.otp_expires_at).isBefore(dayjs())) {
    httpError(422, 'OTP expired — register again at the gate');
  }

  if (actor.role === 'tenant') {
    const tenant = await Tenant.findOne({ where: { user_id: actor.id } });
    if (!tenant || tenant.id !== visitor.tenant_id) httpError(403, 'Not your visitor');
  }

  const code = String(otp || '').replace(/\D/g, '');
  if (code.length < 4 || hashOtp(code) !== visitor.otp_hash) {
    httpError(422, 'Invalid OTP');
  }

  await visitor.update({
    otp_verified_at: new Date(),
    otp_hash: null,
    status: 'checked_in',
    in_time: new Date(),
    approved_by: actor.id,
    approved_at: new Date(),
  });

  return serializeVisitor(visitor);
};

const resendGateOtp = async ({ actor, visitorId }) => {
  const { Visitor, Tenant } = require('../models');
  const visitor = await Visitor.unscoped().findByPk(visitorId);
  if (!visitor) httpError(404, 'Visitor not found');
  if (!visitor.gate_entry) httpError(422, 'Not a gate entry');
  if (visitor.otp_verified_at) httpError(422, 'Already verified');

  if (actor.role === 'tenant') {
    const tenant = await Tenant.findOne({ where: { user_id: actor.id } });
    if (!tenant || tenant.id !== visitor.tenant_id) httpError(403, 'Not your visitor');
  }

  const tenant = await Tenant.findByPk(visitor.tenant_id);
  const otp = generateOtp(6);
  await visitor.update({
    otp_hash: hashOtp(otp),
    otp_expires_at: dayjs().add(OTP_TTL_MIN, 'minute').toDate(),
  });
  const { phone: tenantPhone, user } = await resolveTenantPhone(tenant);
  await notifyTenantOtp({ tenant, visitor, otp, user });

  const payload = serializeVisitor(visitor);
  if (process.env.NODE_ENV === 'test' || process.env.VISITOR_OTP_DEBUG === '1' || !tenantPhone) {
    payload.debug_otp = otp;
  }
  return payload;
};

module.exports = {
  createGateVisitor,
  verifyGateOtp,
  resendGateOtp,
  serializeVisitor,
  hashOtp,
};
