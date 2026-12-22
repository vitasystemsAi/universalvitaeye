/**
 * BIC-042 — digital rent agreements + e-sign status. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureRentAgreementsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('rent_agreements');
    log('Skip (exists): rent_agreements');
    return;
  } catch {
    /* create */
  }

  await db.query(`
    CREATE TABLE rent_agreements (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      code VARCHAR(40) NOT NULL UNIQUE,
      booking_id INT UNSIGNED NULL,
      tenant_id INT UNSIGNED NULL,
      hostel_id INT UNSIGNED NOT NULL,
      seeker_user_id INT UNSIGNED NULL,
      status ENUM('draft','pending_sign','signed','failed','cancelled') NOT NULL DEFAULT 'draft',
      provider VARCHAR(32) NOT NULL DEFAULT 'mock',
      provider_envelope_id VARCHAR(128) NULL,
      template_html MEDIUMTEXT NULL,
      unsigned_pdf_path VARCHAR(500) NULL,
      signed_pdf_path VARCHAR(500) NULL,
      signed_at DATETIME NULL,
      fail_reason VARCHAR(500) NULL,
      created_by INT UNSIGNED NULL,
      created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL,
      INDEX idx_rent_agreements_hostel (hostel_id, status),
      INDEX idx_rent_agreements_booking (booking_id),
      INDEX idx_rent_agreements_tenant (tenant_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created rent_agreements');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureRentAgreementsSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureRentAgreementsSchema };
