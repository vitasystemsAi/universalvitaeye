const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { success, created, error } = require('../utils/response');
const daily = require('../services/dailyStay');

const guard = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const loadRoom = async (hostelId, roomId) => {
  const { Hostel, Room } = require('../models');
  const hostel = await Hostel.findByPk(hostelId);
  const room = await Room.findOne({ where: { id: roomId, hostel_id: hostelId } });
  if (!hostel || !room) {
    const err = new Error('Room not found');
    err.statusCode = 404;
    throw err;
  }
  return { hostel, room };
};

exports.saveSettings = guard(async (req, res) => {
  const { Hostel, Room } = require('../models');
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
  const mode = ['monthly', 'daily', 'both'].includes(req.body.stay_mode) ? req.body.stay_mode : hostel.stay_mode;
  await hostel.update({
    stay_mode: mode,
    min_nights: Math.max(1, Number(req.body.min_nights) || hostel.min_nights || 1),
    max_nights: req.body.max_nights == null || req.body.max_nights === '' ? null : Number(req.body.max_nights),
    weekend_daily_rate: req.body.weekend_daily_rate == null || req.body.weekend_daily_rate === ''
      ? null
      : Number(req.body.weekend_daily_rate),
  });
  if (Array.isArray(req.body.rooms)) {
    for (const row of req.body.rooms) {
      await Room.update(
        { daily_rent: Number(row.daily_rent) },
        { where: { id: row.room_id, hostel_id: hostel.id } },
      );
    }
  }
  const { refreshListingProjection } = require('../services/listingProjection');
  await refreshListingProjection(hostel.id);
  const rates = (Array.isArray(req.body.rooms) ? req.body.rooms : [])
    .map((row) => Number(row.daily_rent))
    .filter((rate) => rate > 0);
  if (rates.length) {
    const { ListingProjection } = require('../models');
    await ListingProjection.update(
      { daily_rent: Math.min(...rates) },
      { where: { hostel_id: hostel.id } },
    );
  }
  return success(res, { stay_mode: hostel.stay_mode, min_nights: hostel.min_nights, max_nights: hostel.max_nights });
});

exports.quote = guard(async (req, res) => {
  const { hostel, room } = await loadRoom(req.body.hostel_id, req.body.room_id);
  return success(res, daily.priceStay(hostel, room, req.body.check_in, req.body.check_out));
});

exports.book = guard(async (req, res) => {
  const { Bed, DailyStay } = require('../models');
  const { hostel, room } = await loadRoom(req.body.hostel_id, req.body.room_id);
  const bed = await Bed.findOne({ where: { id: req.body.bed_id, room_id: room.id } });
  if (!bed) {
    const err = new Error('Bed not found');
    err.statusCode = 404;
    throw err;
  }
  const priced = daily.priceStay(hostel, room, req.body.check_in, req.body.check_out);
  await daily.assertNightlyClear(bed.id, req.body.check_in, req.body.check_out);
  const row = await DailyStay.create({
    hostel_id: hostel.id,
    room_id: room.id,
    bed_id: bed.id,
    user_id: req.user.id,
    check_in: req.body.check_in,
    check_out: req.body.check_out,
    nights: priced.nights,
    amount: priced.amount,
    gst_amount: priced.gst_amount,
    total: priced.total,
  });
  return created(res, { id: row.id, ...priced });
});

exports.calendar = guard(async (req, res) => {
  const { DailyStay } = require('../models');
  const from = req.query.from || dayjs().format('YYYY-MM-DD');
  const to = req.query.to || dayjs(from).add(14, 'day').format('YYYY-MM-DD');
  const rows = await DailyStay.findAll({
    where: {
      hostel_id: Number(req.params.id),
      status: 'booked',
      check_in: { [Op.lt]: to },
      check_out: { [Op.gt]: from },
    },
    attributes: ['id', 'bed_id', 'room_id', 'check_in', 'check_out', 'nights', 'total'],
  });
  return success(res, rows);
});
