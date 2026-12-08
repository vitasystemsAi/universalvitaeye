const { Maintenance, Hostel, Room } = require('../models');
const createCrudController = require('../utils/crudController');
const { getPagination, getSort, buildSearchWhere } = require('../utils/pagination');
const { paginated, success, error } = require('../utils/response');
const { applyStaffJobScope, assignmentIdsFor, isAssignedToStaff } = require('../helpers/staffScope');

const includes = [
  { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
  { model: Room, as: 'room', attributes: ['id', 'room_number'] },
];

const base = createCrudController(Maintenance, {
  includes,
  searchFields: ['title', 'description', 'vendor'],
  filterBuilder: (req) => {
    const where = {};
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.status) where.status = req.query.status;
    if (req.query.type) where.type = req.query.type;
    return where;
  },
  beforeCreate: async (req) => ({
    ...req.body,
    created_by: req.user.id,
    images: req.files?.map((f) => `/uploads/maintenance/${f.filename}`) || [],
  }),
});

exports.getAll = async (req, res, next) => {
  try {
    const { liveHostelsFor, listPlain } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listPlain(scope, req.query, 'maintenance', ['title', 'description', 'vendor']);
      return paginated(res, listed.rows, listed);
    }

    const { listAcross, pageRows } = require('../helpers/deskDb');
    const listed = await listAcross(req, 'Maintenance', (ctx) => {
      const where = {};
      if (req.query.status) where.status = req.query.status;
      if (req.query.type) where.type = req.query.type;
      if (req.query.scheduledDate) where.scheduled_date = req.query.scheduledDate;
      if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['title', 'description', 'vendor']));
      return {
        where,
        include: [
          { model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false },
          { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
        ],
        order: getSort(req.query, ['scheduled_date', 'created_at']),
      };
    });
    const page = pageRows(listed, req.query);
    return paginated(res, page.rows, page);

    const { page, limit, offset } = getPagination(req.query);
    let where = {};
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.status) where.status = req.query.status;
    if (req.query.type) where.type = req.query.type;
    if (req.query.scheduledDate) where.scheduled_date = req.query.scheduledDate;
    if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['title', 'description', 'vendor']));

    const staffScoped = await applyStaffJobScope(req, res, where);
    if (staffScoped.forbidden) return staffScoped.response;
    where = await require('../helpers/hostelAccess').applyHostelScope(req, staffScoped.where);

    const { count, rows } = await Maintenance.findAndCountAll({
      where,
      include: includes,
      order: getSort(req.query, ['scheduled_date', 'created_at']),
      limit,
      offset,
    });
    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const record = await Maintenance.findByPk(req.params.id, { include: includes });
    if (!record) return error(res, 'Maintenance not found', 404);
    if (req.user.role === 'staff') {
      const { ids } = await assignmentIdsFor(req.user.id);
      if (!isAssignedToStaff(record.assigned_to, ids)) {
        return error(res, 'Forbidden', 403);
      }
    }
    return success(res, record);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const { created } = require('../utils/response');
    const hostelId = req.body.hostel_id;
    const ctx = hostelId ? await require('../helpers/deskDb').modelsForHostel(hostelId) : null;
    const Model = ctx?.models?.Maintenance || Maintenance;
    const record = await Model.create({
      ...req.body,
      created_by: req.user.id,
      images: req.files?.map((f) => `/uploads/maintenance/${f.filename}`) || [],
    });
    return created(res, record);
  } catch (err) {
    next(err);
  }
};
exports.update = base.update;
exports.remove = base.remove;

exports.listPlans = async (req, res, next) => {
  try {
    const { PreventivePlan } = require('../models');
    const where = {};
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    const rows = await PreventivePlan.findAll({ where, order: [['next_on', 'ASC']] });
    return success(res, rows);
  } catch (err) { next(err); }
};

exports.createPlan = async (req, res, next) => {
  try {
    const hostelId = Number(req.body.hostel_id);
    if (!hostelId) return error(res, 'hostel_id is required', 422);
    const plan = await require('../services/preventivePlans').createPlan({ hostelId, body: req.body });
    return success(res, plan, 'Plan saved');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const APPROVAL_LIMIT = 5000;

exports.usePart = async (req, res, next) => {
  try {
    const { InventoryItem, InventoryTransaction, Maintenance } = require('../models');
    const ticket = await Maintenance.findByPk(req.params.id);
    if (!ticket) return error(res, 'Ticket not found', 404);
    const item = await InventoryItem.findByPk(req.body.item_id);
    if (!item || Number(item.hostel_id) !== Number(ticket.hostel_id)) {
      return error(res, 'Stock item is not in this hostel', 422);
    }
    const qty = Number(req.body.quantity);
    if (!(qty >= 1) || qty > item.quantity) return error(res, 'Not enough stock', 422);
    const prev = item.quantity;
    const nextQty = prev - qty;
    let status = 'available';
    if (nextQty <= 0) status = 'out_of_stock';
    else if (nextQty <= item.min_stock) status = 'low_stock';
    await item.update({ quantity: nextQty, status });
    await InventoryTransaction.create({
      item_id: item.id,
      type: 'out',
      quantity: qty,
      previous_quantity: prev,
      new_quantity: nextQty,
      remarks: `Used on ticket #${ticket.id}`,
      performed_by: req.user.id,
      reference_type: 'maintenance',
      reference_id: ticket.id,
    });
    return success(res, { item_id: item.id, quantity: nextQty, ticket_id: ticket.id }, 'Part used');
  } catch (err) { next(err); }
};

exports.quoteWork = async (req, res, next) => {
  try {
    const ticket = await require('../models').Maintenance.findByPk(req.params.id);
    if (!ticket) return error(res, 'Ticket not found', 404);
    const quoted = Number(req.body.quoted_cost);
    if (!(quoted >= 0)) return error(res, 'quoted_cost is required', 422);
    await ticket.update({
      vendor_id: req.body.vendor_id || null,
      quoted_cost: quoted,
      eta: req.body.eta || null,
      approval_status: quoted > APPROVAL_LIMIT ? 'pending' : 'approved',
    });
    if (quoted > APPROVAL_LIMIT) {
      const hostel = await require('../models').Hostel.findByPk(ticket.hostel_id);
      if (hostel?.owner_id) {
        await require('../models').Notification.create({
          user_id: hostel.owner_id,
          title: `Approve ${ticket.title}`,
          message: `Quoted ₹${quoted} is over ₹${APPROVAL_LIMIT}. Approve before the vendor starts.`,
          type: 'maintenance',
          data: { kind: 'work_order_approval', maintenance_id: ticket.id },
        }).catch(() => null);
      }
    }
    return success(res, ticket, quoted > APPROVAL_LIMIT ? 'Waiting for owner approval' : 'Quote accepted');
  } catch (err) { next(err); }
};

exports.approveWork = async (req, res, next) => {
  try {
    const ticket = await require('../models').Maintenance.findByPk(req.params.id);
    if (!ticket) return error(res, 'Ticket not found', 404);
    if (req.user.role !== 'owner' && req.user.role !== 'super_admin') {
      return error(res, 'Only the owner can approve this cost', 403);
    }
    const approved = req.body.approved !== false;
    await ticket.update({ approval_status: approved ? 'approved' : 'rejected' });
    return success(res, ticket, approved ? 'Approved' : 'Rejected');
  } catch (err) { next(err); }
};

exports.completeWork = async (req, res, next) => {
  try {
    const { Maintenance, Expense, FinanceTransaction } = require('../models');
    const ticket = await Maintenance.findByPk(req.params.id);
    if (!ticket) return error(res, 'Ticket not found', 404);
    if (ticket.approval_status === 'pending' || ticket.approval_status === 'rejected') {
      return error(res, 'This quote is not approved', 422);
    }
    await ticket.update({
      status: 'completed',
      completed_date: require('dayjs')().format('YYYY-MM-DD'),
      cost: ticket.quoted_cost || ticket.cost,
    });
    const amount = Number(ticket.cost) || 0;
    if (amount > 0) {
      const expense = await Expense.create({
        hostel_id: ticket.hostel_id,
        category: 'maintenance',
        amount,
        description: ticket.title,
        expense_date: ticket.completed_date,
        vendor: req.body.vendor_name || null,
        created_by: req.user.id,
        status: 'approved',
      });
      await FinanceTransaction.create({
        hostel_id: ticket.hostel_id,
        type: 'expense',
        category: 'maintenance',
        amount,
        reference_id: expense.id,
        reference_type: 'expense',
        transaction_date: ticket.completed_date,
        description: ticket.title,
        created_by: req.user.id,
      });
    }
    return success(res, ticket, 'Work order completed');
  } catch (err) { next(err); }
};
