const { Op } = require('sequelize');
const { Hostel, SupervisorHostel, Staff } = require('../models');

const accessibleHostelWhere = async (user) => {
  if (!user) return { id: { [Op.in]: [] } };
  if (user.role === 'super_admin') return {};
  if (user.role === 'owner') return { owner_id: user.id };
  if (user.role === 'supervisor') {
    const assignments = await SupervisorHostel.findAll({
      where: { supervisor_id: user.id },
      attributes: ['hostel_id'],
    });
    return { id: { [Op.in]: assignments.map((row) => row.hostel_id) } };
  }
  return { id: { [Op.in]: [] } };
};

/** null means every hostel (super admin). Everyone else gets only hostels they own or are assigned to. */
const listAccessibleHostelIds = async (user) => {
  if (user?.role === 'super_admin') return null;
  const rows = await Hostel.findAll({
    where: await accessibleHostelWhere(user),
    attributes: ['id'],
  });
  return rows.map((row) => row.id);
};

const assertHostelAccess = async (user, hostelId) => {
  const id = Number(hostelId);
  if (!id) return { ok: false, status: 400, message: 'Select a hostel. Each hostel keeps its own records.' };
  const hostel = await Hostel.findByPk(id);
  if (!hostel) return { ok: false, status: 404, message: 'Hostel not found' };
  if (user?.role === 'super_admin') return { ok: true, hostel };
  if (user?.role === 'owner' && Number(hostel.owner_id) === Number(user.id)) return { ok: true, hostel };
  if (user?.role === 'supervisor') {
    const assignment = await SupervisorHostel.findOne({
      where: { supervisor_id: user.id, hostel_id: hostel.id },
    });
    if (assignment) return { ok: true, hostel };
  }
  return { ok: false, status: 403, message: 'You cannot view another hostel’s records' };
};

/** List and write calls must name one hostel the caller is allowed to open. */
const scopeList = async (req, where = {}) => {
  if (req.user?.role === 'tenant') return { ok: true, where };
  if (req.user?.role === 'staff') {
    const staff = await Staff.findOne({ where: { user_id: req.user.id }, attributes: ['hostel_id'] });
    if (!staff?.hostel_id) return { ok: false, status: 404, message: 'Staff profile not found' };
    where.hostel_id = staff.hostel_id;
    return { ok: true, where };
  }
  const raw = req.query?.hostelId ?? req.body?.hostel_id;
  const hostelId = Number(raw);
  if (!hostelId) {
    return { ok: false, status: 400, message: 'Select a hostel. Each hostel keeps its own records.' };
  }
  const access = await assertHostelAccess(req.user, hostelId);
  if (!access.ok) return access;
  where.hostel_id = access.hostel.id;
  return { ok: true, where, hostel: access.hostel };
};

const enforceHostel = async (req, res, where = {}) => {
  const { error } = require('../utils/response');
  const scoped = await scopeList(req, where);
  if (!scoped.ok) {
    error(res, scoped.message, scoped.status);
    return null;
  }
  return scoped;
};

/** A record from another hostel is reported as missing, so the id does not confirm it exists. */
const guardHostelRecord = async (req, record, label = 'Record') => {
  if (!record) return { ok: false, status: 404, message: `${label} not found` };
  if (record.hostel_id == null || req.user?.role === 'tenant') return { ok: true, record };
  const access = await assertHostelAccess(req.user, record.hostel_id);
  if (!access.ok) return { ok: false, status: 404, message: `${label} not found` };
  return { ok: true, record, hostel: access.hostel };
};

module.exports = {
  accessibleHostelWhere,
  listAccessibleHostelIds,
  assertHostelAccess,
  scopeList,
  enforceHostel,
  guardHostelRecord,
};
