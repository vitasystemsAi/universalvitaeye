/**
 * Adds one-time exemption columns (exemption_until, exemption_used) to gate_passes.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { sequelize } = require('../models');

const ensureExemptionOnDb = async (db = sequelize) => {
  const targetDb = typeof db === 'string' ? null : db;
  const prefix = typeof db === 'string' ? `${db}.` : '';
  const conn = targetDb || sequelize;
  const [cols] = await conn.query(`SHOW COLUMNS FROM ${prefix}gate_passes LIKE 'exemption_until'`);
  if (!cols.length) {
    await conn.query(
      `ALTER TABLE ${prefix}gate_passes
         ADD COLUMN exemption_until DATE NULL AFTER hold_reason,
         ADD COLUMN exemption_used TINYINT(1) NOT NULL DEFAULT 0 AFTER exemption_until`
    );
    console.log(`Added exemption columns to ${prefix}gate_passes`);
  }
};

if (require.main === module) {
  (async () => {
    await sequelize.authenticate();
    await ensureExemptionOnDb(null);
    await ensureExemptionOnDb('vitastay_skyin_001');
    process.exit(0);
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { ensureExemptionOnDb };
