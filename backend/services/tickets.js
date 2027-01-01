/**
 * Maintenance desk. A tenant's room issue (Complaint) and the PG's own job (Maintenance) are both tickets
 * and share one set of stages: new, assigned, working, check, done, dropped.
 * An issue waits at "check" until the tenant or the desk confirms the repair.
 */
const { Op } = require('sequelize');
const { fail, contextsForRequest, deskRole, locateTenant } = require('../helpers/deskRecord');
const { assignmentIdsFor, assigneesFor, pickAssignee } = require('../helpers/staffScope');
const { indiaDate } = require('./gateSync');
const sla = require('./complaintSla');

const PAGE = 'maintenance';
const STAGES = ['new', 'assigned', 'working', 'check', 'done', 'dropped'];
const ISSUE_STAGE = { open: 'new', assigned: 'assigned', in_progress: 'working', resolved: 'check', closed: 'done', rejected: 'dropped' };
const JOB_STAGE = { in_progress: 'working', completed: 'done', cancelled: 'dropped' };
const FINISHED = ['done', 'dropped'];

/** Which status an issue may move to, and who may do it. */
const ISSUE_MOVES = {
  in_progress: { from: ['open', 'assigned', 'resolved', 'closed', 'rejected'] },
  resolved: { from: ['open', 'assigned', 'in_progress'] },
  closed: { from: ['resolved'] },
  rejected: { from: ['open', 'assigned', 'in_progress'] },
};
const JOB_MOVES = {
  pending: ['scheduled', 'cancelled'],
  scheduled: ['pending', 'cancelled'],
  in_progress: ['pending', 'scheduled', 'completed', 'cancelled'],
  completed: ['pending', 'scheduled', 'in_progress'],
  cancelled: ['pending', 'scheduled', 'in_progress'],
};

const issueStage = (row) => ISSUE_STAGE[row.status] || 'new';
const jobStage = (row) => JOB_STAGE[row.status] || (row.assigned_to ? 'assigned' : 'new');

const includesFor = (ctx, kind) => [
  { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
  ...(kind === 'issue' ? [
    { model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name', 'user_id'], required: false, paranoid: false },
    { model: ctx.models.ComplaintTimeline, as: 'timeline', required: false },
  ] : []),
];

/** Tenant photos are private, so each one goes out as a link that works for a short time. */
const photosOf = (images) => {
  const list = typeof images === 'string' ? JSON.parse(images || '[]') : images;
  return Array.isArray(list) ? list.map(require('./uploadAccess').signPrivateUrl) : [];
};

const plain = (row, ctx) => ({ ...(row.get ? row.get({ plain: true }) : row), hostel: { id: ctx.hostel.id, name: ctx.hostel.name } });

const issueRow = (row, ctx) => ({ ...sla.decorate(plain(row, ctx)), images: photosOf(row.images), stage: issueStage(row) });

const jobRow = (row, ctx) => {
  const json = plain(row, ctx);
  const stage = jobStage(json);
  return { ...json, stage, overdue: Boolean(json.scheduled_date && !FINISHED.includes(stage) && json.scheduled_date < indiaDate()) };
};

const ticketOf = (kind, json, assignee) => ({
  key: `${kind}-${json.hostel_id}-${json.id}`,
  kind,
  id: json.id,
  hostel_id: json.hostel_id,
  hostel: json.hostel,
  room: json.room || null,
  tenant: json.tenant ? { id: json.tenant.id, full_name: json.tenant.full_name } : null,
  title: json.title,
  description: json.description,
  category: kind === 'issue' ? json.category : json.type,
  priority: json.priority,
  status: json.status,
  stage: json.stage,
  overdue: json.overdue,
  due: kind === 'issue' ? json.due_by : json.scheduled_date,
  assigned_to: json.assigned_to || null,
  assignee_name: assignee?.name || null,
  images: kind === 'issue' && !json.read_only ? json.images : photosOf(json.images),
  resolution: json.resolution || null,
  timeline: (json.timeline || []).slice().sort((a, b) => a.id - b.id),
  quoted_cost: json.quoted_cost ?? null,
  approval_status: json.approval_status || null,
  cost: json.cost ?? null,
  created_at: json.created_at || json.createdAt,
  completed_at: json.resolved_at || json.completed_date || null,
  read_only: Boolean(json.read_only),
});

/** Which rows the caller sees: all of the PG, only their own jobs, or only their own issues. */
const visibleWhere = async (req) => {
  const role = await deskRole(req.user, PAGE);
  if (role === 'manager') return { role, where: {} };
  if (role === 'tenant') {
    const located = await locateTenant(req.user.id);
    if (!located) fail(404, 'Tenant profile not found');
    return { role, where: { tenant_id: located.tenant.id } };
  }
  const { staff, ids } = await assignmentIdsFor(req.user.id);
  if (!staff) fail(404, 'Staff profile not found');
  return { role, where: { assigned_to: { [Op.in]: ids } } };
};

const listRows = async (req, kind, where = {}) => {
  const seen = await visibleWhere(req);
  const model = kind === 'issue' ? 'Complaint' : 'Maintenance';
  const perPg = await require('../utils/mapLimit').mapLimit(await contextsForRequest(req), async (ctx) => {
    const found = await ctx.models[model].findAll({
      where: { ...where, ...seen.where, hostel_id: ctx.hostel.id },
      include: includesFor(ctx, kind),
      order: [['id', 'DESC']],
    });
    return found.map((row) => (kind === 'issue' ? issueRow(row, ctx) : jobRow(row, ctx)));
  });
  return perPg.flat().sort((a, b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt));
};

const liveRows = async (req) => {
  if (['tenant', 'staff'].includes(req.user.role)) return null;
  const { liveHostelsFor, listPlain } = require('./liveScope');
  const scope = await liveHostelsFor(req);
  if (!scope) return null;
  const all = { hostelId: req.query.hostelId, limit: 1000 };
  const issues = await listPlain(scope, all, 'complaints', []);
  const jobs = await listPlain(scope, all, 'maintenance', []);
  return {
    issues: issues.rows.map((row) => ({ ...sla.decorate(row), stage: issueStage(row) })),
    jobs: jobs.rows.map((row) => ({ ...row, stage: jobStage(row), overdue: false })),
  };
};

/** One list for the Maintenance page, with a count for each stage. */
const listTickets = async (req) => {
  const live = await liveRows(req);
  const issues = live ? live.issues : await listRows(req, 'issue');
  const jobs = live ? live.jobs : await listRows(req, 'job');
  const teams = new Map();
  const nameOf = async (row) => {
    if (live || !row.assigned_to) return null;
    if (!teams.has(row.hostel_id)) teams.set(row.hostel_id, await assigneesFor(row.hostel_id));
    return pickAssignee(teams.get(row.hostel_id), row.assigned_to);
  };
  let rows = [];
  for (const row of issues) rows.push(ticketOf('issue', row, await nameOf(row)));
  for (const row of jobs) rows.push(ticketOf('job', row, await nameOf(row)));

  if (['issue', 'job'].includes(req.query.kind)) rows = rows.filter((row) => row.kind === req.query.kind);
  const q = String(req.query.search || '').trim().toLowerCase();
  if (q) {
    rows = rows.filter((row) => [row.title, row.description, row.tenant?.full_name, row.room?.room_number, row.assignee_name]
      .some((value) => String(value || '').toLowerCase().includes(q)));
  }
  const summary = Object.fromEntries(STAGES.map((stage) => [stage, rows.filter((row) => row.stage === stage).length]));
  summary.open = rows.filter((row) => !FINISHED.includes(row.stage)).length;
  summary.overdue = rows.filter((row) => row.overdue).length;

  const stage = String(req.query.stage || '');
  if (stage === 'open') rows = rows.filter((row) => !FINISHED.includes(row.stage));
  else if (stage === 'overdue') rows = rows.filter((row) => row.overdue);
  else if (STAGES.includes(stage)) rows = rows.filter((row) => row.stage === stage);

  const late = (row) => (row.overdue ? 0 : 1);
  rows.sort((a, b) => FINISHED.includes(a.stage) - FINISHED.includes(b.stage) || late(a) - late(b)
    || new Date(b.created_at) - new Date(a.created_at));
  return { rows, summary };
};

const requireAssignee = async (hostelId, value) => {
  const person = pickAssignee(await assigneesFor(hostelId), value);
  if (!person) fail(422, 'Choose someone who works at this PG');
  return person;
};

module.exports = {
  PAGE, ISSUE_MOVES, JOB_MOVES, includesFor, issueRow, jobRow, listRows, listTickets, visibleWhere, requireAssignee,
};
