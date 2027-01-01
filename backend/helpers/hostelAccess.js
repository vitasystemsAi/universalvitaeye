const { Op } = require('sequelize');
const { Hostel, SupervisorHostel, Staff, Tenant } = require('../models');
const { isDemoListing } = require('../services/demoCatalog');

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
  // Staff reach this only on the pages their owner gave them, and only for the PG they work in.
  if (user?.role === 'staff' && await Staff.count({ where: { user_id: user.id, hostel_id: hostel.id } })) return { ok: true, hostel };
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

/** null means every hostel. Demo listings stay off the normal desk. */
const hostelIdsFor = async (req) => {
  if (!req?.user || req.user.role === 'super_admin') return null;
  const demo = req.get('x-vita-demo') === '1';
  let hostels = [];

  if (req.user.role === 'owner') {
    hostels = await Hostel.findAll({
      where: { owner_id: req.user.id },
      attributes: ['id', 'code', 'name'],
    });
  } else if (req.user.role === 'supervisor') {
    const links = await SupervisorHostel.findAll({
      where: { supervisor_id: req.user.id },
      attributes: ['hostel_id'],
    });
    hostels = await Hostel.findAll({
      where: { id: links.map((row) => row.hostel_id) },
      attributes: ['id', 'code', 'name'],
    });
  } else if (req.user.role === 'staff') {
    const staff = await Staff.findOne({ where: { user_id: req.user.id }, attributes: ['hostel_id'] });
    if (staff?.hostel_id) {
      hostels = await Hostel.findAll({
        where: { id: staff.hostel_id },
        attributes: ['id', 'code', 'name'],
      });
    }
  } else if (req.user.role === 'tenant') {
    const tenant = await Tenant.findOne({ where: { user_id: req.user.id }, attributes: ['hostel_id'] })
      || (await require('./deskRecord').locateTenant(req.user.id))?.tenant;
    if (tenant?.hostel_id) {
      hostels = await Hostel.findAll({
        where: { id: tenant.hostel_id },
        attributes: ['id', 'code', 'name'],
      });
    }
  }

  if (!demo) hostels = hostels.filter((hostel) => !isDemoListing(hostel.code, hostel.name));
  return hostels.map((hostel) => Number(hostel.id));
};

/** Hostel ids this request may list. Super admin gets every non-demo PG. */
const listableHostelIds = async (req) => {
  const ids = await hostelIdsFor(req);
  if (ids) return ids;
  const demo = req.get('x-vita-demo') === '1';
  let hostels = await Hostel.findAll({ attributes: ['id', 'code', 'name'] });
  if (!demo) hostels = hostels.filter((hostel) => !isDemoListing(hostel.code, hostel.name));
  return hostels.map((hostel) => Number(hostel.id));
};

const hostelIdClause = (ids, requested) => {
  if (!ids) return requested != null && requested !== '' ? Number(requested) : undefined;
  const wanted = requested != null && requested !== '' ? Number(requested) : null;
  if (wanted) return ids.map(Number).includes(wanted) ? wanted : 0;
  return { [Op.in]: ids.length ? ids : [0] };
};

const applyHostelScope = async (req, where = {}, field = 'hostel_id') => {
  const ids = req.pgHostelIds || await hostelIdsFor(req);
  if (!ids) return where;
  const requested = where[field] != null ? where[field] : req.query.hostelId;
  const clause = hostelIdClause(ids, requested);
  if (clause !== undefined) where[field] = clause;
  return where;
};

const rememberHostelScope = async (req) => {
  const ids = await hostelIdsFor(req);
  if (ids) req.pgHostelIds = ids;
  return ids;
};

const foreignHostel = async (req, hostelId) => {
  const ids = await hostelIdsFor(req);
  if (!ids) return false;
  return !ids.includes(Number(hostelId));
};

module.exports = {
  accessibleHostelWhere,
  listAccessibleHostelIds,
  assertHostelAccess,
  scopeList,
  enforceHostel,
  guardHostelRecord,
  hostelIdsFor,
  listableHostelIds,
  hostelIdClause,
  applyHostelScope,
  rememberHostelScope,
  foreignHostel,
};
