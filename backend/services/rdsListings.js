/**
 * Live PGs from RDS, shaped like the local search cards.
 * Local rows win when the same hostel code exists in both databases.
 */
const logger = require('../config/logger');
const { connectRds } = require('./rdsConnection');
const { planIsLive } = require('./ownerPlan');
const { localCoverUrl } = require('./mediaStorage');
const { createTtlCache } = require('../utils/ttlCache');

/** RDS ids and numeric codes overlap local ones, so RDS links carry this prefix. */
const RDS_PREFIX = 'rds-';

const asList = (value) => {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch {
      return value.split(',').map((part) => part.trim()).filter(Boolean);
    }
  }
  return [];
};

const cardFrom = (hostel, projection) => {
  const code = String(hostel.code || '').trim() || null;
  const proj = projection && projection.toJSON ? projection.toJSON() : projection;
  return {
    id: `${RDS_PREFIX}${hostel.id}`,
    code: `${RDS_PREFIX}${hostel.id}`,
    rds_code: code,
    name: hostel.name,
    city: hostel.city,
    area: hostel.area || null,
    state: hostel.state || null,
    cover_url: localCoverUrl(proj?.cover_url),
    cover_thumb_url: localCoverUrl(proj?.cover_thumb_url) || localCoverUrl(proj?.cover_url),
    monthly_rent: proj?.min_rent != null ? Number(proj.min_rent) : null,
    daily_rent: proj?.daily_rent != null ? Number(proj.daily_rent) : null,
    security_deposit: hostel.security_deposit != null ? Number(hostel.security_deposit) : null,
    beds_available: Number(proj?.beds_available) || 0,
    rating_avg: proj?.rating_avg != null ? Number(proj.rating_avg) : null,
    rating_count: Number(proj?.rating_count) || 0,
    amenities: asList(proj?.amenities || hostel.amenities),
    occupancy_types: asList(proj?.occupancy_types),
    gender_policy: hostel.gender_policy || 'unisex',
    stay_modes: ['monthly'],
    has_360: Boolean(proj?.has_360),
    has_food: Boolean(proj?.has_food),
    has_ac: Boolean(proj?.has_ac),
    has_attached_bath: Boolean(proj?.has_attached_bath),
    vita_verified: Boolean(hostel.verified_at),
    latitude: hostel.latitude != null ? Number(hostel.latitude) : null,
    longitude: hostel.longitude != null ? Number(hostel.longitude) : null,
    roomTypes: [],
    source: 'rds',
    ...require('./bookingModel').publicMeta(proj || hostel),
  };
};

const matchesQuery = (card, query) => {
  const city = String(query.city || '').trim().toLowerCase();
  const area = String(query.area || '').trim().toLowerCase();
  const q = String(query.q || '').trim().toLowerCase();
  if (city && !String(card.city || '').toLowerCase().includes(city)) return false;
  if (area && !String(card.area || '').toLowerCase().includes(area)) return false;
  if (q) {
    const hay = `${card.name} ${card.city} ${card.area || ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
};

/** Every live card, before the search filter. Owners see an edit here within a minute. */
const cardCache = createTtlCache({ ttlMs: 60 * 1000 });

const listRdsPublicCards = async (query = {}) => {
  const cards = await cardCache.get('live', readPublicCards);
  if (!cards.length) cardCache.clear();
  return cards.filter((card) => matchesQuery(card, query)).map((card) => ({ ...card }));
};

const readPublicCards = async () => {
  let remote;
  try {
    remote = await connectRds();
  } catch (err) {
    logger.warn(`RDS listing read skipped: ${err.message}`);
    return [];
  }
  if (!remote) return [];

  const hostels = await remote.Hostel.findAll({
    where: { status: 'active' },
    attributes: remote.hostelColumns,
    limit: 200,
  });
  const live = hostels.filter((hostel) => planIsLive(hostel));
  if (!live.length) return [];

  const projections = await remote.ListingProjection.findAll({
    where: { hostel_id: live.map((hostel) => hostel.id) },
    attributes: remote.projectionColumns,
  }).catch(() => []);
  const byHostel = new Map(projections.map((row) => [Number(row.hostel_id), row]));

  const beds = await require('./rdsAvailability').forHostels(remote, live);
  return live
    .map((hostel) => {
      const card = cardFrom(hostel, byHostel.get(Number(hostel.id)));
      const summary = beds.get(Number(hostel.id));
      if (!summary) return card;
      return {
        ...card,
        beds_available: summary.beds_available,
        occupancy_types: summary.roomTypes.map((row) => row.room_type),
        monthly_rent: card.monthly_rent != null ? card.monthly_rent : summary.monthly_rent_from,
      };
    })
    .filter((card) => !require('./demoCatalog').isDemoListing(card.rds_code || card.code, card.name));
};

const findRdsHostel = async (idOrSlug) => {
  const remote = await connectRds();
  if (!remote) return null;
  const raw = String(idOrSlug || '').trim();
  if (!raw.startsWith(RDS_PREFIX)) return null;
  const id = raw.slice(RDS_PREFIX.length);
  if (!/^\d+$/.test(id)) return null;
  const hostel = await remote.Hostel.findByPk(id, { attributes: remote.hostelColumns });
  if (!hostel || String(hostel.status) !== 'active' || !planIsLive(hostel)) return null;
  if (require('./demoCatalog').isDemoListing(hostel.code, hostel.name)) return null;
  hostel.setDataValue('data_source', 'rds');
  hostel.setDataValue('code', `${RDS_PREFIX}${hostel.id}`);
  return hostel;
};

const listRdsAdminHostels = async (query = {}) => {
  const remote = await connectRds();
  if (!remote) return null;
  const { Op, QueryTypes } = require('sequelize');
  const where = {};
  if (query.status) where.status = String(query.status);
  const search = String(query.search || '').trim();
  if (search) {
    const like = `%${search}%`;
    const fields = ['name', 'city', 'code', 'address'].filter((field) => remote.hostelColumns.includes(field));
    if (fields.length) {
      where[Op.or] = fields.map((field) => ({ [field]: { [Op.like]: like } }));
    }
  }
  const rows = await remote.Hostel.findAll({
    where,
    attributes: remote.hostelColumns,
    order: [['name', 'ASC']],
    limit: 200,
  });
  const ownerIds = [...new Set(rows.map((row) => row.owner_id).filter(Boolean))];
  const owners = new Map();
  if (ownerIds.length) {
    const found = await remote.sequelize.query(
      'SELECT id, first_name, last_name, email, phone FROM users WHERE id IN (:ids)',
      { replacements: { ids: ownerIds }, type: QueryTypes.SELECT },
    ).catch(() => []);
    found.forEach((user) => owners.set(Number(user.id), user));
  }
  return rows.map((hostel) => {
    const owner = owners.get(Number(hostel.owner_id)) || null;
    const live = String(hostel.status) === 'active' && planIsLive(hostel);
    return {
      id: `${RDS_PREFIX}${hostel.id}`,
      source: 'rds',
      read_only: true,
      name: hostel.name,
      code: String(hostel.code || '').trim() || null,
      city: hostel.city,
      capacity: hostel.capacity == null ? null : Number(hostel.capacity),
      status: hostel.status,
      plan: hostel.plan || 'regular',
      plan_status: hostel.plan_status || 'comp',
      plan_expires_at: hostel.plan_expires_at || null,
      listing_published: live,
      owner: owner
        ? {
          id: owner.id,
          first_name: owner.first_name,
          last_name: owner.last_name,
          email: owner.email,
          phone: owner.phone,
        }
        : null,
      database_name: null,
    };
  });
};

module.exports = { RDS_PREFIX, listRdsPublicCards, findRdsHostel, listRdsAdminHostels };
