const { Staff, User, Hostel, StaffAttendance, StaffLeave } = require('../models');
const createCrudController = require('../utils/crudController');
const { success, created, error } = require('../utils/response');
const { passwordFields } = require('../helpers/password');
const { getPagination, getSort } = require('../utils/pagination');
const { paginated } = require('../utils/response');

const staffEye = require('../services/staffEye');
const { assertHostelAccess, guardHostelRecord } = require('../helpers/hostelAccess');
const logger = require('../config/logger');

const base = createCrudController(Staff, {
  afterList: staffEye.stampFaces,
  includes: [
    { model: User, as: 'user', attributes: { exclude: ['password'] } },
    { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
  ],
  searchFields: [],
  filterBuilder: (req) => {
    const where = {};
    const clause = require('../helpers/hostelAccess').hostelIdClause(req.pgHostelIds, req.query.hostelId);
    if (clause !== undefined) where.hostel_id = clause;
    if (req.query.staff_role) where.staff_role = req.query.staff_role;
    if (req.query.status) where.status = req.query.status;
    return where;
  },
});

const mirrorStaffToPg = async (staff) => {
  if (!staff?.hostel_id) return;
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const ctx = await getModelsForHostel(staff.hostel_id);
  if (!ctx.isolated || !ctx.models?.Staff) return;
  const payload = {
    hostel_id: staff.hostel_id,
    user_id: staff.user_id,
    first_name: staff.first_name,
    last_name: staff.last_name,
    phone: staff.phone,
    email: staff.email,
    staff_role: staff.staff_role,
    employee_id: staff.employee_id,
    bio_id: staff.bio_id,
    extra_bio_id: staff.extra_bio_id,
    designation: staff.designation,
    salary: staff.salary,
    join_date: staff.join_date,
    status: staff.status || 'active',
  };
  const existing = await ctx.models.Staff.findByPk(staff.id);
  if (existing) await existing.update(payload);
  else await ctx.models.Staff.create({ id: staff.id, ...payload });
  if (!staff.bio_id || !ctx.models.GatePass || !ctx.models.GateDevice) return;
  const device = await ctx.models.GateDevice.findOne({ where: { serial: 'QJT3244100595' } });
  if (!device) return;
  const pin = String(staff.bio_id);
  const pass = await ctx.models.GatePass.findOne({
    where: { device_id: device.id, person_type: 'staff', person_id: staff.id },
  });
  if (pass) {
    await pass.update({ pin, access: 'open', sync_state: 'acked' });
  } else {
    await ctx.models.GatePass.create({
      hostel_id: staff.hostel_id,
      device_id: device.id,
      person_type: 'staff',
      person_id: staff.id,
      pin,
      access: 'open',
      sync_state: 'acked',
      exemption_until: '2026-12-31',
    });
  }
};

exports.getAll = async (req, res, next) => {
  await require('../helpers/hostelAccess').rememberHostelScope(req);
  return base.getAll(req, res, next);
};
exports.getById = base.getById;

/** Staff belong to one PG. Another owner's staff are reported as missing. */
exports.guardStaff = async (req, res, next, id) => {
  try {
    const staff = await Staff.findByPk(id, { attributes: ['id', 'hostel_id'] });
    const access = await guardHostelRecord(req, staff, 'Staff');
    return access.ok ? next() : error(res, access.message, access.status);
  } catch (err) {
    return next(err);
  }
};

const withLogin = (id) => Staff.findByPk(id, { attributes: staffEye.STAFF_ATTRIBUTES, include: [staffEye.userInclude()] });

/** They no longer work at this PG: close the gate, delete the face here and switch it off in Vita Eye. */
const endStaffAt = async (hostelId, staffId, previousMobile) => {
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const ctx = await getModelsForHostel(hostelId);
  if (ctx.isolated && ctx.models?.Staff) await ctx.models.Staff.update({ status: 'inactive' }, { where: { id: staffId } });
  await require('../services/vitaEyePrivacy').revokeStayForPerson({
    hostelId, personType: 'staff', personId: staffId, reason: 'staff_left',
  });
  await require('../services/vitaEyeOutbox').emitStaffEvent(hostelId, staffId, { previousMobile });
  await require('../services/gateSync').syncPerson(hostelId, 'staff', staffId);
};

const afterStaffSaved = async (before, staff) => {
  if (Number(before.hostel_id) !== Number(staff.hostel_id)) await endStaffAt(before.hostel_id, staff.id, before.mobile);
  await mirrorStaffToPg(staff);
  if (staff.status !== 'active') {
    await endStaffAt(staff.hostel_id, staff.id, before.mobile);
    return;
  }
  const fresh = await withLogin(staff.id);
  const previousMobile = staffEye.staffMobile(fresh) !== before.mobile ? before.mobile : null;
  await require('../services/vitaEyeOutbox').emitStaffEvent(staff.hostel_id, staff.id, { previousMobile });
  if (before.status !== 'active') await require('../services/gateSync').syncPerson(staff.hostel_id, 'staff', staff.id);
};

const logSkipped = (err) => logger.warn(`Staff gate and Vita Eye update skipped: ${err.message}`);

exports.update = async (req, res, next) => {
  try {
    const staff = await withLogin(req.params.id);
    if (!staff) return error(res, 'Staff not found', 404);
    const { phone, hostel_id: hostelId } = req.body;
    if (phone !== undefined && phone !== staff.phone) {
      const phoneProblem = require('../utils/phone').phoneError(phone, 'Phone');
      if (phoneProblem) return error(res, phoneProblem, 400);
    }
    if (hostelId !== undefined && Number(hostelId) !== Number(staff.hostel_id)) {
      const access = await assertHostelAccess(req.user, hostelId);
      if (!access.ok) return error(res, access.message, access.status);
    }
    const before = { hostel_id: staff.hostel_id, status: staff.status, mobile: staffEye.staffMobile(staff) };
    const record = await Staff.findByPk(staff.id);
    await record.update(req.body);
    afterStaffSaved(before, record).catch(logSkipped);
    return success(res, record, 'Updated successfully');
  } catch (err) {
    next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const staff = await Staff.findByPk(req.params.id);
    if (!staff) return error(res, 'Staff not found', 404);
    await staff.destroy();
    endStaffAt(staff.hostel_id, staff.id).catch(logSkipped);
    return success(res, null, 'Deleted successfully');
  } catch (err) {
    next(err);
  }
};

/** Face enrollment for one staff member, by the mobile on their record. */
exports.faceEnrollment = async (req, res, next) => {
  try {
    const staff = await withLogin(req.params.id);
    if (!staff) return error(res, 'Staff not found', 404);
    const hostel = await Hostel.findByPk(staff.hostel_id);
    if (!hostel) return error(res, 'Hostel not found', 404);
    // The link code is shown to the owner only, the same as on the hostel page.
    const showCode = ['owner', 'super_admin'].includes(req.user.role);
    return success(res, await staffEye.enrollmentInfo(hostel, staff, { showCode }));
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const {
      create_login = false,
      allowed_pages = [],
      email,
      password,
      first_name,
      last_name,
      phone,
      ...staffData
    } = req.body;
    const phoneProblem = require('../utils/phone').phoneError(phone, 'Phone');
    if (phoneProblem) return error(res, phoneProblem, 400);
    const access = await assertHostelAccess(req.user, staffData.hostel_id);
    if (!access.ok) return error(res, access.message, access.status);

    let userId = null;
    if (create_login) {
      if (!email) return error(res, 'Email is required when login access is enabled', 400);
      const existing = await User.findOne({ where: { email } });
      if (existing) return error(res, 'Email already exists', 409);

      const user = await User.create({
        email,
        ...(await passwordFields(password || 'Staff@123')),
        first_name,
        last_name,
        phone,
        role: staffData.staff_role === 'reception' ? 'supervisor' : 'staff',
      });
      userId = user.id;
    } else if (password) {
      await User.update(await passwordFields(password), { where: { id: userId } });
    }

    const validRoles = ['reception', 'cleaner', 'security', 'cook', 'maintenance', 'other'];
    const rawRole = (staffData.staff_role || staffData.designation || '').toLowerCase().trim();
    const resolvedRole = validRoles.includes(rawRole) ? rawRole : 'other';

    const staff = await Staff.create({
      user_id: userId,
      first_name,
      last_name,
      phone,
      email: email || null,
      allowed_pages: create_login && Array.isArray(allowed_pages) ? allowed_pages : [],
      ...staffData,
      staff_role: resolvedRole,
    });
    const result = await Staff.findByPk(staff.id, { include: ['user', 'hostel'] });
    await mirrorStaffToPg(result);
    // Someone who worked here before is switched back on in Vita Eye.
    require('../services/vitaEyeOutbox').emitStaffEvent(result.hostel_id, result.id).catch(logSkipped);
    return created(res, result, 'Staff created successfully');
  } catch (err) {
    next(err);
  }
};

exports.manageLogin = async (req, res, next) => {
  try {
    const staff = await Staff.findByPk(req.params.id);
    if (!staff) return error(res, 'Staff not found', 404);

    const { create_login, email, password, allowed_pages } = req.body;

    if (create_login === false) {
      if (staff.user_id) {
        await User.update({ is_active: false }, { where: { id: staff.user_id } });
      }
      await staff.update({ user_id: null, allowed_pages: [] });
      const result = await Staff.findByPk(staff.id, { include: ['user', 'hostel'] });
      return success(res, result, 'Staff login disabled');
    }

    let userId = staff.user_id;
    if (!userId) {
      const loginEmail = email || staff.email;
      if (!loginEmail) return error(res, 'Email is required to create login', 400);
      const existing = await User.findOne({ where: { email: loginEmail } });
      if (existing) return error(res, 'Email already exists', 409);

      const user = await User.create({
        email: loginEmail,
        ...(await passwordFields(password || 'Staff@123')),
        first_name: staff.first_name || 'Staff',
        last_name: staff.last_name || '',
        phone: staff.phone || '',
        role: staff.staff_role === 'reception' ? 'supervisor' : 'staff',
      });
      userId = user.id;
    } else if (password) {
      await User.update(await passwordFields(password), { where: { id: userId } });
    }

    await staff.update({
      user_id: userId,
      ...(email ? { email } : {}),
      ...(Array.isArray(allowed_pages) ? { allowed_pages } : {}),
    });
    const result = await Staff.findByPk(staff.id, { include: ['user', 'hostel'] });
    return success(res, result, 'Staff login & permissions updated');
  } catch (err) {
    next(err);
  }
};

/** The staff member named in the body, when they work at one of the caller's PGs. */
const ownStaff = async (req) => {
  const staff = await Staff.findByPk(Number(req.body.staff_id) || 0, { attributes: ['id', 'hostel_id'] });
  return guardHostelRecord(req, staff, 'Staff');
};

exports.markAttendance = async (req, res, next) => {
  try {
    const access = await ownStaff(req);
    if (!access.ok) return error(res, access.message, access.status);
    const [attendance, created_] = await StaffAttendance.findOrCreate({
      where: { staff_id: req.body.staff_id, date: req.body.date },
      defaults: { ...req.body, marked_by: req.user.id },
    });
    if (!created_) await attendance.update({ ...req.body, marked_by: req.user.id });
    return success(res, attendance, 'Attendance marked');
  } catch (err) {
    next(err);
  }
};

exports.getAttendance = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const where = {};
    if (req.query.date) where.date = req.query.date;
    if (req.query.staffId) where.staff_id = req.query.staffId;
    const { hostelIdsFor, hostelIdClause } = require('../helpers/hostelAccess');
    const clause = hostelIdClause(await hostelIdsFor(req), req.query.hostelId);
    const staffWhere = {};
    if (clause !== undefined) staffWhere.hostel_id = clause;

    const { count, rows } = await StaffAttendance.findAndCountAll({
      where,
      include: [{ model: Staff, as: 'staff', where: staffWhere, required: true, include: ['user'] }],
      order: getSort(req.query, ['date']),
      limit,
      offset,
    });
    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};

exports.requestLeave = async (req, res, next) => {
  try {
    const access = await ownStaff(req);
    if (!access.ok) return error(res, access.message, access.status);
    const leave = await StaffLeave.create(req.body);
    return created(res, leave);
  } catch (err) {
    next(err);
  }
};

exports.enrollFace = async (req, res, next) => {
  try {
    const { FaceEnrollment } = require('../models');
    const staff = await Staff.findByPk(req.params.id);
    if (!staff) return error(res, 'Staff not found', 404);

    const { embedding_cipher, still_path, consent_at } = req.body;
    if (!embedding_cipher && !still_path) {
      return error(res, 'Face embedding or still image path is required', 400);
    }

    const [enrollment, isNew] = await FaceEnrollment.findOrCreate({
      where: {
        hostel_id: staff.hostel_id,
        person_type: 'staff',
        person_id: staff.id,
      },
      defaults: {
        embedding_cipher: embedding_cipher || 'PENDING_ESSL_SYNC',
        still_path: still_path || null,
        consent_at: consent_at ? new Date(consent_at) : new Date(),
        enrolled_by: req.user?.id || null,
      },
    });

    if (!isNew) {
      await enrollment.update({
        ...(embedding_cipher ? { embedding_cipher } : {}),
        ...(still_path ? { still_path } : {}),
        consent_at: consent_at ? new Date(consent_at) : new Date(),
        enrolled_by: req.user?.id || null,
      });
    }

    return success(res, enrollment, 'Staff face enrolled for eSSL comm reader');
  } catch (err) {
    next(err);
  }
};
