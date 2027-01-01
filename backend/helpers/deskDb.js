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

const listAcross = async (req, modelName, build) => {
  const contexts = await contextsFor(req);
  const perPg = await mapLimit(contexts, async (ctx) => {
    const Model = ctx.models?.[modelName];
    if (!Model) return [];
    const rows = await Model.findAll(await build(ctx));
    return rows.map((row) => (row.get ? row.get({ plain: true }) : row));
  });
  const merged = perPg.flat();
  merged.sort((a, b) => new Date(b.created_at || b.id || 0) - new Date(a.created_at || a.id || 0));
  return merged;
};

const findOne = async (req, modelName, id, hostelId) => {
  const contexts = await contextsFor(req, hostelId);
  const hits = await mapLimit(contexts, async (ctx) => {
    const row = await ctx.models?.[modelName]?.findByPk(id);
    return row ? { ctx, row } : null;
  });
  return hits.find(Boolean) || null;
};

module.exports = {
  pageRows,
  contextsFor,
  modelsForHostel,
  listAcross,
  findOne,
};
