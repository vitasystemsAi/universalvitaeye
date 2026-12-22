require('dotenv').config();

const ensureHostelDatabasesSchema = async (db, log = console.log) => {
  try {
    await db.query(`
      ALTER TABLE hostels
      ADD COLUMN database_name VARCHAR(64) NULL AFTER contact_email
    `);
    log('Added hostels.database_name');
  } catch (err) {
    const message = String(err.message);
    if (/Duplicate column|doesn't exist/i.test(message)) log('hostels.database_name already exists or hostels table is absent');
    else throw err;
  }
  try {
    await db.query('CREATE INDEX idx_hostel_database_name ON hostels (database_name)');
  } catch (err) {
    if (!/doesn't exist/i.test(String(err.message))) log('idx_hostel_database_name already exists');
  }
};

if (require.main === module) {
  const { sequelize } = require('../models');
  ensureHostelDatabasesSchema(sequelize)
    .then(() => {
      console.log('Migration complete');
      process.exit(0);
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { ensureHostelDatabasesSchema };
