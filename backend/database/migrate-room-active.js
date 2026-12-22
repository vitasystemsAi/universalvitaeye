require('dotenv').config();
const masterDb = require('../models');
const { getHostelConnection } = require('../services/hostelDatabase');

const STATEMENTS = [
  'ALTER TABLE rooms ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER description',
  'ALTER TABLE rooms ADD COLUMN deactivated_at DATETIME NULL AFTER is_active',
  'ALTER TABLE rooms ADD COLUMN deactivation_reason VARCHAR(255) NULL AFTER deactivated_at',
  'ALTER TABLE rooms ADD COLUMN deactivated_by INT UNSIGNED NULL AFTER deactivation_reason',
];

const ensureRoomActiveSchema = async (sequelize, label = 'db') => {
  const log = typeof label === 'function' ? label : (msg) => console.log(`[${label}] ${msg}`);
  for (const sql of STATEMENTS) {
    try {
      await sequelize.query(sql);
      log(`OK: ${sql.slice(23, 70)}`);
    } catch (err) {
      if (String(err.message).includes('Duplicate column')) {
        log(`exists: ${sql.slice(23, 70)}`);
      } else if (String(err.message).includes("doesn't exist")) {
        log('no rooms table, skipped');
        return;
      } else {
        throw err;
      }
    }
  }
};

if (require.main === module) {
(async () => {
  try {
    await masterDb.sequelize.authenticate();
    await ensureRoomActiveSchema(masterDb.sequelize, 'master');

    const hostels = await masterDb.Hostel.findAll({ attributes: ['id', 'name', 'database_name'] });
    const databases = [...new Set(hostels.map((h) => h.database_name).filter(Boolean))];
    for (const databaseName of databases) {
      try {
        const conn = await getHostelConnection(databaseName);
        await ensureRoomActiveSchema(conn.sequelize, databaseName);
      } catch (err) {
        console.warn(`[${databaseName}] skipped: ${err.message}`);
      }
    }
    console.log('Room active/inactive migration done');
    process.exit(0);
  } catch (error) {
    console.error(error);
    process.exit(1);
  }
})();
}

module.exports = { ensureRoomActiveSchema };
