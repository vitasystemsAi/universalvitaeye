const { success, error } = require('../utils/response');

const guard = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const loadHostel = async (req) => {
  const { Hostel } = require('../models');
  const hostel = await Hostel.findByPk(req.params.id);
  if (!hostel) {
    const err = new Error('Hostel not found');
    err.statusCode = 404;
    throw err;
  }
  if (req.user.role === 'owner' && Number(hostel.owner_id) !== Number(req.user.id)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  return hostel;
};

exports.preview = guard(async (req, res) => {
  const payout = require('../services/ownerPayout');
  const hostel = await loadHostel(req);
  return success(res, await payout.quote(hostel, req.query));
});

exports.exportCsv = guard(async (req, res) => {
  const payout = require('../services/ownerPayout');
  const hostel = await loadHostel(req);
  const { csv } = await payout.exportBatch(hostel, req.body || {});
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.send(csv);
});

exports.list = guard(async (req, res) => {
  const { OwnerPayout } = require('../models');
  const hostel = await loadHostel(req);
  const rows = await OwnerPayout.findAll({
    where: { hostel_id: hostel.id },
    order: [['id', 'DESC']],
    limit: 26,
  });
  return success(res, rows);
});
