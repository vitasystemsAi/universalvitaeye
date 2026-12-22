/**
 * BIC-080 WhatsApp outbox, BIC-081 chat, BIC-082 device tokens,
 * BIC-083 notice reads, BIC-084 community posts.
 * Also the columns those features read.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const TABLES = {
  whatsapp_messages: `
    CREATE TABLE whatsapp_messages (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      template VARCHAR(40) NOT NULL,
      status ENUM('skipped','queued') NOT NULL,
      wa_link VARCHAR(500) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  chat_threads: `
    CREATE TABLE chat_threads (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      seeker_id INT UNSIGNED NOT NULL,
      status ENUM('open','closed') NOT NULL DEFAULT 'open',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  chat_messages: `
    CREATE TABLE chat_messages (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      thread_id INT UNSIGNED NOT NULL,
      sender_id INT UNSIGNED NOT NULL,
      body VARCHAR(1000) NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_chat_thread (thread_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  device_tokens: `
    CREATE TABLE device_tokens (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      token VARCHAR(255) NOT NULL,
      platform VARCHAR(20) NOT NULL DEFAULT 'web',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_device_token (token)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  notice_reads: `
    CREATE TABLE notice_reads (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      notice_id INT UNSIGNED NOT NULL,
      user_id INT UNSIGNED NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_notice_read (notice_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  community_posts: `
    CREATE TABLE community_posts (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      hostel_id INT UNSIGNED NOT NULL,
      user_id INT UNSIGNED NOT NULL,
      kind ENUM('lost','cab') NOT NULL,
      body VARCHAR(500) NOT NULL,
      hidden TINYINT(1) NOT NULL DEFAULT 0,
      reported TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
};

const ensureCommsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  for (const [name, sql] of Object.entries(TABLES)) {
    try { await qi.describeTable(name); }
    catch { await db.query(sql); log(`Created ${name}`); }
  }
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
  await add('users', 'wa_opt_in', 'wa_opt_in TINYINT(1) NOT NULL DEFAULT 0');
  await add('notices', 'target_floor', 'target_floor INT NULL');
  await add('notices', 'target_room_id', 'target_room_id INT UNSIGNED NULL');
  await add('hostels', 'community_board', 'community_board TINYINT(1) NULL');
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensureCommsSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}
module.exports = { ensureCommsSchema };
