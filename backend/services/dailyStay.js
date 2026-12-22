/**
 * Nightly stays priced apart from the monthly rent cycle.
 * shortcut: Saturday and Sunday use weekend_daily_rate when it is set. No IGST.
 */
const dayjs = require('dayjs');
const { Op } = require('sequelize');

const RATES = new Set([0, 5, 12, 18]);

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const nightsOf = (checkIn, checkOut) => {
  const start = dayjs(checkIn);
  const end = dayjs(checkOut);
  if (!start.isValid() || !end.isValid() || !end.isAfter(start, 'day')) {
    httpError(422, 'check_out must be after check_in');
  }
  return end.diff(start, 'day');
};

const priceStay = (hostel, room, checkIn, checkOut) => {
  const mode = hostel.stay_mode || 'monthly';
  if (mode === 'monthly') httpError(422, 'This PG is monthly only');
  const nightly = Number(room.daily_rent);
  if (!(nightly > 0)) httpError(422, 'Set a daily rate on this room');
  const nights = nightsOf(checkIn, checkOut);
  const min = Number(hostel.min_nights) || 1;
  const max = hostel.max_nights == null ? null : Number(hostel.max_nights);
  if (nights < min) httpError(422, `Minimum stay is ${min} nights`);
  if (max && nights > max) httpError(422, `Maximum stay is ${max} nights`);
  const weekend = hostel.weekend_daily_rate == null ? null : Number(hostel.weekend_daily_rate);
  let amount = 0;
  const days = [];
  for (let i = 0; i < nights; i += 1) {
    const day = dayjs(checkIn).add(i, 'day');
    const isWeekend = day.day() === 0 || day.day() === 6;
    const rate = isWeekend && weekend > 0 ? weekend : nightly;
    amount += rate;
    days.push({ date: day.format('YYYY-MM-DD'), rate });
  }
  amount = round2(amount);
  const gstRate = RATES.has(Number(hostel.gst_rate)) ? Number(hostel.gst_rate) : 0;
  const gst = round2(amount * gstRate / 100);
  return {
    nights,
    days,
    amount,
    gst_rate: gstRate,
    gst_amount: gst,
    total: round2(amount + gst),
  };
};

const overlaps = (bedId, checkIn, checkOut) => ({
  bed_id: bedId,
  status: 'booked',
  check_in: { [Op.lt]: checkOut },
  check_out: { [Op.gt]: checkIn },
});

const assertNightlyClear = async (bedId, checkIn, checkOut) => {
  const { DailyStay, Tenant } = require('../models');
  const clash = await DailyStay.findOne({ where: overlaps(bedId, checkIn, checkOut) });
  if (clash) httpError(409, 'That bed is already booked for those nights');
  const tenant = await Tenant.findOne({
    where: { bed_id: bedId, status: { [Op.notIn]: ['moved_out', 'inactive'] } },
  });
  if (!tenant) return;
  const from = tenant.move_in_date || '1970-01-01';
  const to = tenant.move_out_date || '2099-01-01';
  if (from < checkOut && to > checkIn) {
    httpError(409, 'That bed is on a monthly stay for those dates');
  }
};

const assertMonthlyClear = async (bedId, from, to) => {
  const { DailyStay } = require('../models');
  const end = to || '2099-01-01';
  const clash = await DailyStay.findOne({ where: overlaps(bedId, from || '1970-01-01', end) });
  if (clash) httpError(409, 'That bed has a nightly booking on those dates');
};

module.exports = {
  priceStay,
  assertNightlyClear,
  assertMonthlyClear,
  nightsOf,
};
