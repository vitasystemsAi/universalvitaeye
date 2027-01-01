/** Popup messages shown after sign-in. Created on server startup when missing. */
const ensureLoginPopupsTable = async (sequelize, log = console.log) => {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS login_popups (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(120) NOT NULL,
      message TEXT NULL,
      template VARCHAR(32) NOT NULL,
      design JSON NOT NULL,
      image MEDIUMTEXT NULL,
      button_label VARCHAR(40) NULL,
      button_url VARCHAR(500) NULL,
      roles JSON NOT NULL,
      hostel_ids JSON NULL,
      frequency ENUM('once', 'every_login') NOT NULL DEFAULT 'once',
      times_per_day TINYINT UNSIGNED NULL,
      is_active TINYINT(1) NOT NULL DEFAULT 0,
      version INT UNSIGNED NOT NULL DEFAULT 1,
      starts_at DATETIME NULL,
      ends_at DATETIME NULL,
      created_by INT UNSIGNED NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_login_popups_active (is_active, ends_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  const columns = await sequelize.getQueryInterface().describeTable('login_popups');
  if (!columns.times_per_day) {
    await sequelize.query('ALTER TABLE login_popups ADD COLUMN times_per_day TINYINT UNSIGNED NULL AFTER frequency');
  }
  log('OK: login_popups');
};

module.exports = { ensureLoginPopupsTable };
