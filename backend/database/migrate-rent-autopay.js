/**
 * BIC-050 — tenant UPI Autopay / e-mandate fields + debit attempt log. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureRentAutopaySchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  let cols;
  try {
    cols = await qi.describeTable('tenants');
  } catch {
    log('tenants missing — skip autopay columns');
    return;
  }

  const add = async (name, def) => {
    if (cols[name]) {
      log(`Skip (exists): tenants.${name}`);
      return;
    }
    await qi.addColumn('tenants', name, def);
    cols[name] = true;
    log(`Added tenants.${name}`);
  };

  await add('rent_mandate_id', { type: DataTypes.STRING(64), allowNull: true });
  await add('rent_mandate_status', {
    type: DataTypes.ENUM('none', 'pending', 'active', 'paused', 'revoked', 'failed'),
    allowNull: false,
    defaultValue: 'none',
  });
  await add('rent_mandate_max_amount', {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
  });
  await add('rent_mandate_provider', { type: DataTypes.STRING(32), allowNull: true });
  await add('rent_mandate_consent_at', { type: DataTypes.DATE, allowNull: true });
  await add('rent_mandate_next_debit_at', { type: DataTypes.DATEONLY, allowNull: true });
  await add('rent_mandate_last_debit_at', { type: DataTypes.DATE, allowNull: true });
  await add('rent_mandate_fail_count', {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: false,
    defaultValue: 0,
  });

  try {
    await qi.describeTable('rent_mandate_debits');
    log('Skip (exists): rent_mandate_debits');
  } catch {
    await db.query(`
      CREATE TABLE rent_mandate_debits (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT UNSIGNED NOT NULL,
        rent_payment_id INT UNSIGNED NULL,
        mandate_id VARCHAR(64) NOT NULL,
        amount DECIMAL(10, 2) NOT NULL,
        status ENUM('notified','scheduled','success','failed','skipped') NOT NULL DEFAULT 'scheduled',
        attempt INT UNSIGNED NOT NULL DEFAULT 1,
        provider VARCHAR(32) NULL,
        gateway_payment_id VARCHAR(64) NULL,
        error_message VARCHAR(500) NULL,
        notified_at DATETIME NULL,
        processed_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NULL,
        INDEX idx_mandate_debits_tenant (tenant_id, created_at),
        INDEX idx_mandate_debits_invoice (rent_payment_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    log('Created rent_mandate_debits');
  }
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureRentAutopaySchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureRentAutopaySchema };
