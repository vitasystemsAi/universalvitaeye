const { success, error } = require('../utils/response');
const listingReviews = require('../services/listingReviews');

const create = async (req, res, next) => {
  try {
    const data = await listingReviews.createReview({
      user: req.user,
      bookingId: req.body.booking_id || req.params.bookingId,
      rating: req.body.rating,
      body: req.body.body,
    });
    return success(res, data, 'Review published', 201);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const listForListing = async (req, res, next) => {
  try {
    const { Op } = require('sequelize');
    const { Hostel } = require('../models');
    const raw = String(req.params.idOrSlug || '').trim();
    const hostel = /^\d+$/.test(raw)
      ? await Hostel.findByPk(raw)
      : await Hostel.findOne({ where: { code: { [Op.eq]: raw } } });
    if (!hostel) return error(res, 'Listing not found', 404);
    const data = await listingReviews.listPublic(hostel.id, { limit: req.query.limit });
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return success(res, data);
  } catch (err) {
    next(err);
  }
};

const reply = async (req, res, next) => {
  try {
    const data = await listingReviews.ownerReply({
      user: req.user,
      reviewId: req.params.id,
      reply: req.body.reply || req.body.body,
    });
    return success(res, data);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const hide = async (req, res, next) => {
  try {
    const data = await listingReviews.hideReview({
      user: req.user,
      reviewId: req.params.id,
      reason: req.body.reason,
    });
    return success(res, data);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

module.exports = { create, listForListing, reply, hide };
