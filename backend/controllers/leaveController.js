const { LeaveRequest, Tenant, User } = require('../models');
const createCrudController = require('../utils/crudController');
const { success, paginated, error } = require('../utils/response');
const { getPagination, getSort } = require('../utils/pagination');
const { applyTenantScope } = require('../helpers/tenantScope');
const { guardHostelRecord } = require('../helpers/hostelAccess');

const base = createCrudController(LeaveRequest, {
  includes: [{ model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }] }],
  filterBuilder: (req) => {
    const where = {};
    if (req.query.tenantId) where.tenant_id = req.query.tenantId;
    if (req.query.status) where.status = req.query.status;
    return where;
  },
});

exports.getAll = async (req, res, next) => {
  try {
    const { listAcross, pageRows } = require('../helpers/deskDb');
    const listed = await listAcross(req, 'LeaveRequest', (ctx) => {
      const where = {};
      if (req.query.status) where.status = req.query.status;
      if (req.query.tenantId) where.tenant_id = req.query.tenantId;
      return {
        where,
        include: [{ model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name', 'hostel_id'], required: false }],
        order: getSort(req.query, ['created_at']),
      };
    });
    const page = pageRows(listed, req.query);
    return paginated(res, page.rows, page);
  } catch (err) {
    next(err);
  }
};
const ownedLeave = async (req, res) => {
  const { findOne } = require('../helpers/deskDb');
  const found = await findOne(req, 'LeaveRequest', req.params.id, req.query.hostelId);
  const leave = found?.row;
  if (!leave) {
    error(res, 'Leave request not found', 404);
    return null;
  }
  if (req.user.role === 'tenant') {
    const { assertTenantOwnsRecord } = require('../helpers/tenantScope');
    const ownership = await assertTenantOwnsRecord(req, res, leave.tenant_id);
    if (ownership.forbidden) return null;
  }
  return leave;
};

exports.getById = async (req, res, next) => {
  try {
    const leave = await ownedLeave(req, res);
    if (!leave) return undefined;
    return success(res, leave);
  } catch (err) {
    next(err);
  }
};
exports.create = async (req, res, next) => {
  try {
    const { created } = require('../utils/response');
    let ctx;
    let tenant;
    if (req.user.role === 'tenant') {
      // A tenant asks for themselves only, whatever id the request carries.
      const own = await require('../helpers/deskRecord').locateTenant(req.user.id);
      if (!own) return error(res, 'Tenant not found', 404);
      ({ ctx, tenant } = own);
    } else {
      const { inPg } = require('../helpers/hostelContext');
      const hostelId = req.body.hostel_id || (await Tenant.findByPk(Number(req.body.tenant_id) || 0))?.hostel_id;
      if (!hostelId) return error(res, 'Tenant not found', 404);
      const access = await guardHostelRecord(req, { hostel_id: hostelId }, 'Tenant');
      if (!access.ok) return error(res, access.message, access.status);
      ctx = await require('../helpers/deskDb').modelsForHostel(hostelId);
      tenant = await ctx.models.Tenant.findByPk(Number(req.body.tenant_id) || 0);
      if (!inPg(ctx, tenant)) return error(res, 'Tenant not found', 404);
    }
    const { start_date: from, end_date: to } = req.body;
    if (!from || !to) return error(res, 'Choose the first and last day of leave', 422);
    if (new Date(to) < new Date(from)) return error(res, 'The last day cannot be before the first day', 422);
    const row = await ctx.models.LeaveRequest.create({
      tenant_id: tenant.id,
      start_date: req.body.start_date,
      end_date: req.body.end_date,
      reason: req.body.reason,
      status: 'pending',
    });
    return created(res, row);
  } catch (err) {
    next(err);
  }
};
exports.remove = async (req, res, next) => {
  try {
    const leave = await ownedLeave(req, res);
    if (!leave) return undefined;
    await leave.destroy();
    return success(res, null, 'Deleted successfully');
  } catch (err) {
    next(err);
  }
};

exports.approve = async (req, res, next) => {
  try {
    const { findOne } = require('../helpers/deskDb');
    const found = await findOne(req, 'LeaveRequest', req.params.id, req.query.hostelId);
    const leave = found?.row;
    if (!leave) return error(res, 'Leave request not found', 404);
    await leave.update({
      status: req.body.status || 'approved',
      approved_by: req.user.id,
      approved_at: new Date(),
      rejection_reason: req.body.rejection_reason,
    });
    return success(res, leave, 'Leave request updated');
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const leave = await ownedLeave(req, res);
    if (!leave) return undefined;
    // The person never changes: a leave request cannot be moved to another tenant.
    await leave.update(req.body, { fields: ['start_date', 'end_date', 'reason', 'status', 'rejection_reason'] });
    return success(res, leave, 'Updated successfully');
  } catch (err) {
    next(err);
  }
};
