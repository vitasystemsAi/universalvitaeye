/** Maintenance page: every ticket (tenant issues and the PG's own jobs), plus repeat servicing. */
const { Op } = require('sequelize');
const { success, created, paginated } = require('../utils/response');
const { pageRows } = require('../helpers/deskDb');
const {
  fail, guard, contextsForRequest, requireHostel, findRecord, deskRole, requireManager,
} = require('../helpers/deskRecord');
const { assignmentIdsFor, assigneesFor, isAssignedToStaff } = require('../helpers/staffScope');
const { push, notifyManagers } = require('../services/deskNotify');
const { indiaDate } = require('../services/gateSync');
const { createAuditLog } = require('../helpers/audit');
const tickets = require('../services/tickets');

const APPROVAL_LIMIT = 5000;
const TYPES = ['room_repair', 'electric', 'plumbing', 'painting', 'furniture', 'other'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const text = (value, max = 2000) => String(value || '').trim().slice(0, max);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(value));
const isOwner = (user) => ['owner', 'super_admin'].includes(user.role);

const open = async (req) => {
  const role = await deskRole(req.user, tickets.PAGE);
  const found = await findRecord(req, 'Maintenance', req.params.id, {
    label: 'Ticket', build: (ctx) => ({ include: tickets.includesFor(ctx, 'job') }),
  });
  if (role === 'worker') {
    const { ids } = await assignmentIdsFor(req.user.id);
    if (!isAssignedToStaff(found.row.assigned_to, ids)) fail(403, 'Forbidden');
  }
  return { ...found, role };
};

const openAsManager = async (req) => {
  const found = await open(req);
  if (found.role !== 'manager') fail(403, 'Forbidden: insufficient permissions');
  return found;
};

const editable = async (ctx, body, { creating = false } = {}) => {
  const patch = {};
  if (creating || body.title !== undefined) {
    patch.title = text(body.title, 255);
    if (!patch.title) fail(422, 'Write what needs to be done');
  }
  if (body.description !== undefined) patch.description = text(body.description);
  if (body.notes !== undefined) patch.notes = text(body.notes);
  if (body.vendor !== undefined) patch.vendor = text(body.vendor, 255) || null;
  if (TYPES.includes(body.type)) patch.type = body.type;
  else if (creating) patch.type = 'other';
  if (PRIORITIES.includes(body.priority)) patch.priority = body.priority;
  if (body.scheduled_date !== undefined) {
    if (body.scheduled_date && !isDate(body.scheduled_date)) fail(422, 'Enter a valid date');
    patch.scheduled_date = body.scheduled_date || null;
  }
  if (body.room_id !== undefined) {
    const room = body.room_id ? await ctx.models.Room.findOne({ where: { id: body.room_id, hostel_id: ctx.hostel.id } }) : null;
    if (body.room_id && !room) fail(422, 'This room is not in the chosen PG');
    patch.room_id = room?.id || null;
  }
  return patch;
};

const tellAssignee = (ctx, job, person, exceptId) => (person.user_id && person.user_id !== Number(exceptId)
  ? push([person.user_id], {
    title: 'New job for you', message: `${job.title} at ${ctx.hostel.name}`, type: 'maintenance', data: { kind: 'job_assigned', maintenance_id: job.id, hostel_id: ctx.hostel.id },
  })
  : null);

exports.listTickets = guard(async (req, res) => {
  const { rows, summary } = await tickets.listTickets(req);
  const page = pageRows(rows, req.query);
  return success(res, { rows: page.rows, total: page.total, page: page.page, limit: page.limit, summary });
});

exports.listAssignees = guard(async (req, res) => {
  await requireManager(req.user, tickets.PAGE);
  const ctx = await requireHostel(req, req.query.hostelId);
  return success(res, await assigneesFor(ctx.hostel.id));
});

exports.getAll = guard(async (req, res) => {
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.type) where.type = req.query.type;
  if (req.query.scheduledDate) where.scheduled_date = req.query.scheduledDate;
  let rows = await tickets.listRows(req, 'job', where);
  const q = text(req.query.search, 80).toLowerCase();
  if (q) rows = rows.filter((row) => [row.title, row.description, row.vendor].some((value) => String(value || '').toLowerCase().includes(q)));
  const page = pageRows(rows, req.query);
  return paginated(res, page.rows, page);
});

exports.getById = guard(async (req, res) => {
  const { ctx, row } = await open(req);
  return success(res, tickets.jobRow(row, ctx));
});

exports.create = guard(async (req, res) => {
  await requireManager(req.user, tickets.PAGE);
  const ctx = await requireHostel(req, req.body.hostel_id);
  const data = await editable(ctx, req.body, { creating: true });
  const person = req.body.assigned_to ? await tickets.requireAssignee(ctx.hostel.id, req.body.assigned_to) : null;
  const job = await ctx.models.Maintenance.create({
    ...data,
    hostel_id: ctx.hostel.id,
    assigned_to: person?.value || null,
    status: data.scheduled_date ? 'scheduled' : 'pending',
    created_by: req.user.id,
    images: req.files?.map((file) => `/uploads/maintenance/${file.filename}`) || [],
  });
  if (person) await tellAssignee(ctx, job, person, req.user.id);
  return created(res, tickets.jobRow(job, ctx));
});

/** Close a job once, and book its cost as an expense in the same PG. */
const finish = async ({ req, ctx, row, role }) => {
  const db = ctx.models;
  const job = await db.sequelize.transaction(async (transaction) => {
    const locked = await db.Maintenance.findByPk(row.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!tickets.JOB_MOVES.completed.includes(locked.status)) fail(422, `This job is already ${locked.status}`);
    if (['pending', 'rejected'].includes(locked.approval_status)) fail(422, 'This quote is not approved');
    const typed = req.body.cost;
    if (typed !== undefined && typed !== '' && role === 'worker') fail(403, 'Only the owner or supervisor can enter the cost');
    const hasTyped = typed !== undefined && typed !== null && typed !== '';
    const amount = Math.round(Number(hasTyped ? typed : (locked.quoted_cost || locked.cost || 0)) * 100) / 100;
    if (!(amount >= 0)) fail(422, 'Enter a valid cost');
    const agreed = locked.approval_status === 'approved' ? Math.max(APPROVAL_LIMIT, Number(locked.quoted_cost) || 0) : APPROVAL_LIMIT;
    if (amount > agreed && !isOwner(req.user)) fail(422, `A cost above ₹${agreed} needs the owner's approval. Send the quote first.`);
    const today = indiaDate();
    await locked.update({ status: 'completed', completed_date: today, cost: amount }, { transaction });
    if (amount > 0) {
      const expense = await db.Expense.create({
        hostel_id: locked.hostel_id,
        category: 'maintenance',
        amount,
        description: locked.title,
        expense_date: today,
        vendor: text(req.body.vendor_name, 255) || locked.vendor || null,
        created_by: req.user.id,
        status: 'approved',
      }, { transaction });
      await db.FinanceTransaction.create({
        hostel_id: locked.hostel_id,
        type: 'expense',
        category: 'maintenance',
        amount,
        reference_id: expense.id,
        reference_type: 'expense',
        transaction_date: today,
        description: locked.title,
        created_by: req.user.id,
      }, { transaction });
    }
    return locked;
  });
  if (role === 'worker') {
    await notifyManagers(ctx.hostel.id, tickets.PAGE, {
      title: 'Job done', message: job.title, type: 'maintenance', data: { kind: 'job_done', maintenance_id: job.id },
    });
  }
  return job;
};

const move = async (req, found, status) => {
  const { row, role } = found;
  const from = tickets.JOB_MOVES[status];
  if (!from) fail(400, 'Invalid status');
  if (status === row.status) return row;
  if (!from.includes(row.status)) fail(422, `This job is already ${row.status.replace(/_/g, ' ')}`);
  if (status === 'completed') return finish({ req, ...found });
  const finished = ['completed', 'cancelled'].includes(row.status);
  if (role === 'worker' && (finished || status !== 'in_progress')) fail(403, 'Only the owner or supervisor can do this');
  if (status === 'in_progress' && ['pending', 'rejected'].includes(row.approval_status)) fail(422, 'This quote is not approved');
  // Its cost is already in Expenses, and finishing it twice would count the money twice.
  if (row.status === 'completed' && Number(row.cost) > 0) fail(422, 'The cost of this job is already in Expenses. Create a new job.');
  await row.update({ status, ...(finished ? { completed_date: null } : {}) });
  return row;
};

exports.update = guard(async (req, res) => {
  const found = await openAsManager(req);
  await found.row.update(await editable(found.ctx, req.body));
  const row = req.body.status ? await move(req, found, req.body.status) : found.row;
  return success(res, tickets.jobRow(row, found.ctx), 'Updated successfully');
});

exports.updateStatus = guard(async (req, res) => {
  const found = await open(req);
  const row = await move(req, found, req.body.status);
  return success(res, tickets.jobRow(row, found.ctx), { in_progress: 'Work started', completed: 'Job done', cancelled: 'Job cancelled' }[row.status] || 'Updated');
});

exports.assign = guard(async (req, res) => {
  const { ctx, row } = await openAsManager(req);
  if (['completed', 'cancelled'].includes(row.status)) fail(422, 'This job is finished. Reopen it first.');
  const person = await tickets.requireAssignee(ctx.hostel.id, req.body.assigned_to);
  await row.update({ assigned_to: person.value });
  await tellAssignee(ctx, row, person, req.user.id);
  return success(res, tickets.jobRow(row, ctx), `Given to ${person.name}`);
});

exports.remove = guard(async (req, res) => {
  const { ctx, row } = await openAsManager(req);
  await row.destroy();
  await createAuditLog({
    userId: req.user.id, action: 'MAINTENANCE_DELETE', entityType: 'maintenance', entityId: row.id,
    oldValues: { title: row.title, status: row.status, cost: row.cost }, newValues: { hostel_id: ctx.hostel.id }, req,
  });
  return success(res, null, 'Deleted successfully');
});

const findPlan = async (req) => {
  await requireManager(req.user, tickets.PAGE);
  const plan = await require('../models').PreventivePlan.findByPk(req.params.id);
  const mine = await contextsForRequest(req);
  if (!plan || !mine.some((ctx) => Number(ctx.hostel.id) === Number(plan.hostel_id))) fail(404, 'Plan not found');
  return plan;
};

exports.listPlans = guard(async (req, res) => {
  await requireManager(req.user, tickets.PAGE);
  const mine = await contextsForRequest(req);
  const rows = await require('../models').PreventivePlan.findAll({
    where: { hostel_id: { [Op.in]: [...mine.map((ctx) => ctx.hostel.id), 0] }, active: true }, order: [['next_on', 'ASC']],
  });
  const names = new Map(mine.map((ctx) => [Number(ctx.hostel.id), ctx.hostel.name]));
  return success(res, rows.map((row) => ({ ...row.toJSON(), hostel: { id: row.hostel_id, name: names.get(Number(row.hostel_id)) } })));
});

exports.createPlan = guard(async (req, res) => {
  await requireManager(req.user, tickets.PAGE);
  const ctx = await requireHostel(req, req.body.hostel_id);
  const plans = require('../services/preventivePlans');
  const plan = await plans.createPlan({ hostelId: ctx.hostel.id, body: req.body });
  return success(res, plan, 'Plan saved');
});

exports.removePlan = guard(async (req, res) => {
  const plan = await findPlan(req);
  await plan.update({ active: false });
  return success(res, null, 'Repeat servicing stopped');
});

exports.usePart = guard(async (req, res) => {
  const { ctx, row } = await openAsManager(req);
  const db = ctx.models;
  const result = await db.sequelize.transaction(async (transaction) => {
    const item = await db.InventoryItem.findOne({
      where: { id: Number(req.body.item_id) || 0, hostel_id: ctx.hostel.id }, transaction, lock: transaction.LOCK.UPDATE,
    });
    if (!item) fail(422, 'Stock item is not in this hostel');
    const qty = Number(req.body.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > item.quantity) fail(422, 'Not enough stock');
    const before = item.quantity;
    const left = before - qty;
    let status = 'available';
    if (left <= 0) status = 'out_of_stock';
    else if (left <= item.min_stock) status = 'low_stock';
    await item.update({ quantity: left, status }, { transaction });
    await db.InventoryTransaction.create({
      item_id: item.id,
      type: 'out',
      quantity: qty,
      previous_quantity: before,
      new_quantity: left,
      remarks: `Used on ticket #${row.id}`,
      performed_by: req.user.id,
      reference_type: 'maintenance',
      reference_id: row.id,
    }, { transaction });
    return { item_id: item.id, quantity: left, ticket_id: row.id };
  });
  return success(res, result, 'Part used');
});

exports.quoteWork = guard(async (req, res) => {
  const { ctx, row } = await openAsManager(req);
  if (['completed', 'cancelled'].includes(row.status)) fail(422, 'This job is finished');
  const quoted = Number(req.body.quoted_cost);
  if (req.body.quoted_cost === undefined || req.body.quoted_cost === '' || !(quoted >= 0)) fail(422, 'quoted_cost is required');
  if (req.body.eta && !isDate(req.body.eta)) fail(422, 'Enter a valid date');
  const waits = quoted > APPROVAL_LIMIT;
  await row.update({
    vendor_id: req.body.vendor_id || null,
    ...(req.body.vendor !== undefined ? { vendor: text(req.body.vendor, 255) || null } : {}),
    quoted_cost: quoted,
    eta: req.body.eta || null,
    approval_status: waits ? 'pending' : 'approved',
  });
  if (waits && ctx.hostel.owner_id) {
    await push([ctx.hostel.owner_id], {
      title: `Approve ${row.title}`,
      message: `Quoted ₹${quoted} is over ₹${APPROVAL_LIMIT}. Approve before the vendor starts.`,
      type: 'maintenance',
      data: { kind: 'work_order_approval', maintenance_id: row.id, hostel_id: ctx.hostel.id },
    });
  }
  return success(res, tickets.jobRow(row, ctx), waits ? 'Waiting for owner approval' : 'Quote accepted');
});

exports.approveWork = guard(async (req, res) => {
  const { ctx, row } = await openAsManager(req);
  if (!isOwner(req.user)) fail(403, 'Only the owner can approve this cost');
  if (row.approval_status !== 'pending') fail(422, 'No quote is waiting for approval');
  const approved = req.body.approved !== false;
  await row.update({ approval_status: approved ? 'approved' : 'rejected' });
  return success(res, tickets.jobRow(row, ctx), approved ? 'Approved' : 'Rejected');
});

exports.completeWork = guard(async (req, res) => {
  const found = await openAsManager(req);
  const row = await finish({ req, ...found });
  return success(res, tickets.jobRow(row, found.ctx), 'Work order completed');
});
