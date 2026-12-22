/**
 * BIC-047 — owner safety claims + Super Admin QA.
 */
const { Hostel } = require('../models');
const { success, error } = require('../utils/response');
const safetyClaims = require('../services/safetyClaims');

const send = async (res, next, work) => {
  try {
    const result = await work();
    return success(res, result, result.message || 'Success');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const loadOwned = async (req) => {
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

const get = (req, res, next) => send(res, next, async () => {
  const hostel = await loadOwned(req);
  return safetyClaims.serialize(hostel);
});

const update = (req, res, next) => send(res, next, async () => {
  const hostel = await loadOwned(req);
  const data = await safetyClaims.updateClaims({ hostel, body: req.body });
  return {
    ...data,
    message: 'Safety claims saved — pending Vita QA before public badges',
  };
});

const verify = (req, res, next) => send(res, next, async () => {
  const hostel = await Hostel.findByPk(req.params.id);
  if (!hostel) {
    const err = new Error('Hostel not found');
    err.statusCode = 404;
    throw err;
  }
  return safetyClaims.verify({ hostel, user: req.user });
});

const reject = (req, res, next) => send(res, next, async () => {
  const hostel = await Hostel.findByPk(req.params.id);
  if (!hostel) {
    const err = new Error('Hostel not found');
    err.statusCode = 404;
    throw err;
  }
  return safetyClaims.reject({
    hostel,
    user: req.user,
    reason: req.body?.reason || req.body?.reject_reason,
  });
});

module.exports = { get, update, verify, reject };
