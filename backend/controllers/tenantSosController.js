const { success, error } = require('../utils/response');
const tenantSos = require('../services/tenantSos');

const getContacts = async (req, res, next) => {
  try {
    const data = await tenantSos.getContacts(req.user.id);
    return success(res, data);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const logTap = async (req, res, next) => {
  try {
    const data = await tenantSos.logTap({
      user: req.user,
      action: req.body?.action,
      latitude: req.body?.latitude,
      longitude: req.body?.longitude,
      locationShared: req.body?.location_shared,
      userAgent: req.get('user-agent'),
    });
    return success(res, data, 'SOS logged');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { getContacts, logTap };
