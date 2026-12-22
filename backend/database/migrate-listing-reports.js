/**
 * BIC-044 — listing reports queue. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureListingReportsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('listing_reports');
    log('Skip (exists): listing_reports');
    return;
  } catch {
    /* create */
  }

  await db.query(`
    CREATE TABLE listing_reports (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      reporter_user_id INT UNSIGNED NULL,
      reason ENUM('misleading_photos','closed_pg','unsafe','duplicate','other') NOT NULL,
      details TEXT NULL,
      status ENUM('open','reviewing','resolved','dismissed') NOT NULL DEFAULT 'open',
      resolved_by INT UNSIGNED NULL,
      resolved_at DATETIME NULL,
      resolution_note VARCHAR(500) NULL,
      created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL,
      INDEX idx_listing_reports_hostel (hostel_id, status),
      INDEX idx_listing_reports_status (status, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created listing_reports');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureListingReportsSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureListingReportsSchema };
