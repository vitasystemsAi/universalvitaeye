/**
 * Additive migration for optional staff login (nullable user_id, contact fields)
 * and customizable page permissions (allowed_pages).
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureStaffLoginPagesSchema = async (db = sequelize, log = console.log) => {
  await db.query('ALTER TABLE staff MODIFY COLUMN user_id INT UNSIGNED NULL');

  const [cols] = await db.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff'`
  );
  const existing = new Set(cols.map((c) => c.COLUMN_NAME));

  const additions = [
    ['first_name', 'VARCHAR(100) NULL AFTER hostel_id'],
    ['last_name', 'VARCHAR(100) NULL AFTER first_name'],
    ['phone', 'VARCHAR(20) NULL AFTER last_name'],
    ['email', 'VARCHAR(255) NULL AFTER phone'],
    ['allowed_pages', 'JSON NULL AFTER email'],
  ];

  for (const [col, def] of additions) {
    if (!existing.has(col)) {
      await db.query(`ALTER TABLE staff ADD COLUMN ${col} ${def}`);
    }
  }
  log('staff login & allowed_pages schema ready');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureStaffLoginPagesSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureStaffLoginPagesSchema };
