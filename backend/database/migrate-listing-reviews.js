/**
 * BIC-043 — listing reviews (one per stay/booking). Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureListingReviewsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('listing_reviews');
    log('Skip (exists): listing_reviews');
    return;
  } catch {
    /* create */
  }

  await db.query(`
    CREATE TABLE listing_reviews (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      booking_id INT UNSIGNED NOT NULL,
      author_user_id INT UNSIGNED NOT NULL,
      rating TINYINT UNSIGNED NOT NULL,
      body TEXT NULL,
      owner_reply TEXT NULL,
      owner_replied_at DATETIME NULL,
      owner_replied_by INT UNSIGNED NULL,
      is_hidden TINYINT(1) NOT NULL DEFAULT 0,
      hidden_by INT UNSIGNED NULL,
      hidden_at DATETIME NULL,
      hide_reason VARCHAR(500) NULL,
      created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL,
      UNIQUE KEY uk_listing_reviews_booking (booking_id),
      INDEX idx_listing_reviews_hostel (hostel_id, is_hidden, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created listing_reviews');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureListingReviewsSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureListingReviewsSchema };
