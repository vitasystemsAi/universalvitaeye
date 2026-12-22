/**
 * BIC-040 — seeker KYC profile + bookings.kyc_pending status. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const BOOKING_STATUSES = [
  'requested',
  'held',
  'awaiting_approval',
  'kyc_pending',
  'confirmed',
  'rejected',
  'cancelled',
  'expired',
];

const ensureSeekerKycSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();

  let bookingCols;
  try {
    bookingCols = await qi.describeTable('bookings');
  } catch {
    log('bookings missing — skip seeker KYC booking status');
    bookingCols = null;
  }

  if (bookingCols?.status) {
    const enumSql = BOOKING_STATUSES.map((s) => `'${s}'`).join(',');
    await db.query(
      `ALTER TABLE bookings MODIFY COLUMN status ENUM(${enumSql}) NOT NULL DEFAULT 'requested'`
    );
    log('Widened bookings.status with kyc_pending');
  }

  try {
    await qi.describeTable('seeker_kyc');
    log('Skip (exists): seeker_kyc');
    return;
  } catch {
    /* create */
  }

  await db.query(`
    CREATE TABLE seeker_kyc (
      user_id INT UNSIGNED NOT NULL PRIMARY KEY,
      id_type ENUM('aadhar','pan','passport','driving_license','voter_id') NOT NULL,
      id_number_cipher TEXT NOT NULL,
      photo_path VARCHAR(500) NOT NULL,
      id_doc_path VARCHAR(500) NULL,
      emergency_contact_name VARCHAR(100) NOT NULL,
      emergency_contact_phone VARCHAR(20) NOT NULL,
      emergency_contact_relation VARCHAR(50) NOT NULL,
      status ENUM('none','submitted','verified','rejected') NOT NULL DEFAULT 'none',
      reject_reason TEXT NULL,
      submitted_at DATETIME NULL,
      verified_at DATETIME NULL,
      verified_by INT UNSIGNED NULL,
      created_at DATETIME NOT NULL,
      updated_at DATETIME NOT NULL,
      CONSTRAINT fk_seeker_kyc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  log('Created seeker_kyc');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureSeekerKycSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureSeekerKycSchema, BOOKING_STATUSES };
