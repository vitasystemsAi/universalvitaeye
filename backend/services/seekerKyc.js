/**
 * BIC-040 — seeker Aadhaar/ID + selfie + emergency contact before keys / confirm.
 * Ciphertext only. Never expose ID numbers on public listings.
 */
const path = require('path');
const { Op } = require('sequelize');
const { encryptText, decryptText, maskId } = require('./seekerKycCrypto');

const ID_TYPES = new Set(['aadhar', 'pan', 'passport', 'driving_license', 'voter_id']);
const AADHAR_RE = /^\d{12}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PHONE_RE = /^[6-9]\d{9}$/;

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  return err;
};

const normalizeIdNumber = (idType, raw) => {
  const value = String(raw || '').replace(/[\s-]/g, '').toUpperCase();
  if (idType === 'aadhar') {
    const digits = value.replace(/\D/g, '');
    if (!AADHAR_RE.test(digits)) throw httpError(422, 'Aadhaar must be 12 digits');
    return digits;
  }
  if (idType === 'pan') {
    if (!PAN_RE.test(value)) throw httpError(422, 'Enter a valid PAN (e.g. ABCDE1234F)');
    return value;
  }
  if (value.length < 6 || value.length > 40) {
    throw httpError(422, 'ID number looks invalid');
  }
  return value;
};

const isCompleteStatus = (status) => status === 'submitted' || status === 'verified';

const loadRow = async (userId, { withSecret = false } = {}) => {
  const { SeekerKyc } = require('../models');
  if (withSecret) {
    return SeekerKyc.unscoped().findByPk(userId);
  }
  return SeekerKyc.findByPk(userId);
};

const serialize = async (userId, { reveal = false } = {}) => {
  const row = await loadRow(userId, { withSecret: reveal });
  if (!row) {
    return {
      status: 'none',
      complete: false,
      id_type: null,
      id_mask: null,
      photo_path: null,
      has_id_doc: false,
      emergency_contact_name: null,
      emergency_contact_phone: null,
      emergency_contact_relation: null,
      submitted_at: null,
      verified_at: null,
      reject_reason: null,
      check_in_blocked: true,
    };
  }
  const plain = reveal ? decryptText(row.id_number_cipher) : null;
  return {
    status: row.status || 'none',
    complete: isCompleteStatus(row.status),
    id_type: row.id_type,
    id_mask: plain ? maskId(plain) : (row.id_number_cipher ? '****' : null),
    photo_path: row.photo_path || null,
    has_id_doc: Boolean(row.id_doc_path),
    emergency_contact_name: row.emergency_contact_name,
    emergency_contact_phone: row.emergency_contact_phone,
    emergency_contact_relation: row.emergency_contact_relation,
    submitted_at: row.submitted_at || null,
    verified_at: row.verified_at || null,
    reject_reason: row.status === 'rejected' ? (row.reject_reason || null) : null,
    check_in_blocked: !isCompleteStatus(row.status),
  };
};

const assertReadyForCheckIn = async (userId) => {
  const row = await loadRow(userId);
  if (!row || !isCompleteStatus(row.status)) {
    throw httpError(422, 'Complete seeker KYC (ID, photo, and emergency contact) before check-in');
  }
  return row;
};

const publicPathFor = (file, folder) => {
  if (!file) return null;
  return `/uploads/${folder}/${path.basename(file.path || file.filename)}`;
};

const submit = async ({ user, body = {}, photo, idDoc }) => {
  if (!user || !['seeker', 'tenant'].includes(user.role)) {
    throw httpError(403, 'Only guest or resident accounts can submit seeker KYC');
  }
  const idType = String(body.id_type || 'aadhar').trim().toLowerCase();
  if (!ID_TYPES.has(idType)) throw httpError(422, 'Choose a valid ID type');
  const idNumber = normalizeIdNumber(idType, body.id_number);
  const name = String(body.emergency_contact_name || '').trim();
  const phone = String(body.emergency_contact_phone || '').replace(/\D/g, '');
  const relation = String(body.emergency_contact_relation || '').trim();
  if (name.length < 2) throw httpError(422, 'Emergency contact name is required');
  if (!PHONE_RE.test(phone)) throw httpError(422, 'Emergency contact needs a valid 10-digit mobile');
  if (relation.length < 2) throw httpError(422, 'Emergency contact relation is required');
  if (!photo) throw httpError(422, 'Upload a clear face photo');

  const photoPath = publicPathFor(photo, 'seeker-kyc');
  const idDocPath = publicPathFor(idDoc, 'seeker-kyc');
  const { SeekerKyc } = require('../models');
  const existing = await SeekerKyc.unscoped().findByPk(user.id);
  const payload = {
    user_id: user.id,
    id_type: idType,
    id_number_cipher: encryptText(idNumber),
    photo_path: photoPath,
    id_doc_path: idDocPath || existing?.id_doc_path || null,
    emergency_contact_name: name.slice(0, 100),
    emergency_contact_phone: phone,
    emergency_contact_relation: relation.slice(0, 50),
    status: 'submitted',
    reject_reason: null,
    submitted_at: new Date(),
    verified_at: null,
    verified_by: null,
  };
  if (existing) await existing.update(payload);
  else await SeekerKyc.create(payload);

  await promoteKycPendingBookings(user.id);
  return {
    ...(await serialize(user.id, { reveal: true })),
    message: 'KYC submitted. The PG can confirm your booking after this.',
  };
};

const promoteKycPendingBookings = async (userId) => {
  const { Booking } = require('../models');
  const { fulfillConfirmedBooking } = require('./bookingOccupancy');
  const rows = await Booking.findAll({
    where: {
      seeker_user_id: userId,
      status: 'kyc_pending',
      payment_status: 'paid',
    },
  });
  for (const row of rows) {
    try {
      const fulfilled = await fulfillConfirmedBooking({
        booking: row,
        actor: { id: userId },
      });
      await row.update({
        status: 'confirmed',
        hold_expires_at: null,
        erp_tenant_id: fulfilled.tenant.id,
        decided_at: new Date(),
      });
      const notify = require('./notifyService');
      notify.notifyBookingConfirmed(row).catch(() => {});
    } catch (err) {
      const logger = require('../config/logger');
      logger.warn(`KYC pending promote skipped for booking ${row.id}: ${err.message}`);
    }
  }
};

const applyToTenant = async (tenant, userId, { transaction } = {}) => {
  if (!tenant || !userId) return tenant;
  const row = await loadRow(userId, { withSecret: true });
  if (!row || !isCompleteStatus(row.status)) return tenant;
  const plain = decryptText(row.id_number_cipher);
  const patch = {
    emergency_contact_name: row.emergency_contact_name,
    emergency_contact_phone: row.emergency_contact_phone,
    emergency_contact_relation: row.emergency_contact_relation,
    photo: row.photo_path || tenant.photo || null,
  };
  if (row.id_type === 'aadhar' && plain) patch.aadhar = plain;
  await tenant.update(patch, { transaction });
  return tenant;
};

const operatorView = async (userId) => serialize(userId, { reveal: true });

const syncOpenBookingHint = async (userId) => {
  const { Booking } = require('../models');
  const complete = isCompleteStatus((await loadRow(userId))?.status);
  if (complete) return;
  await Booking.update(
    { status: 'kyc_pending' },
    {
      where: {
        seeker_user_id: userId,
        status: { [Op.in]: ['awaiting_approval'] },
        payment_status: 'paid',
        booking_model: 'instant',
      },
    }
  );
};

module.exports = {
  ID_TYPES,
  serialize,
  submit,
  assertReadyForCheckIn,
  applyToTenant,
  operatorView,
  isCompleteStatus,
  promoteKycPendingBookings,
  syncOpenBookingHint,
  loadRow,
};
