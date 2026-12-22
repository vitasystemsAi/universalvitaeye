/**
 * DAY-001–008 nightly stays. Separate from the monthly rent invoice.
 * shortcut: weekend is Saturday and Sunday only. GST is CGST+SGST on the hostel rate, no IGST.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureDailyStaySchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  const add = async (table, col, ddl) => {
    let desc;
    try {
      desc = await qi.describeTable(table);
    } catch {
      log(`${table} missing — skip ${col}`);
      return;
    }
    if (!desc[col]) await db.query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  await add('hostels', 'stay_mode', "stay_mode ENUM('monthly','daily','both') NOT NULL DEFAULT 'monthly'");
  await add('hostels', 'min_nights', 'min_nights INT UNSIGNED NOT NULL DEFAULT 1');
  await add('hostels', 'max_nights', 'max_nights INT UNSIGNED NULL');
  await add('hostels', 'weekend_daily_rate', 'weekend_daily_rate DECIMAL(10,2) NULL');
  await add('rooms', 'daily_rent', 'daily_rent DECIMAL(10,2) NULL');
  try {
    await qi.describeTable('daily_stays');
  } catch {
    await db.query(`
      CREATE TABLE daily_stays (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        hostel_id INT UNSIGNED NOT NULL,
        room_id INT UNSIGNED NOT NULL,
        bed_id INT UNSIGNED NOT NULL,
        user_id INT UNSIGNED NULL,
        check_in DATE NOT NULL,
        check_out DATE NOT NULL,
        nights INT UNSIGNED NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        gst_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
        total DECIMAL(10,2) NOT NULL,
        status ENUM('booked','cancelled') NOT NULL DEFAULT 'booked',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_daily_bed (bed_id, check_in, check_out)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    log('Created daily_stays');
  }
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensureDailyStaySchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensureDailyStaySchema };
