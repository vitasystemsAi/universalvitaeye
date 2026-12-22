/**
 * BIC-063 — room assets (serial, warranty). Photos optional, QR later.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureRoomAssetsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('room_assets');
    log('Skip (exists): room_assets');
    return;
  } catch { /* create */ }
  await db.query(`
    CREATE TABLE room_assets (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      room_id INT UNSIGNED NOT NULL,
      name VARCHAR(120) NOT NULL,
      category VARCHAR(40) NOT NULL DEFAULT 'other',
      serial_no VARCHAR(80) NULL,
      warranty_until DATE NULL,
      notes VARCHAR(500) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NULL,
      deleted_at DATETIME NULL,
      INDEX idx_room_assets_room (room_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created room_assets');
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensureRoomAssetsSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensureRoomAssetsSchema };
