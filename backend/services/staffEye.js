/**
 * Staff on the Vita Stay ↔ Vita Eye link. Vita Eye keeps one person per mobile at a PG, the same
 * as for tenants, so staff are matched by the mobile on the Staff page.
 */
const { Op } = require('sequelize');
const { mobileDigits, standingsByMobile } = require('./eyeStanding');

const STAFF_ATTRIBUTES = [
  'id', 'user_id', 'hostel_id', 'first_name', 'last_name', 'phone', 'employee_id', 'staff_role', 'designation', 'status', 'updatedAt', 'deletedAt',
];

const master = () => require('../models');

const staffMobile = (staff) => mobileDigits(staff?.phone) || mobileDigits(staff?.user?.phone);

const staffName = (staff) => [staff.first_name || staff.user?.first_name, staff.last_name || staff.user?.last_name]
  .filter(Boolean).join(' ').trim() || staff.employee_id || `Staff ${staff.id}`;

const staffRole = (staff) => {
  const text = String(staff.designation || staff.staff_role || 'other').replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Staff owe no rent. Only leaving the job, or a restriction set on the gate, stops them. */
const staffStanding = (staff, passes = []) => {
  if (staff.deletedAt || staff.status !== 'active') return { status: 'INACTIVE', reason: 'No longer staff in Vita Stay' };
  const held = passes.find((pass) => pass.access === 'hold');
  if (held) return { status: 'SUSPENDED', reason: held.hold_reason || 'Gate access restricted in Vita Stay' };
  return { status: 'ACTIVE', reason: null };
};

const present = (staff) => ({
  personType: 'staff',
  stayTenantId: null,
  stayStaffId: staff.id,
  name: staffName(staff),
  roomNumber: '',
  role: staffRole(staff),
  mobile: staffMobile(staff),
});

const userInclude = () => ({
  model: master().User, as: 'user', required: false, attributes: ['id', 'first_name', 'last_name', 'phone', 'updatedAt'],
});

const latest = (...values) => {
  const times = values.map((value) => (value ? new Date(value).getTime() : 0)).filter(Number.isFinite);
  const max = Math.max(0, ...times);
  return max ? new Date(max).toISOString() : null;
};

/** Every staff member of the PG, people who left included, so a lost message is still corrected later. */
const staffRows = async (hostel) => {
  const { Staff, GatePass, FaceEnrollment } = master();
  const [team, passes, faces] = await Promise.all([
    Staff.findAll({
      where: { hostel_id: hostel.id }, attributes: STAFF_ATTRIBUTES, include: [userInclude()], order: [['id', 'ASC']], paranoid: false,
    }),
    GatePass.findAll({
      where: { hostel_id: hostel.id, person_type: 'staff' }, attributes: ['person_id', 'access', 'hold_reason', 'updatedAt'],
    }),
    FaceEnrollment.findAll({
      where: { hostel_id: hostel.id, person_type: 'staff' }, attributes: ['person_id', 'vita_eye_face_count', 'updatedAt'],
    }),
  ]);
  const { faceCountComplete } = require('./vitaEyeGate');
  const faceOf = new Map(faces.map((row) => [Number(row.person_id), row]));
  return team.map((staff) => {
    const mine = passes.filter((pass) => Number(pass.person_id) === Number(staff.id));
    const face = faceOf.get(Number(staff.id));
    return {
      ...present(staff),
      updatedAt: latest(staff.updatedAt, staff.deletedAt, staff.user?.updatedAt, face?.updatedAt, ...mine.map((pass) => pass.updatedAt)),
      vitaEyeRequired: false,
      vitaEyeEnrolled: faceCountComplete(face?.vita_eye_face_count),
      faceInStay: Boolean(face),
      faceCountInStay: Number(face?.vita_eye_face_count) || 0,
      ...staffStanding(staff, mine),
    };
  });
};

/** The one working staff member a mobile belongs to at this PG, or null. */
const staffByMobile = async (hostel, mobile) => {
  const digits = mobileDigits(mobile);
  if (!digits) return null;
  const row = standingsByMobile(await staffRows(hostel)).find((item) => item.mobile === digits);
  return row && row.status !== 'INACTIVE' ? row : null;
};

/**
 * One list for Vita Eye. A resident who also works here is one person there, so the face counts
 * as saved only when both of their records have it.
 */
const mergeStandings = (tenantStandings, rows) => {
  const staff = standingsByMobile(rows);
  const staffOf = new Map(staff.map((row) => [row.mobile, row]));
  const both = tenantStandings.map((row) => {
    const other = staffOf.get(row.mobile);
    if (!other || other.status === 'INACTIVE' || row.status === 'INACTIVE' || row.faceInStay === undefined) return row;
    return {
      ...row,
      faceInStay: row.faceInStay && other.faceInStay,
      faceCountInStay: Math.min(row.faceCountInStay, other.faceCountInStay),
    };
  });
  return standingsByMobile([...both, ...staff]);
};

const listStaff = async (hostel, { q, id }) => {
  const { Staff } = master();
  const team = await Staff.findAll({
    where: { hostel_id: hostel.id, status: 'active', ...(id ? { id } : {}) },
    attributes: STAFF_ATTRIBUTES,
    include: [userInclude()],
    order: [['id', 'ASC']],
  });
  const needle = String(q || '').trim().toLowerCase();
  return team.map(present).filter((row) => !needle || row.name.toLowerCase().includes(needle)).slice(0, 20);
};

const saveStaffFace = async (hostel, staffId, { cipher, faceCount, modelName, modelVersion }) => {
  const { FaceEnrollment } = master();
  const { faceCountComplete } = require('./vitaEyeGate');
  const now = new Date();
  const where = { hostel_id: hostel.id, person_type: 'staff', person_id: staffId };
  const values = {
    embedding_cipher: cipher,
    model_name: modelName || 'vita-eye',
    model_version: modelVersion || null,
    embed_provider: 'vita-eye',
    vita_eye_face_count: faceCount,
  };
  const row = await FaceEnrollment.findOne({ where });
  const enrolledAt = faceCountComplete(faceCount) ? (row?.vita_eye_enrolled_at || now) : null;
  if (row) return row.update({ ...values, vita_eye_enrolled_at: enrolledAt });
  return FaceEnrollment.create({ ...where, ...values, consent_at: now, vita_eye_enrolled_at: enrolledAt });
};

const faceStatus = (row) => {
  const { faceCountComplete } = require('./vitaEyeGate');
  const count = Number(row?.vita_eye_face_count) || 0;
  return { enrolled: faceCountComplete(count), face_count: count, enrolled_at: row?.vita_eye_enrolled_at || null };
};

/** Adds the Vita Eye face state to Staff page rows. */
const stampFaces = async (rows) => {
  if (!rows.length) return rows;
  const { FaceEnrollment } = master();
  const faces = await FaceEnrollment.findAll({
    where: { person_type: 'staff', person_id: { [Op.in]: rows.map((row) => row.id) } },
    attributes: ['hostel_id', 'person_id', 'vita_eye_face_count', 'vita_eye_enrolled_at'],
  });
  return rows.map((row) => {
    const face = faces.find((item) => Number(item.person_id) === Number(row.id) && Number(item.hostel_id) === Number(row.hostel_id));
    return { ...(row.toJSON ? row.toJSON() : row), vita_eye: faceStatus(face) };
  });
};

/** What the Staff page needs to start face enrollment for one person. */
const enrollmentInfo = async (hostel, staff, { showCode }) => {
  const { FaceEnrollment } = master();
  const mobile = staffMobile(staff);
  const face = await FaceEnrollment.findOne({ where: { hostel_id: hostel.id, person_type: 'staff', person_id: staff.id } });
  const owner = mobile ? await staffByMobile(hostel, mobile) : null;
  let blocked = null;
  if (staff.status !== 'active') blocked = 'Only active staff can register a face.';
  else if (!require('./vitaEyeGate').vitaEyeEntitled(hostel)) blocked = 'Vita Eye needs an active Gold plan for this PG.';
  else if (!mobile) blocked = 'Add a 10-digit mobile number to this staff member first.';
  else if (owner && Number(owner.stayStaffId) !== Number(staff.id)) {
    blocked = `${owner.name} uses the same mobile number. Give each staff member their own number first.`;
  }
  let code = null;
  if (showCode && !blocked) {
    await require('./eyeLinkCode').ensureEyeLinkCode(hostel);
    code = hostel.eye_link_code || null;
  }
  return {
    id: staff.id,
    name: staffName(staff),
    mobile,
    hostel_name: hostel.name,
    vita_eye: faceStatus(face),
    blocked_reason: blocked,
    link_code: code,
  };
};

module.exports = {
  STAFF_ATTRIBUTES,
  userInclude,
  staffMobile,
  staffName,
  staffStanding,
  present,
  staffRows,
  staffByMobile,
  mergeStandings,
  listStaff,
  saveStaffFace,
  stampFaces,
  enrollmentInfo,
};
