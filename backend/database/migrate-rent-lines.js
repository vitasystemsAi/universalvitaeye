/**
 * BIC-051 — rent invoice line items (rent/food/electricity/wifi/other). Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureRentLinesSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('rent_payment_lines');
    log('Skip (exists): rent_payment_lines');
    return;
  } catch {
    /* create */
  }

  await db.query(`
    CREATE TABLE rent_payment_lines (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      rent_payment_id INT UNSIGNED NOT NULL,
      category ENUM('rent','food','electricity','wifi','other') NOT NULL DEFAULT 'rent',
      label VARCHAR(120) NOT NULL,
      amount DECIMAL(10, 2) NOT NULL DEFAULT 0,
      sort_order INT NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NULL,
      deleted_at DATETIME NULL,
      INDEX idx_rent_lines_payment (rent_payment_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created rent_payment_lines');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureRentLinesSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureRentLinesSchema };
