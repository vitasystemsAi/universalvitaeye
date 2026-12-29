const { Tenant } = require('../models');
const { success, error } = require('../utils/response');
const ledger = require('../services/depositLedger');

/** Staff reach only their own PGs, and a tenant only their own record. */
const assertAllowed = async (req, tenant) => {
  const { foreignHostel } = require('../helpers/hostelAccess');
  const blocked = req.user.role === 'tenant'
    ? Number(tenant.user_id) !== Number(req.user.id)
    : await foreignHostel(req, tenant.hostel_id);
  if (!blocked) return;
  const err = new Error('Tenant not found');
  err.statusCode = 404;
  throw err;
};

const load = async (req) => {
  const { modelsForHostel } = require('../helpers/deskDb');
  const masterTenant = await Tenant.findByPk(req.params.id);
  const hostelId = Number(req.query.hostelId) || masterTenant?.hostel_id;
  if (hostelId) {
    const ctx = await modelsForHostel(hostelId);
    const branchTenant = await ctx.models.Tenant.findByPk(req.params.id);
    if (branchTenant) await assertAllowed(req, branchTenant);
    if (branchTenant) return { tenant: branchTenant, ledger: ctx.models.DepositLedger };
  }
  if (!masterTenant) {
    const err = new Error('Tenant not found');
    err.statusCode = 404;
    throw err;
  }
  await assertAllowed(req, masterTenant);
  return { tenant: masterTenant, ledger: require('../models').DepositLedger };
};

const get = async (req, res, next) => {
  try {
    const loaded = await load(req);
    return success(res, await ledger.list(loaded.tenant, loaded.ledger));
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const post = async (req, res, next) => {
  try {
    const loaded = await load(req);
    const data = await ledger.post({ tenant: loaded.tenant, user: req.user, body: req.body, Ledger: loaded.ledger });
    return success(res, data, 'Deposit updated');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { get, post };
