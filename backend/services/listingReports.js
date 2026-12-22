/**
 * BIC-044 — report misleading / closed / unsafe / duplicate listings.
 * Reporter identity is never shown to the owner.
 */
const { Op } = require('sequelize');

const REASONS = new Set(['misleading_photos', 'closed_pg', 'unsafe', 'duplicate', 'other']);
const AUTO_UNPUBLISH_THRESHOLD = 5;

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const serializeAdmin = (row) => {
  const json = typeof row.toJSON === 'function' ? row.toJSON() : row;
  return {
    id: json.id,
    hostel_id: json.hostel_id,
    reason: json.reason,
    details: json.details || null,
    status: json.status,
    reporter_user_id: json.reporter_user_id || null,
    resolved_by: json.resolved_by || null,
    resolved_at: json.resolved_at || null,
    resolution_note: json.resolution_note || null,
    created_at: json.created_at || json.createdAt || null,
    hostel: json.hostel
      ? { id: json.hostel.id, code: json.hostel.code, name: json.hostel.name, city: json.hostel.city }
      : undefined,
  };
};

const createReport = async ({ user, hostelIdOrCode, reason, details }) => {
  const why = String(reason || '').trim();
  if (!REASONS.has(why)) httpError(422, 'Choose a valid report reason');
  const text = String(details || '').trim().slice(0, 2000);
  if (why === 'other' && text.length < 10) {
    httpError(422, 'Add a few details for “other” reports');
  }

  const { Hostel, ListingReport, Notification, User } = require('../models');
  const raw = String(hostelIdOrCode || '').trim();
  const hostel = /^\d+$/.test(raw)
    ? await Hostel.findByPk(raw)
    : await Hostel.findOne({ where: { code: raw } });
  if (!hostel || !hostel.listing_published) httpError(404, 'Listing not found');

  const row = await ListingReport.create({
    hostel_id: hostel.id,
    reporter_user_id: user?.id || null,
    reason: why,
    details: text || null,
    status: 'open',
  });

  const admins = await User.findAll({
    where: { role: 'super_admin', is_active: true },
    attributes: ['id'],
    limit: 20,
  });
  await Promise.all(admins.map((admin) => Notification.create({
    user_id: admin.id,
    title: `Listing report · ${hostel.code || hostel.id}`,
    message: `${why.replace(/_/g, ' ')} reported for ${hostel.name}. Review within 48h.`,
    type: 'warning',
    data: {
      kind: 'listing_report',
      report_id: row.id,
      hostel_id: hostel.id,
      sla_hours: 48,
    },
  }).catch(() => null)));

  const openCount = await ListingReport.count({
    where: { hostel_id: hostel.id, status: { [Op.in]: ['open', 'reviewing'] } },
  });
  let auto_unpublished = false;
  if (openCount >= AUTO_UNPUBLISH_THRESHOLD && hostel.listing_published) {
    await hostel.update({
      listing_published: false,
      listing_published_at: null,
    });
    try {
      await require('./listingProjection').refreshListingProjection(hostel.id);
    } catch { /* optional */ }
    auto_unpublished = true;
  }

  return {
    id: row.id,
    status: row.status,
    message: 'Thanks — Vita Stay will review this listing. Your identity stays private from the PG.',
    auto_unpublished,
  };
};

const listQueue = async ({ status = 'open' } = {}) => {
  const { ListingReport, Hostel } = require('../models');
  const where = {};
  if (status && status !== 'all') where.status = status;
  const rows = await ListingReport.findAll({
    where,
    include: [{ model: Hostel, as: 'hostel', attributes: ['id', 'code', 'name', 'city', 'listing_published'] }],
    order: [['created_at', 'ASC']],
    limit: 100,
  });
  return rows.map(serializeAdmin);
};

const resolveReport = async ({ user, reportId, status, note }) => {
  if (!['resolved', 'dismissed', 'reviewing'].includes(status)) {
    httpError(422, 'Status must be reviewing, resolved, or dismissed');
  }
  const { ListingReport } = require('../models');
  const row = await ListingReport.findByPk(reportId);
  if (!row) httpError(404, 'Report not found');
  await row.update({
    status,
    resolved_by: status === 'reviewing' ? null : user.id,
    resolved_at: status === 'reviewing' ? null : new Date(),
    resolution_note: String(note || '').trim().slice(0, 500) || null,
  });
  return serializeAdmin(row);
};

module.exports = {
  REASONS,
  AUTO_UNPUBLISH_THRESHOLD,
  createReport,
  listQueue,
  resolveReport,
  serializeAdmin,
};
