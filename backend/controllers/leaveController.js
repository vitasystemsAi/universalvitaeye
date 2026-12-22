const { LeaveRequest, Tenant, User } = require('../models');
const createCrudController = require('../utils/crudController');
const { success, paginated, error } = require('../utils/response');
const { getPagination, getSort } = require('../utils/pagination');
const { applyTenantScope } = require('../helpers/tenantScope');
const { enforceHostel, guardHostelRecord } = require('../helpers/hostelAccess');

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
    let tenant = await Tenant.findByPk(req.body.tenant_id);
    if (req.user.role === 'tenant') {
      const { getTenantProfile } = require('../helpers/tenantScope');
      tenant = await getTenantProfile(req.user.id);
    }
    const hostelId = tenant?.hostel_id || req.body.hostel_id;
    if (!hostelId) return error(res, 'Tenant not found', 404);
    const ctx = await require('../helpers/deskDb').modelsForHostel(hostelId);
    const branchTenant = await ctx.models.Tenant.findByPk(req.body.tenant_id || tenant?.id);
    if (!branchTenant && !tenant) return error(res, 'Tenant not found', 404);
    const personId = branchTenant?.id || tenant?.id;
    const row = await ctx.models.LeaveRequest.create({
      tenant_id: personId,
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
    const guard = await guardHostelRecord(req, leave?.tenant, 'Leave request');
    if (!guard.ok) return error(res, guard.message, guard.status);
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
    await leave.update(req.body);
    return success(res, leave, 'Updated successfully');
  } catch (err) {
    next(err);
  }
};
