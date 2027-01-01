const { success, error } = require('../utils/response');
const rentAutopay = require('../services/rentAutopay');
const { locateTenant } = require('../helpers/deskRecord');
const { refuseIfSeparate } = require('../helpers/onlineRent');

const status = async (req, res, next) => {
  try {
    const tenant = (await locateTenant(req.user.id))?.tenant;
    if (!tenant) return error(res, 'Tenant profile not found', 404);
    return success(res, rentAutopay.serialize(tenant));
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const enable = async (req, res, next) => {
  try {
    await refuseIfSeparate(req.user);
    const data = await rentAutopay.createMandate({
      user: req.user,
      maxAmount: req.body?.max_amount,
    });
    return success(res, data, data.message || 'Autopay enabled');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const revoke = async (req, res, next) => {
  try {
    await refuseIfSeparate(req.user);
    const data = await rentAutopay.revokeMandate({ user: req.user });
    return success(res, data, data.message || 'Autopay revoked');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { status, enable, revoke };
