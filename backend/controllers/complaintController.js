/** Room issues sent by tenants. The desk works them as tickets on the Maintenance page. */
const { success, created, paginated } = require('../utils/response');
const { pageRows } = require('../helpers/deskDb');
const {
  fail, guard, requireTenant, requireHostel, findRecord, deskRole, requireManager,
} = require('../helpers/deskRecord');
const { assignmentIdsFor, isAssignedToStaff } = require('../helpers/staffScope');
const { notifyManagers, notifyTenant } = require('../services/deskNotify');
const { createAuditLog } = require('../helpers/audit');
const sla = require('../services/complaintSla');
const tickets = require('../services/tickets');

const CATEGORIES = ['room', 'electric', 'plumbing', 'cleaning', 'food', 'security', 'other'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const text = (value, max = 2000) => String(value || '').trim().slice(0, max);

/** The issue, plus what this person is to it. Someone else's issue is refused. */
const open = async (req) => {
  const role = await deskRole(req.user, tickets.PAGE);
  const found = await findRecord(req, 'Complaint', req.params.id, {
    label: 'Issue', build: (ctx) => ({ include: tickets.includesFor(ctx, 'issue') }),
  });
  if (role === 'tenant') {
    const { tenant } = await requireTenant(req.user.id);
    if (Number(found.row.tenant_id) !== Number(tenant.id)) fail(403, 'Forbidden');
  }
  if (role === 'worker') {
    const { ids } = await assignmentIdsFor(req.user.id);
    if (!isAssignedToStaff(found.row.assigned_to, ids)) fail(403, 'Forbidden');
  }
  return { ...found, role };
};

const log = (ctx, issue, action, userId, notes) => ctx.models.ComplaintTimeline.create({
  complaint_id: issue.id, action, performed_by: userId, notes: notes || null,
});

exports.getAll = guard(async (req, res) => {
  const where = {};
  if (req.query.status) where.status = req.query.status;
  if (req.query.priority) where.priority = req.query.priority;
  if (req.query.tenantId) where.tenant_id = req.query.tenantId;
  let rows = await tickets.listRows(req, 'issue', where);
  const q = text(req.query.search, 80).toLowerCase();
  if (q) rows = rows.filter((row) => `${row.title} ${row.description}`.toLowerCase().includes(q));
  const page = pageRows(rows, req.query);
  return paginated(res, page.rows, page);
});

exports.getById = guard(async (req, res) => {
  const { ctx, row } = await open(req);
  return success(res, tickets.issueRow(row, ctx));
});

exports.create = guard(async (req, res) => {
  const body = req.body || {};
  let ctx;
  let tenant;
  if (req.user.role === 'tenant') {
    ({ ctx, tenant } = await requireTenant(req.user.id));
    if (tenant.status !== 'active') fail(403, 'Only current tenants can send a room issue');
  } else {
    await requireManager(req.user, tickets.PAGE);
    ctx = await requireHostel(req, body.hostel_id);
    tenant = await ctx.models.Tenant.findOne({ where: { id: Number(body.tenant_id) || 0, hostel_id: ctx.hostel.id } });
    if (!tenant) fail(422, 'Choose the tenant who has this issue');
  }
  const title = text(body.title, 255);
  const description = text(body.description);
  if (!title && !description) fail(422, 'Describe the issue');
  const priority = PRIORITIES.includes(body.priority) ? body.priority : 'medium';
  const issue = await ctx.models.Complaint.create({
    hostel_id: ctx.hostel.id,
    tenant_id: tenant.id,
    room_id: tenant.room_id || null,
    title: title || description.slice(0, 80),
    description: description || title,
    category: CATEGORIES.includes(body.category) ? body.category : 'other',
    priority,
    status: 'open',
    images: req.files?.map((file) => `/uploads/complaints/${file.filename}`) || [],
    due_by: sla.dueByFor(priority),
  });
  await log(ctx, issue, 'created', req.user.id, 'Issue sent');
  const room = tenant.room_id ? await ctx.models.Room.findByPk(tenant.room_id, { attributes: ['room_number'] }) : null;
  await notifyManagers(ctx.hostel.id, tickets.PAGE, {
    title: `New room issue${room ? ` · Room ${room.room_number}` : ''}`,
    message: `${tenant.full_name || 'A tenant'}: ${issue.title}`,
    type: 'maintenance',
    data: { kind: 'issue_new', complaint_id: issue.id },
  }, { except: req.user.id });
  return created(res, sla.decorate(issue));
});

exports.update = guard(async (req, res) => {
  const { ctx, row, role } = await open(req);
  if (role !== 'manager') fail(403, 'Forbidden: insufficient permissions');
  const patch = {};
  if (text(req.body.title)) patch.title = text(req.body.title, 255);
  if (text(req.body.description)) patch.description = text(req.body.description);
  if (CATEGORIES.includes(req.body.category)) patch.category = req.body.category;
  if (PRIORITIES.includes(req.body.priority) && req.body.priority !== row.priority) {
    patch.priority = req.body.priority;
    patch.due_by = sla.dueByFor(req.body.priority, row.created_at || row.createdAt);
  }
  await row.update(patch);
  return success(res, tickets.issueRow(row, ctx), 'Updated successfully');
});

exports.assign = guard(async (req, res) => {
  const { ctx, row, role } = await open(req);
  if (role !== 'manager') fail(403, 'Forbidden: insufficient permissions');
  if (!['open', 'assigned', 'in_progress'].includes(row.status)) fail(422, 'This issue is finished. Reopen it first.');
  const person = await tickets.requireAssignee(ctx.hostel.id, req.body.assigned_to);
  await row.update({ assigned_to: person.value, status: row.status === 'in_progress' ? 'in_progress' : 'assigned' });
  await log(ctx, row, 'assigned', req.user.id, `Given to ${person.name}`);
  await require('../services/notifyService').notifyComplaintAssigned(row);
  return success(res, tickets.issueRow(row, ctx), `Given to ${person.name}`);
});

const move = async (req, status, notes) => {
  const rule = tickets.ISSUE_MOVES[status];
  if (!rule) fail(400, 'Invalid status');
  const { ctx, row, role } = await open(req);
  if (role === 'tenant' && row.status !== 'resolved') fail(403, 'You can confirm the repair once the PG marks it done');
  if (!rule.from.includes(row.status)) fail(422, `This issue is already ${row.status.replace(/_/g, ' ')}, so it cannot be changed to ${status.replace(/_/g, ' ')}`);
  const reopening = status === 'in_progress' && ['resolved', 'closed', 'rejected'].includes(row.status);
  if (role === 'worker' && (reopening || !['in_progress', 'resolved'].includes(status))) fail(403, 'Only the owner or supervisor can do this');
  if (status === 'rejected' && !notes) fail(422, 'Write the reason. The tenant will see it.');

  const patch = { status };
  if (status === 'resolved') Object.assign(patch, { resolved_at: new Date(), resolved_by: req.user.id, resolution: notes || row.resolution || null });
  if (status === 'rejected') patch.resolution = notes;
  if (reopening) Object.assign(patch, { resolved_at: null, resolved_by: null, due_by: sla.dueByFor(row.priority) });
  await row.update(patch);
  const step = { resolved: 'completed', closed: 'checked' }[status] || (reopening ? 'reopened' : status);
  await log(ctx, row, step, req.user.id, notes || {
    completed: 'Marked done', checked: 'Checked: repaired', reopened: 'Not fixed. Work started again', in_progress: 'Work started',
  }[step]);

  const data = { complaint_id: row.id, status };
  if (role === 'tenant') {
    const name = row.tenant?.full_name || 'The tenant';
    const note = reopening
      ? { title: 'Tenant says it is not fixed', message: `${name}: ${row.title}${notes ? `. ${notes}` : ''}` }
      : { title: 'Tenant confirmed the repair', message: `${name}: ${row.title}` };
    await notifyManagers(ctx.hostel.id, tickets.PAGE, { ...note, type: 'maintenance', data: { ...data, kind: 'issue_checked' } });
  } else {
    if (status === 'resolved') {
      await require('../services/notifyService').notifyComplaintResolved(row);
      if (role === 'worker') {
        await notifyManagers(ctx.hostel.id, tickets.PAGE, {
          title: 'Repair done, please check', message: row.title, type: 'maintenance', data: { ...data, kind: 'issue_done' },
        });
      }
    } else {
      const words = { in_progress: reopening ? 'Work has started again.' : 'Work has started.', closed: 'Checked and closed.', rejected: `Not accepted: ${notes}` }[status];
      await notifyTenant(row.tenant, { title: `Room issue · ${row.title}`, message: words, type: 'complaint', data: { ...data, kind: 'complaint_sla' } });
    }
  }
  return { ctx, row };
};

exports.updateStatus = guard(async (req, res) => {
  const { ctx, row } = await move(req, req.body.status, text(req.body.notes));
  return success(res, tickets.issueRow(row, ctx), {
    in_progress: 'Work started', resolved: 'Marked done. Waiting for a check', closed: 'Checked and closed', rejected: 'Issue rejected',
  }[row.status]);
});

exports.resolve = guard(async (req, res) => {
  const { ctx, row } = await move(req, 'resolved', text(req.body.resolution));
  return success(res, tickets.issueRow(row, ctx), 'Marked done. Waiting for a check');
});

exports.remove = guard(async (req, res) => {
  const { ctx, row, role } = await open(req);
  if (role !== 'manager') fail(403, 'Forbidden: insufficient permissions');
  await row.destroy();
  await createAuditLog({
    userId: req.user.id, action: 'ISSUE_DELETE', entityType: 'complaint', entityId: row.id,
    oldValues: { title: row.title, status: row.status }, newValues: { hostel_id: ctx.hostel.id }, req,
  });
  return success(res, null, 'Deleted successfully');
});
