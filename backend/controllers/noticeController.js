const { Op } = require('sequelize');
const { Notice, Hostel, Room } = require('../models');
const { getSort, buildSearchWhere } = require('../utils/pagination');
const { paginated, success, error, created } = require('../utils/response');
const { locateTenant } = require('../helpers/deskRecord');

const getTenantProfile = async (userId) => (await locateTenant(userId))?.tenant || null;
const { applyStaffHostelScope } = require('../helpers/staffScope');

const noticeAudience = (tenant, room) => {
  const audience = [
    { is_emergency: true },
    { target_floor: null, target_room_id: null },
  ];
  if (room) audience.push({ target_floor: room.floor, target_room_id: null });
  if (tenant.room_id) audience.push({ target_room_id: tenant.room_id });
  return audience;
};

const findNotice = async (req) => {
  if (req.user.role === 'tenant') {
    const located = await locateTenant(req.user.id);
    if (located?.ctx.isolated) return located.ctx.models.Notice.findOne({ where: { id: req.params.id, hostel_id: located.tenant.hostel_id } });
  }
  const { findOne } = require('../helpers/deskDb');
  const found = await findOne(req, 'Notice', req.params.id, req.query.hostelId || req.body?.hostel_id);
  if (found) return found.row;
  const notice = await Notice.findByPk(req.params.id, {
    include: [{ model: Hostel, as: 'hostel', attributes: ['id', 'name'] }],
  });
  if (!notice || !['owner', 'supervisor'].includes(req.user.role)) return notice;
  // A notice for every PG belongs to whoever wrote it. One for a single PG belongs to that PG.
  if (notice.hostel_id == null) return req.method === 'GET' || Number(notice.created_by) === Number(req.user.id) ? notice : null;
  return (await require('../helpers/hostelAccess').guardHostelRecord(req, notice)).ok ? notice : null;
};

exports.getAll = async (req, res, next) => {
  try {
    const { liveHostelsFor, listPlain } = require('../services/liveScope');
    const scope = req.user.role === 'tenant' ? null : await liveHostelsFor(req);
    if (scope) {
      const listed = await listPlain(scope, req.query, 'notices', ['title', 'content']);
      return paginated(res, listed.rows, listed);
    }

    const { listAcross, pageRows } = require('../helpers/deskDb');
    let tenant = null;
    let room = null;
    if (req.user.role === 'tenant') {
      const located = await locateTenant(req.user.id);
      if (!located) return error(res, 'Tenant profile not found', 404);
      tenant = located.tenant;
      if (located.ctx.isolated) {
        const where = { hostel_id: tenant.hostel_id };
        if (req.query.type) where.type = req.query.type;
        if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['title', 'content']));
        const own = tenant.room_id ? await located.ctx.models.Room.findByPk(tenant.room_id) : null;
        where[Op.and] = [{ [Op.or]: noticeAudience(tenant, own) }];
        const found = await located.ctx.models.Notice.findAll({ where, order: getSort(req.query, ['created_at']) });
        const page = pageRows(found.map((row) => ({
          ...row.get({ plain: true }), hostel: { id: located.ctx.hostel.id, name: located.ctx.hostel.name },
        })), req.query);
        return paginated(res, page.rows, page);
      }
      room = tenant.room_id ? await Room.findByPk(tenant.room_id) : null;
    }

    const noticeWhere = async (ctx) => {
      const where = {};
      if (req.query.hostelId) where.hostel_id = req.query.hostelId;
      if (req.query.type) where.type = req.query.type;
      if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['title', 'content']));
      if (tenant) {
        where.hostel_id = tenant.hostel_id;
        const branchRoom = tenant.room_id && ctx?.models?.Room
          ? await ctx.models.Room.findByPk(tenant.room_id)
          : room;
        where[Op.or] = noticeAudience(tenant, branchRoom);
      }
      return where;
    };

    const listed = await listAcross(req, 'Notice', async (ctx) => ({
      where: await noticeWhere(ctx),
      include: [{ model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false }],
      order: getSort(req.query, ['created_at']),
    }));

    const masterWhere = await noticeWhere(null);
    const staffScoped = await applyStaffHostelScope(req, res, masterWhere);
    if (staffScoped.forbidden) return staffScoped.response;
    const scopedMaster = await require('../helpers/hostelAccess').applyHostelScope(req, staffScoped.where);
    const masterRows = await Notice.findAll({
      where: scopedMaster,
      include: [{ model: Hostel, as: 'hostel', attributes: ['id', 'name'] }],
      order: getSort(req.query, ['created_at']),
    });
    const seen = new Set(listed.map((row) => `${row.hostel_id || 'all'}:${row.id}:${row.title}`));
    masterRows.forEach((row) => {
      const plain = row.get({ plain: true });
      const key = `${plain.hostel_id || 'all'}:${plain.id}:${plain.title}`;
      if (!seen.has(key)) listed.push(plain);
    });
    listed.sort((a, b) => new Date(b.created_at || b.id || 0) - new Date(a.created_at || a.id || 0));

    const page = pageRows(listed, req.query);
    return paginated(res, page.rows, page);
  } catch (err) {
    next(err);
  }
};

exports.findNotice = findNotice;

exports.getById = async (req, res, next) => {
  try {
    const notice = await findNotice(req);
    if (!notice) return error(res, 'Notice not found', 404);

    if (req.user.role === 'tenant') {
      const tenant = await getTenantProfile(req.user.id);
      if (!tenant) return error(res, 'Tenant profile not found', 404);
      if (Number(notice.hostel_id) !== Number(tenant.hostel_id)) {
        return error(res, 'Forbidden', 403);
      }
    }
    if (req.user.role === 'staff') {
      const { getStaffProfile } = require('../helpers/staffScope');
      const staff = await getStaffProfile(req.user.id);
      if (!staff) return error(res, 'Staff profile not found', 404);
      if (notice.hostel_id && Number(notice.hostel_id) !== Number(staff.hostel_id)) {
        return error(res, 'Forbidden', 403);
      }
    }

    return success(res, notice);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const ownedIds = await require('../helpers/hostelAccess').hostelIdsFor(req);
    let hostelId = req.body.hostel_id ? Number(req.body.hostel_id) : null;
    if (!hostelId && Array.isArray(ownedIds) && ownedIds.length === 1) hostelId = ownedIds[0];
    if (!hostelId && Array.isArray(ownedIds)) {
      if (!ownedIds.length) return error(res, 'Add a PG before you publish a notice', 422);
      // "All" means each PG of this owner: tenants only read notices that carry their own PG.
      const { modelsForHostel } = require('../helpers/deskDb');
      const rows = [];
      for (const id of ownedIds) {
        const own = await modelsForHostel(id);
        rows.push(await (own?.models?.Notice || Notice).create({ ...req.body, hostel_id: id, created_by: req.user.id }));
      }
      return created(res, rows[0]);
    }
    const ctx = hostelId ? await require('../helpers/deskDb').modelsForHostel(hostelId) : null;
    const Model = ctx?.models?.Notice || Notice;
    const record = await Model.create({
      ...req.body,
      hostel_id: hostelId,
      created_by: req.user.id,
    });
    return created(res, record);
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const notice = await findNotice(req);
    if (!notice) return error(res, 'Notice not found', 404);
    await notice.update(req.body);
    return success(res, notice, 'Updated successfully');
  } catch (err) {
    next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const notice = await findNotice(req);
    if (!notice) return error(res, 'Notice not found', 404);
    await notice.destroy();
    return success(res, null, 'Deleted successfully');
  } catch (err) {
    next(err);
  }
};
