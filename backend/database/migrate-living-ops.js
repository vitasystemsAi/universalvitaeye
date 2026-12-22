/**
 * BIC-067 housekeeping through BIC-077 notice. Existing databases get the tables here;
 * tests also create them via model sync.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const TABLES = {
  checklist_runs: `
    CREATE TABLE checklist_runs (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      room_id INT UNSIGNED NOT NULL,
      kind ENUM('daily','weekly') NOT NULL DEFAULT 'daily',
      run_date DATE NOT NULL,
      items JSON NOT NULL,
      photo_path VARCHAR(255) NULL,
      done_by INT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_checklist_room_date (room_id, run_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  duty_rosters: `
    CREATE TABLE duty_rosters (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      staff_id INT UNSIGNED NOT NULL,
      shift ENUM('morning','night') NOT NULL,
      on_date DATE NOT NULL,
      note VARCHAR(500) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_roster (staff_id, on_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  handover_notes: `
    CREATE TABLE handover_notes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      shift ENUM('morning','night') NOT NULL,
      note VARCHAR(500) NOT NULL,
      created_by INT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  mess_menus: `
    CREATE TABLE mess_menus (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      week_start DATE NOT NULL,
      day_of_week TINYINT UNSIGNED NOT NULL,
      meal ENUM('breakfast','lunch','dinner') NOT NULL,
      title VARCHAR(160) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  meal_skips: `
    CREATE TABLE meal_skips (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT UNSIGNED NOT NULL,
      hostel_id INT UNSIGNED NOT NULL,
      skip_date DATE NOT NULL,
      meal ENUM('breakfast','lunch','dinner') NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_meal_skip (tenant_id, skip_date, meal)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  meter_readings: `
    CREATE TABLE meter_readings (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      room_id INT UNSIGNED NULL,
      reading_date DATE NOT NULL,
      previous_units DECIMAL(10,2) NOT NULL,
      current_units DECIMAL(10,2) NOT NULL,
      rate DECIMAL(10,2) NOT NULL,
      amount DECIMAL(10,2) NOT NULL,
      confirmed TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  water_logs: `
    CREATE TABLE water_logs (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      kind ENUM('tanker','borewell') NOT NULL,
      quantity DECIMAL(10,2) NOT NULL,
      cost DECIMAL(10,2) NOT NULL DEFAULT 0,
      logged_on DATE NOT NULL,
      note VARCHAR(255) NULL,
      expense_id INT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  laundry_bundles: `
    CREATE TABLE laundry_bundles (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      tenant_id INT UNSIGNED NOT NULL,
      given_on DATE NOT NULL,
      returned_on DATE NULL,
      item_count INT UNSIGNED NOT NULL DEFAULT 1,
      extra_charge DECIMAL(10,2) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  move_inspections: `
    CREATE TABLE move_inspections (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      tenant_id INT UNSIGNED NOT NULL,
      kind ENUM('in','out') NOT NULL,
      photos JSON NOT NULL,
      damage_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
      signed TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  notice_requests: `
    CREATE TABLE notice_requests (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      tenant_id INT UNSIGNED NOT NULL,
      status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
      last_day DATE NULL,
      outstanding DECIMAL(10,2) NOT NULL DEFAULT 0,
      deposit_credit DECIMAL(10,2) NOT NULL DEFAULT 0,
      final_due DECIMAL(10,2) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
};

const ensureLivingOpsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  for (const [name, sql] of Object.entries(TABLES)) {
    try {
      await qi.describeTable(name);
    } catch {
      await db.query(sql);
      log(`Created ${name}`);
    }
  }
  const attendance = await qi.describeTable('staff_attendance');
  const add = async (col, ddl) => {
    if (!attendance[col]) await db.query(`ALTER TABLE staff_attendance ADD COLUMN ${ddl}`);
  };
  await add('photo_path', 'photo_path VARCHAR(255) NULL');
  await add('latitude', 'latitude DECIMAL(10,7) NULL');
  await add('longitude', 'longitude DECIMAL(11,7) NULL');
  await add('geo_flag', "geo_flag ENUM('ok','outside','unknown') NULL");
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensureLivingOpsSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensureLivingOpsSchema };
