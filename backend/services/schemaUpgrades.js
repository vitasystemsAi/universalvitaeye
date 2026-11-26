const { DataTypes } = require('sequelize');
const logger = require('../config/logger');

/**
 * Columns added after the initial schema. New branch databases get them from
 * `sync({ alter: true })`; existing master/branch databases are patched here at startup.
 */
const COLUMNS = {
  hostels: {
    eye_link_code: { type: DataTypes.STRING(12), allowNull: true },
  },
  tenants: {
    rent_due_day: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
    next_rent_due_date: { type: DataTypes.DATEONLY, allowNull: true },
  },
  rent_payments: {
    original_due_date: { type: DataTypes.DATEONLY, allowNull: true },
    extension_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    extension_charge: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  },
};

const upgradeDatabase = async (sequelize, label) => {
  const qi = sequelize.getQueryInterface();
  for (const [table, columns] of Object.entries(COLUMNS)) {
    let existing;
    try {
      existing = await qi.describeTable(table);
    } catch {
      continue;
    }
    for (const [column, definition] of Object.entries(columns)) {
      if (existing[column]) continue;
      await qi.addColumn(table, column, definition);
      logger.info(`Schema upgrade: added ${table}.${column} (${label})`);
    }
  }
};

const ensureLinkCodeIndex = async (sequelize) => {
  const qi = sequelize.getQueryInterface();
  let indexes = [];
  try {
    indexes = await qi.showIndex('hostels');
  } catch {
    return;
  }
  const has = indexes.some((idx) => {
    const fields = idx.fields || [];
    return idx.unique && fields.some((field) => (field.attribute || field.name) === 'eye_link_code');
  });
  if (has) return;
  await qi.addIndex('hostels', ['eye_link_code'], { unique: true, name: 'hostels_eye_link_code_unique' });
  logger.info('Schema upgrade: unique index on hostels.eye_link_code');
};

const runSchemaUpgrades = async () => {
  const { sequelize, Hostel } = require('../models');
  await upgradeDatabase(sequelize, 'master');
  await ensureLinkCodeIndex(sequelize);
  const { ensureEyeLinkCode } = require('./eyeLinkCode');
  const missing = await Hostel.findAll({ where: { eye_link_code: null } });
  for (const hostel of missing) {
    try {
      await ensureEyeLinkCode(hostel);
    } catch (err) {
      logger.warn(`Vita Eye code skipped for hostel ${hostel.id}: ${err.message}`);
    }
  }

  const { getHostelConnection } = require('./hostelDatabase');
  const branches = await Hostel.findAll({ where: {}, attributes: ['id', 'database_name'] });
  for (const hostel of branches.filter((h) => h.database_name)) {
    try {
      const conn = await getHostelConnection(hostel.database_name);
      await upgradeDatabase(conn.sequelize, hostel.database_name);
    } catch (err) {
      logger.warn(`Schema upgrade skipped for ${hostel.database_name}: ${err.message}`);
    }
  }
};

module.exports = { runSchemaUpgrades };
