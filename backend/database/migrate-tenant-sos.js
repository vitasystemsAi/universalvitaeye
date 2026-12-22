/**
 * BIC-045 — hostel SOS numbers + sos_events log. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureTenantSosSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  let cols;
  try {
    cols = await qi.describeTable('hostels');
  } catch {
    log('hostels missing — skip SOS columns');
    return;
  }

  if (!cols.sos_warden_phone) {
    await qi.addColumn('hostels', 'sos_warden_phone', {
      type: DataTypes.STRING(20),
      allowNull: true,
    });
    log('Added hostels.sos_warden_phone');
  } else {
    log('Skip (exists): hostels.sos_warden_phone');
  }

  if (!cols.sos_police_number) {
    await qi.addColumn('hostels', 'sos_police_number', {
      type: DataTypes.STRING(20),
      allowNull: true,
    });
    log('Added hostels.sos_police_number');
  } else {
    log('Skip (exists): hostels.sos_police_number');
  }

  if (!cols.sos_notes) {
    await qi.addColumn('hostels', 'sos_notes', {
      type: DataTypes.STRING(500),
      allowNull: true,
    });
    log('Added hostels.sos_notes');
  } else {
    log('Skip (exists): hostels.sos_notes');
  }

  try {
    await qi.describeTable('sos_events');
    log('Skip (exists): sos_events');
  } catch {
    await db.query(`
      CREATE TABLE sos_events (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        hostel_id INT UNSIGNED NOT NULL,
        tenant_id INT UNSIGNED NULL,
        user_id INT UNSIGNED NOT NULL,
        action ENUM('open','call_warden','call_police','notify_owner') NOT NULL,
        latitude DECIMAL(10, 8) NULL,
        longitude DECIMAL(11, 8) NULL,
        location_shared TINYINT(1) NOT NULL DEFAULT 0,
        user_agent VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_sos_events_hostel (hostel_id, created_at),
        INDEX idx_sos_events_user (user_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    log('Created sos_events');
  }
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureTenantSosSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureTenantSosSchema };
