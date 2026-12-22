/**
 * eSSL gate tables live on the master database. Punches and commands cannot
 * depend on a hostel's private database. Each reader also has a device_key.
 */
const CREATE = [
  `CREATE TABLE IF NOT EXISTS gate_devices (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    hostel_id INT UNSIGNED NOT NULL,
    name VARCHAR(80) NOT NULL,
    serial VARCHAR(32) NOT NULL,
    device_key VARCHAR(64) NULL,
    last_seen_at DATETIME NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_gate_device_serial (serial),
    INDEX idx_gate_device_hostel (hostel_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS gate_passes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    hostel_id INT UNSIGNED NOT NULL,
    device_id INT UNSIGNED NOT NULL,
    person_type ENUM('resident', 'staff') NOT NULL,
    person_id INT UNSIGNED NOT NULL,
    pin VARCHAR(9) NOT NULL,
    access ENUM('open', 'hold', 'removed') NOT NULL DEFAULT 'open',
    sync_state ENUM('pending', 'acked') NOT NULL DEFAULT 'pending',
    hold_reason VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_gate_pass_person (device_id, person_type, person_id),
    UNIQUE KEY uq_gate_pass_pin (device_id, pin),
    INDEX idx_gate_pass_hostel (hostel_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS gate_commands (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    hostel_id INT UNSIGNED NOT NULL,
    device_id INT UNSIGNED NOT NULL,
    pass_id INT UNSIGNED NULL,
    kind VARCHAR(16) NOT NULL,
    body VARCHAR(500) NOT NULL,
    state ENUM('pending', 'acked', 'failed') NOT NULL DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_gate_cmd_device (device_id, state),
    INDEX idx_gate_cmd_hostel (hostel_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS gate_scans (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    hostel_id INT UNSIGNED NOT NULL,
    device_id INT UNSIGNED NOT NULL,
    pin VARCHAR(9) NOT NULL,
    person_type VARCHAR(16) NULL,
    person_id INT UNSIGNED NULL,
    scanned_at DATETIME NOT NULL,
    result ENUM('opened', 'held', 'blocked', 'unknown') NOT NULL,
    note VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_gate_scan_hostel (hostel_id, scanned_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

const ensureGateSchema = async (db, log = console.log) => {
  for (const sql of CREATE) {
    await db.query(sql);
  }
  const [cols] = await db.query("SHOW COLUMNS FROM gate_devices LIKE 'device_key'");
  if (!cols.length) {
    await db.query('ALTER TABLE gate_devices ADD COLUMN device_key VARCHAR(64) NULL AFTER serial');
  }
  log('gate devices, passes, commands, scans ready');
};

module.exports = { ensureGateSchema };
