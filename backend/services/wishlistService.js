/**
 * BIC-022 — seeker wishlist. Only published marketplace listings.
 */
const { Op } = require('sequelize');
const { Wishlist, Hostel, ListingProjection } = require('../models');
const { toCard } = require('./publicSearch');

const catalogKey = (idOrCode) => {
  const raw = String(idOrCode || '').trim();
  if (!raw) return null;
  if (raw.toLowerCase().startsWith('rds-')) return raw;
  if (/^vsdem/i.test(raw)) return raw.toUpperCase();
  return null;
};

const cardForCatalogKey = async (key) => {
  if (key.toLowerCase().startsWith('rds-')) {
    const cards = await require('./rdsListings').listRdsPublicCards({});
    return cards.find((card) => String(card.id) === key) || null;
  }
  return null;
};

const findHostel = async (idOrCode) => {
  const raw = String(idOrCode || '').trim();
  if (!raw || catalogKey(raw)) return null;
  if (/^\d+$/.test(raw)) return Hostel.findByPk(raw);
  return Hostel.findOne({ where: { code: { [Op.eq]: raw } } });
};

const assertPublished = async (hostel) => {
  if (!hostel) {
    const err = new Error('Listing not found');
    err.statusCode = 404;
    throw err;
  }
  const projection = await ListingProjection.findOne({
    where: {
      hostel_id: hostel.id,
      is_public: true,
      marketplace_ok: true,
    },
  });
  if (!projection) {
    const err = new Error('Only published listings can be saved');
    err.statusCode = 422;
    throw err;
  }
  return projection;
};

const listForUser = async (userId) => {
  const rows = await Wishlist.findAll({
    where: { user_id: userId },
    order: [['created_at', 'DESC']],
  });
  if (!rows.length) return { items: [], hostel_ids: [], keys: [] };

  const hostelIds = rows.map((row) => row.hostel_id).filter(Boolean);
  const projections = hostelIds.length
    ? await ListingProjection.findAll({
      where: {
        hostel_id: { [Op.in]: hostelIds },
        is_public: true,
        marketplace_ok: true,
      },
    })
    : [];
  const byId = new Map(projections.map((row) => [row.hostel_id, row]));
  const wantsLive = rows.some((row) => !row.hostel_id && String(catalogKey(row.listing_key) || '').toLowerCase().startsWith('rds-'));
  const liveCards = wantsLive ? await require('./rdsListings').listRdsPublicCards({}) : [];
  const cardByKey = new Map(liveCards.map((card) => [String(card.id), card]));
  const items = [];
  const liveIds = [];
  const keys = [];
  for (const row of rows) {
    if (row.hostel_id) {
      const projection = byId.get(row.hostel_id);
      if (!projection || require('./demoCatalog').isDemoListing(projection.code, projection.name)) continue;
      items.push(toCard(projection));
      liveIds.push(row.hostel_id);
      keys.push(String(row.hostel_id));
      continue;
    }
    const key = catalogKey(row.listing_key);
    if (!key) continue;
    const card = cardByKey.get(key);
    if (!card) continue;
    items.push(card);
    keys.push(key);
  }
  return { items, hostel_ids: liveIds, keys };
};

const add = async (userId, idOrCode) => {
  const key = catalogKey(idOrCode);
  if (key) {
    const card = await cardForCatalogKey(key);
    if (!card) {
      const err = new Error('Listing not found');
      err.statusCode = 404;
      throw err;
    }
    const [row] = await Wishlist.findOrCreate({
      where: { user_id: userId, listing_key: key },
      defaults: { user_id: userId, listing_key: key, hostel_id: null },
    });
    return {
      hostel_id: null,
      listing_key: key,
      code: card.code,
      saved: true,
      created: row.created_at,
    };
  }

  const hostel = await findHostel(idOrCode);
  await assertPublished(hostel);
  const [row] = await Wishlist.findOrCreate({
    where: { user_id: userId, hostel_id: hostel.id },
    defaults: {
      user_id: userId,
      hostel_id: hostel.id,
      listing_key: String(hostel.id),
    },
  });
  if (!row.listing_key) await row.update({ listing_key: String(hostel.id) });
  return { hostel_id: hostel.id, listing_key: String(hostel.id), code: hostel.code, saved: true, created: row.created_at };
};

const remove = async (userId, idOrCode) => {
  const key = catalogKey(idOrCode);
  if (key) {
    const deleted = await Wishlist.destroy({
      where: { user_id: userId, listing_key: key },
    });
    return { hostel_id: null, listing_key: key, code: key, saved: false, removed: deleted > 0 };
  }

  const hostel = await findHostel(idOrCode);
  if (!hostel) {
    const err = new Error('Listing not found');
    err.statusCode = 404;
    throw err;
  }
  const deleted = await Wishlist.destroy({
    where: { user_id: userId, hostel_id: hostel.id },
  });
  return { hostel_id: hostel.id, listing_key: String(hostel.id), code: hostel.code, saved: false, removed: deleted > 0 };
};

const isSaved = async (userId, hostelId) => {
  if (!userId || !hostelId) return false;
  const count = await Wishlist.count({ where: { user_id: userId, hostel_id: hostelId } });
  return count > 0;
};

module.exports = {
  findHostel,
  assertPublished,
  listForUser,
  add,
  remove,
  isSaved,
};
