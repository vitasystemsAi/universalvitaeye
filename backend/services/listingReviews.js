/**
 * BIC-043 — reviews only after a confirmed stay/booking. Owner reply; SA hide.
 */
const { Op } = require('sequelize');

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const serialize = (row, { includeAuthor = true } = {}) => {
  const json = typeof row.toJSON === 'function' ? row.toJSON() : row;
  const author = json.author || null;
  return {
    id: json.id,
    hostel_id: json.hostel_id,
    booking_id: json.booking_id,
    rating: Number(json.rating),
    body: json.body || null,
    owner_reply: json.owner_reply || null,
    owner_replied_at: json.owner_replied_at || null,
    created_at: json.created_at || json.createdAt || null,
    author: includeAuthor && author
      ? {
        first_name: author.first_name || 'Guest',
        last_initial: author.last_name ? `${String(author.last_name).charAt(0)}.` : '',
      }
      : undefined,
  };
};

const refreshHostelRatings = async (hostelId) => {
  const { ListingReview, ListingProjection } = require('../models');
  const rows = await ListingReview.findAll({
    where: { hostel_id: hostelId, is_hidden: false },
    attributes: ['rating'],
  });
  const count = rows.length;
  const avg = count
    ? Math.round((rows.reduce((sum, row) => sum + Number(row.rating), 0) / count) * 100) / 100
    : null;
  const projection = await ListingProjection.findOne({ where: { hostel_id: hostelId } });
  if (projection) {
    await projection.update({ rating_avg: avg, rating_count: count });
  }
  return { rating_avg: avg, rating_count: count };
};

const assertEligibleBooking = async (user, bookingId) => {
  const { Booking } = require('../models');
  const booking = await Booking.findByPk(bookingId);
  if (!booking) httpError(404, 'Booking not found');
  if (Number(booking.seeker_user_id) !== Number(user.id)) {
    httpError(403, 'You can only review your own stay');
  }
  if (booking.status !== 'confirmed') {
    httpError(422, 'Reviews are only allowed after a confirmed stay');
  }
  return booking;
};

const createReview = async ({ user, bookingId, rating, body }) => {
  const stars = Number(rating);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    httpError(422, 'Rating must be an integer from 1 to 5');
  }
  const text = String(body || '').trim().slice(0, 2000);
  const booking = await assertEligibleBooking(user, bookingId);
  const { ListingReview } = require('../models');
  const existing = await ListingReview.findOne({ where: { booking_id: booking.id } });
  if (existing) httpError(409, 'You already reviewed this stay');

  const row = await ListingReview.create({
    hostel_id: booking.hostel_id,
    booking_id: booking.id,
    author_user_id: user.id,
    rating: stars,
    body: text || null,
  });
  await refreshHostelRatings(booking.hostel_id);
  return serialize(row, { includeAuthor: false });
};

const listPublic = async (hostelId, { limit = 20 } = {}) => {
  const { ListingReview, User } = require('../models');
  const rows = await ListingReview.findAll({
    where: { hostel_id: hostelId, is_hidden: false },
    include: [{
      model: User,
      as: 'author',
      attributes: ['first_name', 'last_name'],
      required: false,
    }],
    order: [['created_at', 'DESC']],
    limit: Math.min(50, Math.max(1, Number(limit) || 20)),
  });
  const summary = await refreshHostelRatings(hostelId);
  return {
    ...summary,
    items: rows.map((row) => serialize(row)),
  };
};

const ownerReply = async ({ user, reviewId, reply }) => {
  const text = String(reply || '').trim();
  if (text.length < 2) httpError(422, 'Reply text is required');
  const { ListingReview, Hostel } = require('../models');
  const row = await ListingReview.findByPk(reviewId);
  if (!row || row.is_hidden) httpError(404, 'Review not found');
  const hostel = await Hostel.findByPk(row.hostel_id);
  if (!hostel) httpError(404, 'Listing not found');
  const isOwner = user.role === 'owner' && Number(hostel.owner_id) === Number(user.id);
  if (!isOwner && user.role !== 'super_admin') httpError(403, 'Forbidden');
  await row.update({
    owner_reply: text.slice(0, 2000),
    owner_replied_at: new Date(),
    owner_replied_by: user.id,
  });
  return serialize(row, { includeAuthor: false });
};

const hideReview = async ({ user, reviewId, reason }) => {
  if (user.role !== 'super_admin') httpError(403, 'Only Super Admin can hide reviews');
  const { ListingReview } = require('../models');
  const row = await ListingReview.findByPk(reviewId);
  if (!row) httpError(404, 'Review not found');
  await row.update({
    is_hidden: true,
    hidden_by: user.id,
    hidden_at: new Date(),
    hide_reason: String(reason || 'Moderated').slice(0, 500),
  });
  await refreshHostelRatings(row.hostel_id);
  return { id: row.id, is_hidden: true };
};

module.exports = {
  createReview,
  listPublic,
  ownerReply,
  hideReview,
  refreshHostelRatings,
  serialize,
};
