const master = require('../models');
const { getModelsForHostel, getModelsForHostels } = require('./hostelContext');
const { mapLimit } = require('../utils/mapLimit');
const { hostelIdsFor } = require('./hostelAccess');

const pageRows = (rows, query) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(query.limit, 10) || 10));
  const offset = (page - 1) * limit;
  return { page, limit, total: rows.length, rows: rows.slice(offset, offset + limit) };
};

const contextsFor = async (req, hostelId) => {
  let ids = await hostelIdsFor(req);
  const requested = hostelId || req.query?.hostelId || req.body?.hostel_id;
  if (requested) {
    const id = Number(requested);
    if (Array.isArray(ids) && !ids.map(Number).includes(id)) return [];
    ids = [id];
  } else if (!Array.isArray(ids)) {
    const hostels = await master.Hostel.findAll({ attributes: ['id'] });
    ids = hostels.map((hostel) => hostel.id);
  }
  return getModelsForHostels(ids);
};

const modelsForHostel = async (hostelId) => getModelsForHostel(hostelId);

/** PGs without their own database share one set of tables, so every lookup there must name the PG. */
const ownRowsWhere = async (ctx, Model, where) => {
  if (ctx.isolated || !ctx.hostel) return where || {};
  const { Op } = require('sequelize');
  const columns = Model.rawAttributes || {};
  let own = null;
  if (columns.hostel_id) own = { hostel_id: ctx.hostel.id };
  else if (columns.tenant_id) {
    const tenants = await ctx.models.Tenant.findAll({ where: { hostel_id: ctx.hostel.id }, attributes: ['id'], paranoid: false });
    own = { tenant_id: { [Op.in]: tenants.map((row) => row.id) } };
  }
  return own ? { [Op.and]: [where || {}, own] } : where || {};
};

const listAcross = async (req, modelName, build) => {
  const contexts = await contextsFor(req);
  const perPg = await mapLimit(contexts, async (ctx) => {
    const Model = ctx.models?.[modelName];
    if (!Model) return [];
    const options = await build(ctx);
    const rows = await Model.findAll({ ...options, where: await ownRowsWhere(ctx, Model, options.where) });
    return rows.map((row) => (row.get ? row.get({ plain: true }) : row));
  });
  const merged = perPg.flat();
  merged.sort((a, b) => new Date(b.created_at || b.id || 0) - new Date(a.created_at || a.id || 0));
  return merged;
};

const findOne = async (req, modelName, id, hostelId) => {
  const contexts = await contextsFor(req, hostelId);
  const hits = await mapLimit(contexts, async (ctx) => {
    const Model = ctx.models?.[modelName];
    const row = Model ? await Model.findOne({ where: await ownRowsWhere(ctx, Model, { id: Number(id) || 0 }) }) : null;
    return row ? { ctx, row } : null;
  });
  const found = hits.filter(Boolean);
  // Ids repeat between PG databases, so a change must name its PG when more than one has this id.
  if (found.length > 1 && req.method !== 'GET') {
    throw Object.assign(new Error('Choose the PG this record belongs to'), { statusCode: 409 });
  }
  return found[0] || null;
};

module.exports = {
  pageRows,
  contextsFor,
  modelsForHostel,
  listAcross,
  findOne,
};
