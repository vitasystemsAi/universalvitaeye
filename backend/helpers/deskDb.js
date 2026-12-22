const master = require('../models');
const { getModelsForHostel } = require('./hostelContext');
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
  const contexts = [];
  for (const id of ids) contexts.push(await getModelsForHostel(id));
  return contexts;
};

const modelsForHostel = async (hostelId) => getModelsForHostel(hostelId);

const listAcross = async (req, modelName, build) => {
  const contexts = await contextsFor(req);
  const merged = [];
  for (const ctx of contexts) {
    const Model = ctx.models?.[modelName];
    if (!Model) continue;
    const spec = await build(ctx);
    const rows = await Model.findAll(spec);
    rows.forEach((row) => {
      const plain = row.get ? row.get({ plain: true }) : row;
      merged.push(plain);
    });
  }
  merged.sort((a, b) => new Date(b.created_at || b.id || 0) - new Date(a.created_at || a.id || 0));
  return merged;
};

const findOne = async (req, modelName, id, hostelId) => {
  const contexts = await contextsFor(req, hostelId);
  for (const ctx of contexts) {
    const Model = ctx.models?.[modelName];
    if (!Model) continue;
    const row = await Model.findByPk(id);
    if (row) return { ctx, row };
  }
  return null;
};

module.exports = {
  pageRows,
  contextsFor,
  modelsForHostel,
  listAcross,
  findOne,
};
