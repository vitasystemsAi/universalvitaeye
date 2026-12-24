/**
 * Creates the application_logs table idempotently on server startup.
 */
const ensureApplicationLogsTable = async (sequelize, log = console.log) => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS application_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      level ENUM('fatal', 'error', 'warn', 'info') NOT NULL DEFAULT 'error',
      source ENUM('backend', 'frontend') NOT NULL DEFAULT 'backend',
      method VARCHAR(12) NULL,
      url VARCHAR(500) NULL,
      status_code SMALLINT UNSIGNED NULL,
      error_name VARCHAR(120) NULL,
      message TEXT NOT NULL,
      stack LONGTEXT NULL,
      request_payload TEXT NULL,
      user_id INT UNSIGNED NULL,
      user_email VARCHAR(160) NULL,
      user_role VARCHAR(32) NULL,
      hostel_id INT UNSIGNED NULL,
      ip_address VARCHAR(64) NULL,
      user_agent VARCHAR(300) NULL,
      metadata TEXT NULL,
      resolved TINYINT(1) NOT NULL DEFAULT 0,
      resolved_at DATETIME NULL,
      resolved_by INT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_app_logs_created_at (created_at),
      INDEX idx_app_logs_level (level),
      INDEX idx_app_logs_source (source),
      INDEX idx_app_logs_status_code (status_code),
      INDEX idx_app_logs_resolved (resolved),
      INDEX idx_app_logs_user_id (user_id),
      INDEX idx_app_logs_hostel_id (hostel_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  log('Schema upgrade: OK: application_logs');
};

module.exports = { ensureApplicationLogsTable };
