/**
 * BIC-046 — visitor gate OTP columns. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureVisitorGateOtpSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  let cols;
  try {
    cols = await qi.describeTable('visitors');
  } catch {
    log('visitors missing — skip gate OTP columns');
    return;
  }

  const add = async (name, def) => {
    if (cols[name]) {
      log(`Skip (exists): visitors.${name}`);
      return;
    }
    await qi.addColumn('visitors', name, def);
    log(`Added visitors.${name}`);
  };

  await add('otp_hash', { type: DataTypes.STRING(128), allowNull: true });
  await add('otp_expires_at', { type: DataTypes.DATE, allowNull: true });
  await add('otp_verified_at', { type: DataTypes.DATE, allowNull: true });
  await add('gate_entry', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureVisitorGateOtpSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureVisitorGateOtpSchema };
