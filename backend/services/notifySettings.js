const { Op } = require('sequelize');
const { createTtlCache } = require('../utils/ttlCache');

const DEFAULTS = {
  sms_enabled: false,
  rent_reminder_days: 3,
};

const asBool = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  const v = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
};

const asNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const rowsToMap = (rows) => {
  const map = {};
  rows.forEach((row) => {
    map[row.key] = row.value;
  });
  return map;
};

const cache = createTtlCache({ ttlMs: 60 * 1000 });
let watching = false;

const getNotificationSettings = (hostelId) => {
  if (!watching) {
    cache.clearOn(require('../models').Setting);
    watching = true;
  }
  return cache.get(`hostel:${hostelId || 0}`, () => readSettings(hostelId));
};

const readSettings = async (hostelId) => {
  const { Setting } = require('../models');
  const globalRows = await Setting.findAll({
    where: { group: 'notifications', hostel_id: { [Op.is]: null } },
  });
  let hostelRows = [];
  if (hostelId) {
    hostelRows = await Setting.findAll({
      where: { group: 'notifications', hostel_id: hostelId },
    });
  }
  const raw = { ...rowsToMap(globalRows), ...rowsToMap(hostelRows) };
  return {
    sms_enabled: asBool(raw.sms_enabled, DEFAULTS.sms_enabled),
    rent_reminder_days: Math.max(0, asNumber(raw.rent_reminder_days, DEFAULTS.rent_reminder_days)),
  };
};

module.exports = { DEFAULTS, asBool, asNumber, getNotificationSettings };
