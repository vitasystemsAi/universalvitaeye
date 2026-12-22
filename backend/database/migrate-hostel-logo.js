require('dotenv').config();

const ensureHostelLogoSchema = async (db, log = console.log) => {
  try {
    await db.query(`
      ALTER TABLE hostels
      ADD COLUMN logo VARCHAR(255) NULL AFTER images
    `);
    log('Added hostels.logo');
  } catch (err) {
    const message = String(err.message);
    if (/Duplicate column|doesn't exist/i.test(message)) log('hostels.logo already exists or hostels table is absent');
    else throw err;
  }
};

if (require.main === module) {
  const { sequelize } = require('../models');
  ensureHostelLogoSchema(sequelize)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { ensureHostelLogoSchema };
