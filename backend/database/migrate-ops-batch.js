/**
 * BIC-056..059 and BIC-064..066 columns/tables. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureOpsBatchSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  const add = async (table, name, def) => {
    let cols;
    try { cols = await qi.describeTable(table); } catch { return; }
    if (cols[name]) { log(`Skip (exists): ${table}.${name}`); return; }
    await qi.addColumn(table, name, def);
    log(`Added ${table}.${name}`);
  };

  await add('inventory_transactions', 'reference_type', { type: DataTypes.STRING(40), allowNull: true });
  await add('inventory_transactions', 'reference_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true });
  await add('maintenance', 'vendor_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true });
  await add('maintenance', 'quoted_cost', { type: DataTypes.DECIMAL(10, 2), allowNull: true });
  await add('maintenance', 'eta', { type: DataTypes.DATEONLY, allowNull: true });
  await add('maintenance', 'approval_status', {
    type: DataTypes.ENUM('none', 'pending', 'approved', 'rejected'),
    allowNull: false,
    defaultValue: 'none',
  });

  const tables = {
    expense_budgets: `
      CREATE TABLE expense_budgets (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        hostel_id INT UNSIGNED NOT NULL,
        category VARCHAR(40) NOT NULL,
        month_year CHAR(7) NOT NULL,
        cap_amount DECIMAL(10, 2) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NULL,
        UNIQUE KEY uq_budget (hostel_id, category, month_year)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    vendors: `
      CREATE TABLE vendors (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        hostel_id INT UNSIGNED NOT NULL,
        name VARCHAR(160) NOT NULL,
        trade VARCHAR(60) NOT NULL DEFAULT 'other',
        phone VARCHAR(20) NULL,
        rate_note VARCHAR(255) NULL,
        gstin VARCHAR(15) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NULL,
        deleted_at DATETIME NULL,
        INDEX idx_vendors_hostel (hostel_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    coupon_codes: `
      CREATE TABLE coupon_codes (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        hostel_id INT UNSIGNED NULL,
        code VARCHAR(32) NOT NULL,
        kind ENUM('percent','flat') NOT NULL DEFAULT 'flat',
        value DECIMAL(10, 2) NOT NULL,
        max_uses INT UNSIGNED NOT NULL DEFAULT 1,
        used_count INT UNSIGNED NOT NULL DEFAULT 0,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NULL,
        UNIQUE KEY uq_coupon_code (code)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    coupon_redemptions: `
      CREATE TABLE coupon_redemptions (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        coupon_id INT UNSIGNED NOT NULL,
        tenant_id INT UNSIGNED NOT NULL,
        rent_payment_id INT UNSIGNED NOT NULL,
        amount DECIMAL(10, 2) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_coupon_tenant (coupon_id, tenant_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  };

  for (const [name, ddl] of Object.entries(tables)) {
    try {
      await qi.describeTable(name);
      log(`Skip (exists): ${name}`);
    } catch {
      await db.query(ddl);
      log(`Created ${name}`);
    }
  }
};

if (require.main === module) {
  (async () => {
    try { await sequelize.authenticate(); await ensureOpsBatchSchema(); process.exit(0); }
    catch (err) { console.error(err); process.exit(1); }
  })();
}

module.exports = { ensureOpsBatchSchema };
