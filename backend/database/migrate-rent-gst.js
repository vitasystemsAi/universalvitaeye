/**
 * BIC-052 — hostel GSTIN + invoice tax snapshot. No fake IRN.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureRentGstSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  const add = async (table, name, def) => {
    let cols;
    try { cols = await qi.describeTable(table); } catch { return; }
    if (cols[name]) { log(`Skip (exists): ${table}.${name}`); return; }
    await qi.addColumn(table, name, def);
    log(`Added ${table}.${name}`);
  };
  await add('hostels', 'gstin', { type: DataTypes.STRING(15), allowNull: true });
  await add('hostels', 'gst_rate', { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 });
  await add('rent_payments', 'gstin_snapshot', { type: DataTypes.STRING(15), allowNull: true });
  await add('rent_payments', 'gst_rate', { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 });
  await add('rent_payments', 'taxable_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 });
  await add('rent_payments', 'cgst_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 });
  await add('rent_payments', 'sgst_amount', { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 });
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureRentGstSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureRentGstSchema };
