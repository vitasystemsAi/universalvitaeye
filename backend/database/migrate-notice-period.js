require('dotenv').config();

const ensureNoticePeriodSchema = async (db, log = console.log) => {
  try {
    await db.query(`
      ALTER TABLE hostels
      ADD COLUMN notice_period_months INT DEFAULT 1 AFTER security_deposit
    `);
    log('Added notice_period_months');
  } catch (err) {
    const message = String(err.message);
    if (/Duplicate column|doesn't exist/i.test(message)) log('notice_period_months already exists or hostels table is absent');
    else throw err;
  }
};

if (require.main === module) {
  const { sequelize } = require('../models');
  ensureNoticePeriodSchema(sequelize)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { ensureNoticePeriodSchema };
