/**
 * White-label host, duplicate photo hashes, referrals, CMS pages,
 * deletion requests, support tickets.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const TABLES = {
  media_hashes: `
    CREATE TABLE media_hashes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      sha256 CHAR(64) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_media_hash (sha256)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  referral_codes: `
    CREATE TABLE referral_codes (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      code VARCHAR(16) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_referral_code (code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  referral_credits: `
    CREATE TABLE referral_credits (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      source_user_id INT UNSIGNED NOT NULL,
      amount DECIMAL(10,2) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_referral_once (user_id, source_user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  cms_pages: `
    CREATE TABLE cms_pages (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      slug VARCHAR(80) NOT NULL,
      title VARCHAR(160) NOT NULL,
      body TEXT NOT NULL,
      published TINYINT(1) NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_cms_slug (slug)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  data_requests: `
    CREATE TABLE data_requests (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      kind ENUM('export','delete') NOT NULL,
      status ENUM('open','done') NOT NULL DEFAULT 'open',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  support_tickets: `
    CREATE TABLE support_tickets (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      subject VARCHAR(160) NOT NULL,
      body VARCHAR(2000) NOT NULL,
      status ENUM('open','answered') NOT NULL DEFAULT 'open',
      reply VARCHAR(2000) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
};

const ensurePlatformSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  for (const [name, sql] of Object.entries(TABLES)) {
    try { await qi.describeTable(name); }
    catch { await db.query(sql); log(`Created ${name}`); }
  }
  const hostels = await qi.describeTable('hostels');
  if (!hostels.brand_host) await db.query('ALTER TABLE hostels ADD COLUMN brand_host VARCHAR(120) NULL');
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensurePlatformSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensurePlatformSchema };
