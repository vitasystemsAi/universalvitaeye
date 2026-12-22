/**
 * BIC-055 — owner payout batch. CSV for a manual transfer. No bank API.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureOwnerPayoutSchema = async (db = sequelize, log = console.log) => {
  try {
    await db.getQueryInterface().describeTable('owner_payouts');
  } catch {
    await db.query(`
      CREATE TABLE owner_payouts (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        hostel_id INT UNSIGNED NOT NULL,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        collected DECIMAL(12,2) NOT NULL,
        refunds DECIMAL(12,2) NOT NULL,
        tds_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
        tds_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        net_amount DECIMAL(12,2) NOT NULL,
        status ENUM('exported') NOT NULL DEFAULT 'exported',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_owner_payout_period (hostel_id, period_start, period_end)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    log('Created owner_payouts');
  }
};

module.exports = { ensureOwnerPayoutSchema };

if (require.main === module) {
  ensureOwnerPayoutSchema().then(() => process.exit(0)).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
