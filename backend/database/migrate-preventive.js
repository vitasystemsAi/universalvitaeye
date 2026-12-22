/**
 * BIC-062 — recurring preventive plans. Cron creates a maintenance row before next_on.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensurePreventiveSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('preventive_plans');
    log('Skip (exists): preventive_plans');
    return;
  } catch { /* create */ }
  await db.query(`
    CREATE TABLE preventive_plans (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      kind ENUM('ac','ro','pest','tank','fire','other') NOT NULL DEFAULT 'other',
      every_days INT UNSIGNED NOT NULL,
      lead_days INT UNSIGNED NOT NULL DEFAULT 3,
      next_on DATE NOT NULL,
      active TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NULL,
      INDEX idx_preventive_hostel (hostel_id, next_on)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created preventive_plans');
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensurePreventiveSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensurePreventiveSchema };
