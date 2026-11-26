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
    const { page, limit, offset } = getPagination(req.query);
    const where = {};
    if (req.query.status) where.status = req.query.status;
    const tenantInclude = {
      model: Tenant,
      as: 'tenant',
      required: true,
      include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }],
    };
    if (req.user.role === 'tenant') {
      const scoped = await applyTenantScope(req, res, where);
      if (scoped.forbidden) return scoped.response;
      Object.assign(where, scoped.where);
    } else {
      const scoped = await enforceHostel(req, res);
      if (!scoped) return undefined;
      tenantInclude.where = { hostel_id: scoped.where.hostel_id };
    }
    const { count, rows } = await LeaveRequest.findAndCountAll({
      where,
      include: [tenantInclude],
      order: getSort(req.query, ['created_at']),
      limit,
      offset,
    });
    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};
const ownedLeave = async (req, res) => {
  const leave = await LeaveRequest.findByPk(req.params.id, { include: ['tenant'] });
  if (req.user.role === 'tenant') {
    if (!leave) {
      error(res, 'Leave request not found', 404);
      return null;
    }
    const { assertTenantOwnsRecord } = require('../helpers/tenantScope');
    const ownership = await assertTenantOwnsRecord(req, res, leave.tenant_id);
    if (ownership.forbidden) return null;
    return leave;
  }
  const guard = await guardHostelRecord(req, leave?.tenant, 'Leave request');
  if (!guard.ok) {
    error(res, guard.message, guard.status);
    return null;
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
  if (req.user.role !== 'tenant') {
    const tenant = await Tenant.findByPk(req.body.tenant_id);
    const guard = await guardHostelRecord(req, tenant, 'Tenant');
    if (!guard.ok) return error(res, guard.message, guard.status);
  }
  return base.create(req, res, next);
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
    const leave = await LeaveRequest.findByPk(req.params.id, { include: ['tenant'] });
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
