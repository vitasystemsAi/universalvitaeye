const logger = require('../config/logger');

const memory = new Map();

const parse = (value) => {
  if (!value) return null;
  try {
    const row = typeof value === 'string' ? JSON.parse(value) : value;
    if (!row || typeof row !== 'object') return null;
    return row;
  } catch {
    return null;
  }
};

const note = async (name, err) => {
  const prev = memory.get(name) || { success_count: 0, error_count: 0 };
  const next = err
    ? {
      ...prev,
      last_error_at: new Date().toISOString(),
      last_error: String(err.message || err).slice(0, 300),
      error_count: Number(prev.error_count || 0) + 1,
    }
    : {
      ...prev,
      last_success_at: new Date().toISOString(),
      last_error: null,
      success_count: Number(prev.success_count || 0) + 1,
    };
  memory.set(name, next);
  try {
    const { Setting } = require('../models');
    const value = JSON.stringify(next);
    const row = await Setting.findOne({ where: { group: 'jobs', key: name, hostel_id: null } });
    if (row) await row.update({ value, type: 'json' });
    else {
      await Setting.create({
        group: 'jobs',
        key: name,
        value,
        type: 'json',
        hostel_id: null,
        description: 'Background job heartbeat',
      });
    }
  } catch (writeErr) {
    logger.warn(`Job heartbeat for ${name} was not saved: ${writeErr.message}`);
  }
  return next;
};

const snapshot = async (names) => {
  const wanted = names || ['gate_sync', 'rent_cycle'];
  try {
    const { Setting } = require('../models');
    const { Op } = require('sequelize');
    const rows = await Setting.findAll({
      where: { group: 'jobs', key: { [Op.in]: wanted }, hostel_id: null },
    });
    rows.forEach((row) => {
      const saved = parse(row.value);
      if (saved && !memory.has(row.key)) memory.set(row.key, saved);
    });
  } catch (err) {
    logger.warn(`Job heartbeat read skipped: ${err.message}`);
  }
  return wanted.map((name) => ({ name, ...(memory.get(name) || { success_count: 0, error_count: 0 }) }));
};

module.exports = { note, snapshot };
