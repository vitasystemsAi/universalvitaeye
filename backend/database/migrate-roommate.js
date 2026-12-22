/**
 * BIC-037 roommate profiles and the hostel student-only flag.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureRoommateSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  try {
    await qi.describeTable('roommate_profiles');
  } catch {
    await db.query(`
      CREATE TABLE roommate_profiles (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id INT UNSIGNED NOT NULL,
        hostel_id INT UNSIGNED NOT NULL,
        shift ENUM('day','night','any') NOT NULL DEFAULT 'any',
        food ENUM('veg','egg','nonveg','any') NOT NULL DEFAULT 'any',
        cleanliness TINYINT UNSIGNED NOT NULL DEFAULT 3,
        guests ENUM('rare','sometimes','often') NOT NULL DEFAULT 'sometimes',
        student TINYINT(1) NOT NULL DEFAULT 0,
        opt_in TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_roommate_user (user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    log('Created roommate_profiles');
  }
  const hostels = await qi.describeTable('hostels');
  if (!hostels.student_only) {
    await db.query('ALTER TABLE hostels ADD COLUMN student_only TINYINT(1) NOT NULL DEFAULT 0');
  }
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensureRoommateSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensureRoommateSchema };
