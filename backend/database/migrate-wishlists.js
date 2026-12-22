/**
 * BIC-022 — seeker saved / wishlist PGs. Master DB only. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const CREATE_WISHLISTS = `
CREATE TABLE IF NOT EXISTS wishlists (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  hostel_id INT UNSIGNED NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_wishlists_user_hostel (user_id, hostel_id),
  INDEX idx_wishlists_user (user_id, created_at),
  INDEX idx_wishlists_hostel (hostel_id),
  CONSTRAINT fk_wishlists_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_wishlists_hostel FOREIGN KEY (hostel_id) REFERENCES hostels(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`;

const columnMeta = async (db, column) => {
  const [rows] = await db.query(
    `SELECT IS_NULLABLE AS nullable
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wishlists' AND COLUMN_NAME = :column`,
    { replacements: { column } }
  );
  return rows[0] || null;
};

const ensureWishlistsTable = async (db = sequelize, log = console.log) => {
  await db.query(CREATE_WISHLISTS);
  if (!(await columnMeta(db, 'listing_key'))) {
    await db.query('ALTER TABLE wishlists ADD COLUMN listing_key VARCHAR(64) NULL AFTER hostel_id');
    log('wishlists.listing_key added');
  }
  const hostelId = await columnMeta(db, 'hostel_id');
  if (hostelId && hostelId.nullable === 'NO') {
    const [fks] = await db.query(
      `SELECT CONSTRAINT_NAME AS name
       FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wishlists'
         AND CONSTRAINT_TYPE = 'FOREIGN KEY' AND CONSTRAINT_NAME = 'fk_wishlists_hostel'`
    );
    if (fks.length) {
      await db.query('ALTER TABLE wishlists DROP FOREIGN KEY fk_wishlists_hostel');
      log('wishlists hostel foreign key dropped');
    }
    await db.query('ALTER TABLE wishlists MODIFY hostel_id INT UNSIGNED NULL');
    log('wishlists.hostel_id nullable');
  }
  await db.query(
    'UPDATE wishlists SET listing_key = CAST(hostel_id AS CHAR) WHERE listing_key IS NULL AND hostel_id IS NOT NULL'
  );
  const [idx] = await db.query(
    `SELECT INDEX_NAME AS name
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wishlists' AND INDEX_NAME = 'uq_wishlists_user_key'`
  );
  if (!idx.length) {
    await db.query('ALTER TABLE wishlists ADD UNIQUE KEY uq_wishlists_user_key (user_id, listing_key)');
    log('wishlists listing_key unique');
  }
  log('wishlists ready');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureWishlistsTable();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureWishlistsTable };
