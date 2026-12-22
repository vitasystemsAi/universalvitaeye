const { success, error } = require('../utils/response');
const listingReports = require('../services/listingReports');

const create = async (req, res, next) => {
  try {
    const data = await listingReports.createReport({
      user: req.user,
      hostelIdOrCode: req.body.hostel_id || req.body.code || req.params.idOrSlug,
      reason: req.body.reason,
      details: req.body.details,
    });
    return success(res, data, data.message, 201);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const queue = async (req, res, next) => {
  try {
    const data = await listingReports.listQueue({ status: req.query.status || 'open' });
    return success(res, { items: data });
  } catch (err) {
    next(err);
  }
};

const resolve = async (req, res, next) => {
  try {
    const data = await listingReports.resolveReport({
      user: req.user,
      reportId: req.params.id,
      status: req.body.status,
      note: req.body.note,
    });
    return success(res, data);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { create, queue, resolve };
