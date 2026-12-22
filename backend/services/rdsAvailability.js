/**
 * Seeker bed counts for live PGs. Rooms live in each hostel database, not on the master projection.
 * shortcut: read-only count, not a write back to listing_projections — RDS is not the app database.
 */
const logger = require('../config/logger');

const SAFE_DB = /^[A-Za-z0-9_]+$/;
const cache = new Map();
const TTL_MS = 60 * 1000;

const summarizeRows = (rows = []) => {
  const roomTypes = rows.filter((row) => row.room_type).map((row) => {
    const vacant = Number(row.beds_available) || 0;
    const total = Number(row.beds_total) || 0;
    const rent = row.monthly_rent_from == null ? null : Number(row.monthly_rent_from);
    const startingRent = Number.isFinite(rent) ? rent : null;
    return {
      room_type: row.room_type,
      startingRent,
      vacantBeds: vacant,
      full: vacant <= 0,
      monthly_rent_from: startingRent,
      beds_available: vacant,
      beds_reserved: Number(row.beds_reserved) || 0,
      beds_total: total,
      is_ac: Boolean(Number(row.is_ac)),
    };
  });
  const rents = roomTypes.map((row) => row.monthly_rent_from).filter((value) => value != null);
  return {
    beds_available: roomTypes.reduce((sum, row) => sum + row.beds_available, 0),
    beds_reserved: roomTypes.reduce((sum, row) => sum + row.beds_reserved, 0),
    beds_total: roomTypes.reduce((sum, row) => sum + row.beds_total, 0),
    monthly_rent_from: rents.length ? Math.min(...rents) : null,
    daily_rent: null,
    occupancy: roomTypes,
    roomTypes,
  };
};

const readBranch = async (sequelize, databaseName) => {
  const name = String(databaseName || '');
  if (!SAFE_DB.test(name)) return null;
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.summary;
  const [rows] = await sequelize.query(`
    SELECT r.room_type,
      SUM(b.status = 'vacant') AS beds_available,
      SUM(b.status = 'reserved') AS beds_reserved,
      COUNT(b.id) AS beds_total,
      MIN(CASE WHEN r.rent > 0 THEN r.rent END) AS monthly_rent_from,
      MAX(r.is_ac) AS is_ac
    FROM \`${name}\`.rooms r
    LEFT JOIN \`${name}\`.beds b ON b.room_id = r.id AND b.deleted_at IS NULL
    WHERE r.deleted_at IS NULL
    GROUP BY r.room_type
  `);
  const summary = rows.length ? summarizeRows(rows) : null;
  cache.set(name, { at: Date.now(), summary });
  return summary;
};

const forHostels = async (remote, hostels) => {
  const map = new Map();
  await Promise.all(hostels.map(async (hostel) => {
    try {
      const summary = await readBranch(remote.sequelize, hostel.database_name);
      if (summary) map.set(Number(hostel.id), summary);
    } catch (err) {
      logger.warn(`Bed count skipped for ${hostel.database_name}: ${err.message}`);
    }
  }));
  return map;
};

const forHostel = async (hostel) => {
  const { connectRds } = require('./rdsConnection');
  const remote = await connectRds();
  if (!remote) return null;
  try {
    return await readBranch(remote.sequelize, hostel.database_name);
  } catch (err) {
    logger.warn(`Bed count skipped for ${hostel.database_name}: ${err.message}`);
    return null;
  }
};

module.exports = { summarizeRows, forHostels, forHostel };
