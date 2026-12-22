require('dotenv').config();

const ensureHostelApprovalSchema = async (db, log = console.log) => {
  try {
    await db.query(`
      ALTER TABLE hostels
      MODIFY COLUMN status ENUM(
        'pending_approval',
        'active',
        'inactive',
        'maintenance',
        'on_hold',
        'rejected'
      ) DEFAULT 'pending_approval'
    `);
    log('Hostel approval statuses ready');
  } catch (err) {
    if (/doesn't exist/i.test(String(err.message))) log('hostels table absent, approval statuses skipped');
    else throw err;
  }
};

if (require.main === module) {
  const { sequelize } = require('../models');
  ensureHostelApprovalSchema(sequelize)
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { ensureHostelApprovalSchema };
