/**
 * Find one record in the right PG. Each PG may keep its own database and ids repeat between them,
 * so a lookup always carries the PG and never falls through to another owner's row.
 */
const { getModelsForHostel, getModelsForHostels } = require('./hostelContext');
const { mapLimit } = require('../utils/mapLimit');
const { hostelIdsFor } = require('./hostelAccess');

const fail = (statusCode, message) => {
  throw Object.assign(new Error(message), { statusCode });
};

const ACTIVE_FIRST = (a, b) => Number(b.tenant.status === 'active') - Number(a.tenant.status === 'active');

/** The stay behind a tenant login, wherever that PG keeps its tenants. */
const locateTenant = async (userId) => {
  const { Tenant, Hostel } = require('../models');
  const { Op } = require('sequelize');
  const found = (await Tenant.findAll({ where: { user_id: userId }, order: [['id', 'DESC']] }))
    .map((tenant) => ({ tenant, main: true }));
  const branches = await Hostel.findAll({ where: { database_name: { [Op.ne]: null } } });
  const hits = (await mapLimit(branches, async (hostel) => {
    let ctx;
    try {
      ctx = await getModelsForHostel(hostel);
    } catch {
      return null;
    }
    const tenant = await ctx.models.Tenant.findOne({ where: { user_id: userId, hostel_id: hostel.id }, order: [['id', 'DESC']] });
    return tenant ? { ctx, tenant } : null;
  })).filter(Boolean);
  const mainHostels = found.length
    ? await Hostel.findAll({ where: { id: [...new Set(found.map((row) => row.tenant.hostel_id))] } })
    : [];
  const hostelById = new Map(mainHostels.map((hostel) => [Number(hostel.id), hostel]));
  for (const row of found) {
    // A PG with its own database is read from there; the main copy is only used when it has none.
    if (hits.some((hit) => Number(hit.tenant.hostel_id) === Number(row.tenant.hostel_id))) continue;
    const hostel = hostelById.get(Number(row.tenant.hostel_id)) || null;
    hits.push({ tenant: row.tenant, ctx: { hostel, models: require('../models'), sequelize: Tenant.sequelize, isolated: false } });
  }
  return hits.sort(ACTIVE_FIRST)[0] || null;
};

const requireTenant = async (userId) => (await locateTenant(userId)) || fail(404, 'Tenant profile not found');

/** Every PG this request may touch. Naming one that is not theirs gives none. */
const contextsForRequest = async (req) => {
  if (req.user.role === 'tenant') return [(await requireTenant(req.user.id)).ctx];
  const requested = Number(req.query?.hostelId || req.query?.hostel_id || req.body?.hostel_id) || null;
  let ids = await hostelIdsFor(req);
  if (requested) {
    if (ids && !ids.map(Number).includes(requested)) return [];
    ids = [requested];
  } else if (!ids) {
    ids = (await require('../models').Hostel.findAll({ attributes: ['id'] })).map((row) => row.id);
  }
  return (await getModelsForHostels(ids)).filter((ctx) => ctx.hostel);
};

/** The PG a new record goes into. */
const requireHostel = async (req, hostelId) => {
  const id = Number(hostelId) || null;
  const ids = await hostelIdsFor(req);
  const target = id || (ids?.length === 1 ? ids[0] : null);
  if (!target) fail(422, 'Choose the PG');
  if (ids && !ids.map(Number).includes(Number(target))) fail(403, 'This PG is not yours');
  const ctx = await getModelsForHostel(target);
  if (!ctx.hostel) fail(404, 'PG not found');
  return ctx;
};

const findRecord = async (req, modelName, id, { label = 'Record', build, unscoped = false } = {}) => {
  const found = await mapLimit(await contextsForRequest(req), async (ctx) => {
    const Model = unscoped ? ctx.models[modelName].unscoped() : ctx.models[modelName];
    const row = await Model.findOne({ where: { id: Number(id) || 0, hostel_id: ctx.hostel.id }, ...(build ? build(ctx) : {}) });
    return row ? { ctx, row } : null;
  });
  const hits = found.filter(Boolean);
  if (!hits.length) fail(404, `${label} not found`);
  if (hits.length > 1) fail(409, 'More than one PG has this number. Choose the PG and try again.');
  return hits[0];
};

/**
 * What the caller may do on a page: 'tenant', 'worker' (only jobs given to them) or 'manager'.
 * Staff who were granted the page work it like a supervisor.
 */
const deskRole = async (user, pageKey) => {
  if (['super_admin', 'owner'].includes(user.role)) return 'manager';
  if (user.role === 'tenant') return 'tenant';
  const { Staff } = require('../models');
  const staff = await Staff.findOne({ where: { user_id: user.id }, attributes: ['allowed_pages'] });
  const pages = Array.isArray(staff?.allowed_pages) ? staff.allowed_pages : [];
  if (user.role === 'supervisor') {
    if (pages.length && !pages.includes(pageKey)) fail(403, `Forbidden: no access to ${pageKey}`);
    return 'manager';
  }
  return pages.includes(pageKey) ? 'manager' : 'worker';
};

const requireManager = async (user, pageKey) => {
  if (await deskRole(user, pageKey) !== 'manager') fail(403, 'Forbidden: insufficient permissions');
};

/** Express handler that sends an expected refusal as its own message. */
const guard = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.statusCode) require('../utils/response').error(res, err.message, err.statusCode);
    else next(err);
  }
};

module.exports = {
  fail, guard, locateTenant, requireTenant, contextsForRequest, requireHostel, findRecord, deskRole, requireManager,
};
