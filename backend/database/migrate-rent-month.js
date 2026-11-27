/**
 * One open invoice per resident per month, and a flag so a waived late fee stays waived.
 * open_month is NULL once the invoice is cancelled, so a replacement for that month is allowed.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const MONTH_SQL = `
  ALTER TABLE rent_payments
  ADD COLUMN open_month VARCHAR(7)
  GENERATED ALWAYS AS (IF(status = 'cancelled', NULL, month_year)) VIRTUAL
`;

const isDuplicate = (err) => {
  const msg = `${err?.message || ''} ${err?.original?.sqlMessage || ''}`;
  return err?.original?.code === 'ER_DUP_FIELDNAME'
    || err?.original?.code === 'ER_DUP_KEYNAME'
    || /duplicate (column|key name)/i.test(msg);
};

const tableColumns = async (db, table) => {
  try {
    return await db.getQueryInterface().describeTable(table);
  } catch {
    return null;
  }
};

const ensureRentMonthSchema = async (db = sequelize, log = console.log) => {
  const cols = await tableColumns(db, 'rent_payments');
  if (!cols) return;

  if (!cols.late_fee_waived) {
    await db.query(
      'ALTER TABLE rent_payments ADD COLUMN late_fee_waived TINYINT(1) NOT NULL DEFAULT 0'
    );
    log('rent_payments.late_fee_waived');
  }

  if (!cols.open_month) {
    try {
      await db.query(MONTH_SQL);
      log('rent_payments.open_month generated');
    } catch (err) {
      if (!isDuplicate(err)) throw err;
    }
  }

  const [indexes] = await db.query('SHOW INDEX FROM rent_payments');
  const names = (indexes || []).map((row) => String(row.Key_name || ''));
  if (names.includes('uq_rent_tenant_month')) return;
  try {
    await db.query(
      'CREATE UNIQUE INDEX uq_rent_tenant_month ON rent_payments (tenant_id, open_month)'
    );
    log('uq_rent_tenant_month');
  } catch (err) {
    if (isDuplicate(err)) return;
    throw err;
  }
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureRentMonthSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureRentMonthSchema };
