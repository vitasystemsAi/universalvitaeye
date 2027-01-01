/** Guests: asked for by a tenant or added at the desk, then approved, arrived, and left. */
const { Op } = require('sequelize');
const { success, created, paginated } = require('../utils/response');
const { getSort, buildSearchWhere } = require('../utils/pagination');
const { pageRows } = require('../helpers/deskDb');
const {
  fail, guard, contextsForRequest, requireTenant, requireHostel, findRecord, deskRole, requireManager,
} = require('../helpers/deskRecord');
const { notifyManagers, notifyTenant } = require('../services/deskNotify');
const { createAuditLog } = require('../helpers/audit');
const visitorGate = require('../services/visitorGate');

const PAGE = 'guests';
const ID_TYPES = ['aadhar', 'pan', 'passport', 'driving_license', 'voter_id', 'other'];
const text = (value, max = 255) => String(value || '').trim().slice(0, max);

const dayWhere = (query) => {
  const day = String(query.day || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return {};
  const start = new Date(`${day}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    [Op.and]: [{
      [Op.or]: [
        { in_time: { [Op.gte]: start, [Op.lt]: end } },
        { in_time: null, created_at: { [Op.gte]: start, [Op.lt]: end } },
      ],
    }],
  };
};

const includes = (ctx) => [
  { model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name', 'user_id'], required: false, paranoid: false },
  { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
];

const shape = (row, ctx) => ({ ...visitorGate.serializeVisitor(row), hostel: { id: ctx.hostel.id, name: ctx.hostel.name } });

const open = async (req) => {
  const found = await findRecord(req, 'Visitor', req.params.id, { label: 'Guest', build: (ctx) => ({ include: includes(ctx) }) });
  if (req.user.role === 'tenant') {
    const { tenant } = await requireTenant(req.user.id);
    if (Number(found.row.tenant_id) !== Number(tenant.id)) fail(403, 'Forbidden');
  }
  return found;
};

const readGuest = (body) => {
  const guest = {
    name: text(body.name || body.visitor_name),
    phone: text(body.phone || body.visitor_phone, 20),
    email: text(body.email) || null,
    purpose: text(body.purpose, 1000),
    id_proof_type: body.id_proof_type || body.visitor_id_type || 'other',
    id_proof_number: text(body.id_proof_number || body.visitor_id_number, 50),
  };
  if (!guest.name) fail(422, 'Enter the guest name');
  const phoneProblem = require('../utils/phone').phoneError(guest.phone, 'Phone');
  if (phoneProblem) fail(400, phoneProblem);
  if (!guest.purpose) fail(422, 'Enter the reason for the visit');
  if (!ID_TYPES.includes(guest.id_proof_type)) fail(422, 'Choose the type of ID');
  if (!guest.id_proof_number) fail(422, 'Enter the guest ID number');
  return guest;
};

const { mapLimit } = require('../utils/mapLimit');

exports.getAll = guard(async (req, res) => {
  if (!['tenant', 'staff'].includes(req.user.role)) {
    const { liveHostelsFor, listPlain } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listPlain(scope, req.query, 'visitors', ['name', 'phone', 'purpose']);
      return paginated(res, listed.rows, listed);
    }
  }
  const own = req.user.role === 'tenant' ? (await requireTenant(req.user.id)).tenant.id : null;
  const perPg = await mapLimit(await contextsForRequest(req), async (ctx) => {
    const where = { ...dayWhere(req.query), hostel_id: ctx.hostel.id };
    if (req.query.status) where.status = req.query.status;
    if (req.query.tenantId) where.tenant_id = req.query.tenantId;
    if (own) where.tenant_id = own;
    if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['name', 'phone', 'purpose']));
    const found = await ctx.models.Visitor.findAll({ where, include: includes(ctx), order: getSort(req.query, ['created_at']) });
    return found.map((row) => shape(row, ctx));
  });
  const rows = perPg.flat();
  rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const page = pageRows(rows, req.query);
  return paginated(res, page.rows, page);
});

/** Names and rooms only, so the person at the gate can pick who the guest came to see. */
exports.listResidents = guard(async (req, res) => {
  const perPg = await mapLimit(await contextsForRequest(req), async (ctx) => {
    const tenants = await ctx.models.Tenant.findAll({
      where: { hostel_id: ctx.hostel.id, status: 'active' },
      attributes: ['id', 'full_name'],
      include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number'], required: false }],
      order: [['full_name', 'ASC']],
    });
    return tenants.map((row) => ({
      id: row.id, full_name: row.full_name, room_number: row.room?.room_number || null, hostel_id: ctx.hostel.id, hostel_name: ctx.hostel.name,
    }));
  });
  return success(res, perPg.flat());
});

exports.getById = guard(async (req, res) => {
  const { ctx, row } = await open(req);
  return success(res, shape(row, ctx));
});

exports.create = guard(async (req, res) => {
  const body = req.body || {};
  const photo = req.file ? `/uploads/visitors/${req.file.filename}` : null;
  let ctx;
  let tenant;
  if (req.user.role === 'tenant') {
    ({ ctx, tenant } = await requireTenant(req.user.id));
  } else {
    ctx = await requireHostel(req, body.hostel_id);
    if (!Number(body.tenant_id)) fail(422, 'Choose the resident this visitor is coming to see');
    tenant = await ctx.models.Tenant.findOne({ where: { id: Number(body.tenant_id), hostel_id: ctx.hostel.id } });
    if (!tenant) fail(404, 'Tenant not found');
  }
  if (tenant.status !== 'active') fail(422, 'Tenant is not active');

  const role = await deskRole(req.user, PAGE);
  const atGate = ['true', '1', 'yes'].includes(String(body.gate_entry || req.query.gate || '').toLowerCase());
  if (role === 'worker' || (role === 'manager' && atGate)) {
    if (!photo) fail(422, 'Visitor photo is required at the gate');
    const result = await visitorGate.createGateVisitor({ ctx, tenant, actor: req.user, guest: readGuest(body), photoPath: photo });
    return created(res, result, result.message);
  }

  const expected = body.in_time || body.expected_in_time;
  const inTime = expected ? new Date(expected) : null;
  if (inTime && Number.isNaN(inTime.getTime())) fail(422, 'Enter a valid visit time');
  const record = await ctx.models.Visitor.create({
    ...readGuest(body),
    hostel_id: ctx.hostel.id,
    tenant_id: tenant.id,
    room_id: tenant.room_id || null,
    in_time: inTime,
    photo,
    status: 'pending',
    created_by: req.user.id,
    gate_entry: false,
  });
  if (role === 'tenant') {
    await notifyManagers(ctx.hostel.id, PAGE, {
      title: 'New guest request', message: `${record.name} is coming to see ${tenant.full_name || 'a tenant'}. Approve or reject.`, type: 'visitor', data: { kind: 'guest_new', visitor_id: record.id },
    });
  }
  return created(res, shape(record, ctx));
});

exports.verifyOtp = guard(async (req, res) => {
  const { ctx } = await open(req);
  const visitor = await visitorGate.verifyGateOtp({ ctx, actor: req.user, visitorId: req.params.id, otp: req.body?.otp });
  return success(res, visitor, 'Visitor checked in');
});

exports.resendOtp = guard(async (req, res) => {
  const { ctx } = await open(req);
  const visitor = await visitorGate.resendGateOtp({ ctx, visitorId: req.params.id });
  return success(res, visitor, visitor.message);
});

exports.update = guard(async (req, res) => {
  await requireManager(req.user, PAGE);
  const { ctx, row } = await open(req);
  await row.update(readGuest({ ...row.get({ plain: true }), ...req.body }));
  return success(res, shape(row, ctx), 'Updated successfully');
});

const MOVES = {
  approved: { from: ['pending'], message: 'Visitor approved' },
  rejected: { from: ['pending', 'approved'], message: 'Visitor rejected' },
  checked_in: { from: ['pending', 'approved'], message: 'Visitor checked in' },
  checked_out: { from: ['checked_in'], message: 'Visitor checked out' },
};

const move = (status) => guard(async (req, res) => {
  const { ctx, row } = await open(req);
  const role = await deskRole(req.user, PAGE);
  const rule = MOVES[status];
  if (['approved', 'rejected'].includes(status) && role !== 'manager') fail(403, 'Only the owner or supervisor can do this');
  if (status === 'checked_out' && row.status === 'approved') fail(422, 'Mark this guest as arrived first');
  if (!rule.from.includes(row.status)) fail(422, `This guest is already ${row.status.replace(/_/g, ' ')}`);
  if (status === 'checked_in' && row.status === 'pending' && role !== 'manager') {
    fail(422, row.gate_entry ? 'Enter the code sent to the resident' : 'The owner or supervisor must approve this guest first');
  }
  const now = new Date();
  const approval = row.approved_at ? {} : { approved_by: req.user.id, approved_at: now };
  await row.update({
    status,
    ...(status === 'approved' ? approval : {}),
    ...(status === 'checked_in' ? { ...approval, in_time: now } : {}),
    ...(status === 'checked_out' ? { out_time: now } : {}),
    ...(['approved', 'rejected', 'checked_in'].includes(status) ? { otp_hash: null } : {}),
  });
  const words = { approved: 'is approved', rejected: 'was not approved', checked_in: 'has arrived', checked_out: 'has left' }[status];
  await notifyTenant(row.tenant, { title: 'Your guest', message: `${row.name} ${words}.`, type: 'visitor', data: { kind: `guest_${status}`, visitor_id: row.id } });
  return success(res, shape(row, ctx), rule.message);
});

exports.approve = move('approved');
exports.reject = move('rejected');
exports.checkIn = move('checked_in');
exports.checkOut = move('checked_out');

exports.remove = guard(async (req, res) => {
  await requireManager(req.user, PAGE);
  const { ctx, row } = await open(req);
  if (row.status === 'checked_in') fail(422, 'This guest is still inside. Check them out first.');
  await row.destroy();
  await createAuditLog({
    userId: req.user.id, action: 'GUEST_DELETE', entityType: 'visitor', entityId: row.id,
    oldValues: { name: row.name, status: row.status }, newValues: { hostel_id: ctx.hostel.id }, req,
  });
  return success(res, null, 'Deleted successfully');
});
