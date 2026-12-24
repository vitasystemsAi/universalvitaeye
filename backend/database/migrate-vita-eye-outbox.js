/**
 * Durable Vita Eye webhook outbox. Lives on the master database so a
 * temporary Eye outage cannot drop tenant or gate updates.
 */
const ensureVitaEyeOutboxTable = async (sequelize, log = console.log) => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS vita_eye_outbox (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      event_id CHAR(36) NOT NULL,
      hostel_id INT UNSIGNED NOT NULL,
      event_type VARCHAR(64) NOT NULL,
      payload JSON NOT NULL,
      status ENUM('pending', 'delivered', 'failed') NOT NULL DEFAULT 'pending',
      attempts INT UNSIGNED NOT NULL DEFAULT 0,
      next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_error VARCHAR(500) NULL,
      delivered_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_vita_eye_outbox_event (event_id),
      INDEX idx_vita_eye_outbox_due (status, next_attempt_at),
      INDEX idx_vita_eye_outbox_hostel (hostel_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  log('vita_eye_outbox ready');
};

module.exports = { ensureVitaEyeOutboxTable };
