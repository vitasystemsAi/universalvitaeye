/**
 * Vita Eye first, then eSSL. Residents need 3 accepted Vita Eye faces before
 * gate open when the hostel rule is on. Staff stay exempt unless a later
 * setting says otherwise. Rent and manual holds stay independent.
 */
const { entitlementsOf } = require('./ownerPlan');
const { createAuditLog } = require('../helpers/audit');
const logger = require('../config/logger');

/** Vita Eye guides five angles and saves once straight, left and right are good. Keep in step with REQUIRED_POSES in Vita Eye. */
const VITA_EYE_FACE_MIN = 3;
const VITA_EYE_HOLD_REASON = 'Vita Eye face enrollment required before gate access';
const VITA_EYE_HOLD_CODE = 'vita_eye_pending';

const master = () => require('../models');

const faceCountComplete = (count) => Number(count) >= VITA_EYE_FACE_MIN;

const isVitaEyeHoldReason = (reason) => {
  const text = String(reason || '').trim();
  // Passes held before the minimum changed still carry the older "5-face" wording.
  return /vita eye (5-face |face )?enrollment required/i.test(text);
};

const ruleStoredOn = (hostel) => Boolean(hostel?.require_vita_eye_before_gate);

const vitaEyeEntitled = (hostel) => Boolean(entitlementsOf(hostel).vita_eye);

/**
 * The stored toggle can stay on after a Gold lapse. Gate decisions ignore it
 * until Vita Eye is entitled again, so a lapse does not lock every resident out.
 */
const ruleActive = (hostel) => ruleStoredOn(hostel) && vitaEyeEntitled(hostel);

const gateReady = async (hostelId) => {
  const { GateDevice } = master();
  const count = await GateDevice.count({ where: { hostel_id: hostelId } });
  return count > 0;
};

const eligibilityOf = async (hostel) => {
  const gate = await gateReady(hostel.id);
  const eye = vitaEyeEntitled(hostel);
  return {
    gate,
    vita_eye: eye,
    can_enable: gate && eye,
    stored: ruleStoredOn(hostel),
    active: ruleActive(hostel),
    lapsed: ruleStoredOn(hostel) && !eye,
  };
};

const enableBlockReason = (eligibility) => {
  if (eligibility?.can_enable) return null;
  if (!eligibility?.gate && !eligibility?.vita_eye) {
    return 'Require Vita Eye before Gate Access needs a linked eSSL reader and an active Vita Eye plan.';
  }
  if (!eligibility?.gate) {
    return 'Require Vita Eye before Gate Access needs at least one eSSL reader on this PG.';
  }
  return 'Require Vita Eye before Gate Access needs an active Vita Eye (Gold) plan.';
};

const enrollmentRow = async (hostelId, tenantId) => {
  const { FaceEnrollment } = master();
  return FaceEnrollment.findOne({
    where: { hostel_id: hostelId, person_type: 'resident', person_id: tenantId },
    attributes: ['id', 'vita_eye_face_count', 'vita_eye_enrolled_at', 'embed_provider', 'consent_at'],
  });
};

const isVitaEyeEnrollmentComplete = async (hostelId, tenantId) => {
  const row = await enrollmentRow(hostelId, tenantId);
  return Boolean(row) && faceCountComplete(row.vita_eye_face_count);
};

const statusOfRow = (row) => {
  const count = Number(row?.vita_eye_face_count) || 0;
  return {
    enrolled: Boolean(row) && faceCountComplete(count),
    face_count: count,
    enrolled_at: row?.vita_eye_enrolled_at || null,
  };
};

const enrollmentStatusOf = async (hostelId, tenantId) => statusOfRow(await enrollmentRow(hostelId, tenantId));

/** Status of every resident of one PG in one query. Read it with `statusOf(tenantId)`. */
const enrollmentStatusesOf = async (hostelId) => {
  const { FaceEnrollment } = master();
  const rows = await FaceEnrollment.findAll({
    where: { hostel_id: hostelId, person_type: 'resident' },
    attributes: ['id', 'person_id', 'vita_eye_face_count', 'vita_eye_enrolled_at'],
  });
  const byPerson = new Map(rows.map((row) => [Number(row.person_id), row]));
  return (tenantId) => statusOfRow(byPerson.get(Number(tenantId)));
};

const persistEnrollmentProgress = async (row, faceCount) => {
  if (!row) return row;
  const count = Math.max(0, Number(faceCount) || 0);
  const complete = faceCountComplete(count);
  await row.update({
    vita_eye_face_count: count,
    vita_eye_enrolled_at: complete ? (row.vita_eye_enrolled_at || new Date()) : null,
  });
  return row;
};

const emptyFlags = () => ({ rent: false, vita_eye: false, manual: false });

const flagsOf = (pass) => {
  const raw = pass?.hold_flags && typeof pass.hold_flags === 'object' ? pass.hold_flags : {};
  return {
    rent: Boolean(raw.rent),
    vita_eye: Boolean(raw.vita_eye),
    manual: Boolean(raw.manual),
  };
};

/**
 * Independent hold flags. Displayed reason prefers manual, then rent, then Vita Eye.
 * A rent exemption lifts only the rent flag. A Vita Eye override (owner / super_admin)
 * lifts only the Vita Eye flag.
 */
const decideResidentAccess = ({
  tenantStatus,
  rent,
  ruleOn,
  vitaEyeComplete,
  manualHoldReason,
  exemptionActive,
  vitaEyeOverride,
  name,
}) => {
  if (tenantStatus !== 'active') {
    return {
      access: 'removed',
      reason: 'Resident is not active at this PG',
      standing: { state: 'clear' },
      name: name || 'Resident',
      hold_flags: emptyFlags(),
      hold_code: null,
    };
  }
  const flags = {
    rent: rent?.state === 'hold' && !exemptionActive,
    vita_eye: Boolean(ruleOn) && !vitaEyeComplete && !vitaEyeOverride,
    manual: Boolean(manualHoldReason),
  };
  const standing = rent || { state: 'clear', due: null, owing: 0, payBy: null };
  if (flags.manual) {
    return {
      access: 'hold',
      reason: manualHoldReason,
      standing,
      name,
      hold_flags: flags,
      hold_code: 'manual',
    };
  }
  if (flags.rent) {
    return {
      access: 'hold',
      reason: `Rent due ${standing.due} is unpaid after the 3-day grace`,
      standing,
      name,
      hold_flags: flags,
      hold_code: 'rent',
    };
  }
  if (flags.vita_eye) {
    return {
      access: 'hold',
      reason: VITA_EYE_HOLD_REASON,
      standing,
      name,
      hold_flags: flags,
      hold_code: VITA_EYE_HOLD_CODE,
    };
  }
  return {
    access: 'open',
    reason: null,
    standing,
    name,
    hold_flags: flags,
    hold_code: null,
  };
};

const residentSyncOrder = (ruleOn) => (ruleOn ? ['vita_eye', 'gate'] : ['gate']);

const emitEyeThen = async (hostelId, tenantId) => {
  const outbox = require('./vitaEyeOutbox');
  await outbox.emitTenantEvent(hostelId, tenantId, 'tenant.updated');
};

const syncResidentAfterEye = async (hostelId, tenantId) => {
  const { Hostel } = master();
  const hostel = await Hostel.findByPk(hostelId);
  if (hostel && ruleActive(hostel)) {
    await emitEyeThen(hostelId, tenantId);
  }
  return require('./gateSync').syncPerson(hostelId, 'resident', tenantId);
};

const notifyHold = async (hostel, tenant, userId) => {
  try {
    const { Notification } = master();
    const name = tenant?.full_name || `Resident ${tenant?.id || ''}`.trim();
    if (hostel?.owner_id) {
      await Notification.create({
        user_id: hostel.owner_id,
        title: 'Vita Eye enrollment required',
        message: `${name} cannot use the gate until Vita Eye face enrollment is complete (at least ${VITA_EYE_FACE_MIN} face angles).`,
        type: 'warning',
        channel: 'in_app',
        data: { kind: 'vita_eye_gate_hold', hostel_id: hostel.id, tenant_id: tenant?.id || null },
      });
    }
    if (userId) {
      await Notification.create({
        user_id: userId,
        title: 'Complete Vita Eye enrollment',
        message: `Gate access stays closed until your Vita Eye face enrollment is complete (at least ${VITA_EYE_FACE_MIN} face angles).`,
        type: 'warning',
        channel: 'in_app',
        data: { kind: 'vita_eye_gate_hold', hostel_id: hostel.id, tenant_id: tenant?.id || null },
      });
    }
  } catch (err) {
    logger.warn(`Vita Eye gate notify skipped: ${err.message}`);
  }
};

const auditHoldChange = async ({ hostelId, pass, previousFlags, nextFlags, access }) => {
  const wasHeld = Boolean(previousFlags?.vita_eye);
  const nowHeld = Boolean(nextFlags?.vita_eye);
  if (wasHeld === nowHeld) return;
  await createAuditLog({
    userId: null,
    action: nowHeld ? 'GATE_VITA_EYE_HOLD' : 'GATE_VITA_EYE_RELEASE',
    entityType: 'gate_pass',
    entityId: pass.id,
    oldValues: { hold_flags: previousFlags, access: pass.access },
    newValues: { hold_flags: nextFlags, access, hostel_id: hostelId, reason: nowHeld ? VITA_EYE_HOLD_REASON : null },
  });
};

const previewEnable = async (hostel) => {
  const { GatePass } = master();
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const ctx = await getModelsForHostel(hostel);
  const tenants = await ctx.models.Tenant.findAll({
    where: ctx.isolated ? { status: 'active' } : { hostel_id: hostel.id, status: 'active' },
    attributes: ['id'],
  });
  const passes = await GatePass.findAll({
    where: { hostel_id: hostel.id, person_type: 'resident', access: { [require('sequelize').Op.ne]: 'removed' } },
    attributes: ['person_id', 'access'],
  });
  const withPass = new Set(passes.map((row) => Number(row.person_id)));
  let held = 0;
  let allowed = 0;
  const statusOf = await enrollmentStatusesOf(hostel.id);
  for (const tenant of tenants) {
    if (!withPass.has(Number(tenant.id))) continue;
    if (statusOf(tenant.id).enrolled) allowed += 1;
    else held += 1;
  }
  return { held, allowed, total: held + allowed };
};

const applyRule = async ({ hostel, enabled, user, req }) => {
  const eligibility = await eligibilityOf(hostel);
  if (enabled && !eligibility.can_enable) {
    const err = new Error(enableBlockReason(eligibility));
    err.statusCode = 403;
    throw err;
  }
  const before = ruleStoredOn(hostel);
  if (before === Boolean(enabled)) {
    const summary = await previewEnable(hostel);
    return { hostel, enabled: before, summary, eligibility };
  }
  await hostel.update({ require_vita_eye_before_gate: Boolean(enabled) });
  await hostel.reload();
  await createAuditLog({
    userId: user?.id || null,
    action: enabled ? 'GATE_VITA_EYE_RULE_ENABLED' : 'GATE_VITA_EYE_RULE_DISABLED',
    entityType: 'hostel',
    entityId: hostel.id,
    oldValues: { require_vita_eye_before_gate: before },
    newValues: { require_vita_eye_before_gate: Boolean(enabled) },
    req,
  });
  const { syncHostel } = require('./gateSync');
  await syncHostel(hostel.id);
  const summary = await previewEnable(hostel);
  return { hostel, enabled: Boolean(enabled), summary, eligibility: await eligibilityOf(hostel) };
};

const lapseNoted = new Set();

const noteLapseIfNeeded = async (hostel) => {
  if (!ruleStoredOn(hostel) || vitaEyeEntitled(hostel)) return false;
  if (lapseNoted.has(hostel.id)) return false;
  lapseNoted.add(hostel.id);
  await createAuditLog({
    userId: null,
    action: 'GATE_VITA_EYE_RULE_LAPSED',
    entityType: 'hostel',
    entityId: hostel.id,
    newValues: {
      require_vita_eye_before_gate: true,
      vita_eye: false,
      note: 'Vita Eye plan lapsed. Gate holds for missing enrollment are paused until Gold is active again.',
    },
  });
  return true;
};

module.exports = {
  VITA_EYE_FACE_MIN,
  VITA_EYE_HOLD_REASON,
  VITA_EYE_HOLD_CODE,
  faceCountComplete,
  isVitaEyeHoldReason,
  ruleStoredOn,
  ruleActive,
  vitaEyeEntitled,
  eligibilityOf,
  enableBlockReason,
  isVitaEyeEnrollmentComplete,
  enrollmentStatusOf,
  enrollmentStatusesOf,
  persistEnrollmentProgress,
  decideResidentAccess,
  residentSyncOrder,
  flagsOf,
  emptyFlags,
  syncResidentAfterEye,
  notifyHold,
  auditHoldChange,
  previewEnable,
  applyRule,
  noteLapseIfNeeded,
};
