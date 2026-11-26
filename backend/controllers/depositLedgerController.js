const { Tenant } = require('../models');
const { success, error } = require('../utils/response');
const ledger = require('../services/depositLedger');

const load = async (id) => {
  const tenant = await Tenant.findByPk(id);
  if (!tenant) {
    const err = new Error('Tenant not found');
    err.statusCode = 404;
    throw err;
  }
  return tenant;
};

const get = async (req, res, next) => {
  try {
    return success(res, await ledger.list(await load(req.params.id)));
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const post = async (req, res, next) => {
  try {
    const data = await ledger.post({ tenant: await load(req.params.id), user: req.user, body: req.body });
    return success(res, data, 'Deposit updated');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { get, post };
