const { InventoryItem } = require('../models');
const { success, error } = require('../utils/response');

exports.getAll = async (req, res, next) => {
  const { liveHostelsFor, listPlain } = require('../services/liveScope');
  const { paginated } = require('../utils/response');
  const scope = await liveHostelsFor(req);
  if (scope) {
    const listed = await listPlain(scope, req.query, 'inventory_items', ['name', 'location']);
    return paginated(res, listed.rows, listed);
  }
  const { listAcross, pageRows } = require('../helpers/deskDb');
  const { buildSearchWhere } = require('../utils/pagination');
  const listed = await listAcross(req, 'InventoryItem', (ctx) => {
    const where = {};
    if (req.query.category) where.category = req.query.category;
    if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['name', 'location']));
    return {
      where,
      include: [{ model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false }],
    };
  });
  const page = pageRows(listed, req.query);
  return paginated(res, page.rows, page);
};

const findItem = (req) => require('../helpers/deskDb').findOne(req, 'InventoryItem', req.params.id);

exports.getById = async (req, res, next) => {
  try {
    const found = await findItem(req);
    return found ? success(res, found.row) : error(res, 'Item not found', 404);
  } catch (err) { return next(err); }
};
exports.create = async (req, res, next) => {
  try {
    const { created } = require('../utils/response');
    const hostelId = req.body.hostel_id;
    const ctx = hostelId ? await require('../helpers/deskDb').modelsForHostel(hostelId) : null;
    const Model = ctx?.models?.InventoryItem || InventoryItem;
    return created(res, await Model.create(req.body));
  } catch (err) {
    next(err);
  }
};
exports.update = async (req, res, next) => {
  try {
    const found = await findItem(req);
    if (!found) return error(res, 'Item not found', 404);
    const changes = { ...req.body };
    if (found.ctx.isolated) delete changes.hostel_id;
    await found.row.update(changes);
    return success(res, found.row, 'Updated successfully');
  } catch (err) { return next(err); }
};
exports.remove = async (req, res, next) => {
  try {
    const found = await findItem(req);
    if (!found) return error(res, 'Item not found', 404);
    await found.row.destroy();
    return success(res, null, 'Deleted successfully');
  } catch (err) { return next(err); }
};

exports.adjustStock = async (req, res, next) => {
  try {
    const found = await require('../helpers/deskDb').findOne(req, 'InventoryItem', req.params.id, req.body.hostel_id || req.query.hostelId);
    const item = found?.row;
    if (!item) return require('../utils/response').error(res, 'Item not found', 404);

    const { type, remarks } = req.body;
    const quantity = Number(req.body.quantity);
    if (!['in', 'out', 'damage', 'adjustment'].includes(type)) return error(res, 'Choose what changed', 422);
    if (!Number.isInteger(quantity) || quantity < 0 || (quantity === 0 && type !== 'adjustment')) {
      return error(res, 'Enter a whole number for the quantity', 422);
    }
    const prevQty = Number(item.quantity) || 0;
    if (['out', 'damage'].includes(type) && quantity > prevQty) return error(res, `Only ${prevQty} in stock`, 422);
    let newQty = prevQty;

    if (type === 'in') newQty += quantity;
    else if (type === 'out' || type === 'damage') newQty -= quantity;
    else if (type === 'adjustment') newQty = quantity;

    let status = 'available';
    if (newQty <= 0) status = 'out_of_stock';
    else if (newQty <= item.min_stock) status = 'low_stock';

    await item.update({ quantity: Math.max(0, newQty), status });
    await found.ctx.models.InventoryTransaction.create({
      item_id: item.id,
      type,
      quantity,
      previous_quantity: prevQty,
      new_quantity: Math.max(0, newQty),
      remarks,
      performed_by: req.user.id,
    });

    return success(res, item, 'Stock updated');
  } catch (err) {
    next(err);
  }
};
