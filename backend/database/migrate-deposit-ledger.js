/**
 * BIC-053 — security deposit ledger. Cash/UPI marked here; gateway refund is not wired.
 * shortcut: refund is a ledger receipt, not a Razorpay refund — add that when payouts exist.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureDepositLedgerSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  const { DataTypes } = require('sequelize');
  let cols;
  try { cols = await qi.describeTable('tenants'); } catch { cols = null; }
  if (cols && !cols.deposit_balance) {
    await qi.addColumn('tenants', 'deposit_balance', {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
    });
    log('Added tenants.deposit_balance');
  } else if (cols) log('Skip (exists): tenants.deposit_balance');

  try {
    await qi.describeTable('deposit_ledger');
    log('Skip (exists): deposit_ledger');
  } catch {
    await db.query(`
      CREATE TABLE deposit_ledger (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        tenant_id INT UNSIGNED NOT NULL,
        hostel_id INT UNSIGNED NOT NULL,
        kind ENUM('collect','deduct','refund','forfeit') NOT NULL,
        amount DECIMAL(10, 2) NOT NULL,
        method ENUM('cash','upi','bank','adjustment') NOT NULL DEFAULT 'cash',
        note VARCHAR(500) NULL,
        created_by INT UNSIGNED NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NULL,
        INDEX idx_deposit_ledger_tenant (tenant_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    log('Created deposit_ledger');
  }
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureDepositLedgerSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureDepositLedgerSchema };
