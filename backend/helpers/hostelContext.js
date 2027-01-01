/**
 * Resolve models for a hostel/branch.
 * - If hostel has database_name → use isolated branch DB (no data mix)
 * - Else fall back to master DB models
 */
const masterDb = require('../models');
const { getHostelConnection } = require('../services/hostelDatabase');
const { mapLimit } = require('../utils/mapLimit');

const getModelsForHostel = async (hostelOrId) => {
  let hostel = hostelOrId;
  if (typeof hostelOrId === 'number' || typeof hostelOrId === 'string') {
    hostel = await masterDb.Hostel.findByPk(hostelOrId);
  }
  if (!hostel) {
    return { hostel: null, models: masterDb, isolated: false, databaseName: null };
  }

  if (hostel.database_name) {
    const conn = await getHostelConnection(hostel.database_name);
    return {
      hostel,
      models: conn.models,
      sequelize: conn.sequelize,
      isolated: true,
      databaseName: conn.databaseName,
    };
  }

  return {
    hostel,
    models: masterDb,
    sequelize: masterDb.sequelize,
    isolated: false,
    databaseName: null,
  };
};

/** Contexts for many PGs, in the order asked. Reads the hostel rows in one query instead of one each. */
const getModelsForHostels = async (ids) => {
  const list = [...ids];
  if (!list.length) return [];
  const hostels = await masterDb.Hostel.findAll({ where: { id: [...new Set(list.map(Number))] } });
  const byId = new Map(hostels.map((hostel) => [Number(hostel.id), hostel]));
  return mapLimit(list, (id) => getModelsForHostel(byId.get(Number(id)) || null));
};

/**
 * True when the record belongs to this PG. PGs without their own database share tables,
 * so a number sent by the browser can point at another owner's record.
 */
const inPg = (ctx, record) => Boolean(record) && (ctx.isolated || Number(record.hostel_id) === Number(ctx.hostel?.id));

/** Same check for a bed, which belongs to a PG through its room. */
const bedInPg = async (ctx, bed, transaction) => {
  if (!bed || ctx.isolated) return Boolean(bed);
  return inPg(ctx, await ctx.models.Room.findByPk(bed.room_id, { attributes: ['id', 'hostel_id'], transaction }));
};

module.exports = { getModelsForHostel, getModelsForHostels, inPg, bedInPg };
