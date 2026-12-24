const { Op } = require('sequelize');
const { PAYMENT_METHOD_LABELS } = require('./rentCollect');

const LABEL_BY_METHOD = Object.fromEntries(
  Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => [label, key]),
);

const parseLedgerRow = (row) => {
  const desc = String(row.description || '');
  const methodMatch = /\(([^)]+)\)/.exec(desc);
  const refMatch = / - Ref (.+)$/.exec(desc);
  const method = (methodMatch && LABEL_BY_METHOD[methodMatch[1]]) || 'cash';
  return {
    id: row.id,
    date: row.transaction_date,
    amount: Number(row.amount) || 0,
    method,
    reference: refMatch ? refMatch[1] : '',
  };
};

const filled = new Set();

/** One ledger row per old paid invoice that was stored only on the invoice. */
const backfillRentLedger = async (models) => {
  const key = models.sequelize?.config?.database || models.sequelize?.options?.database || 'master';
  if (filled.has(key)) return 0;
  const payments = await models.RentPayment.findAll({
    where: { paid_amount: { [Op.gt]: 0 } },
    attributes: ['id', 'hostel_id', 'paid_amount', 'paid_date', 'payment_method', 'payment_reference', 'month_year', 'collected_by'],
  });
  if (!payments.length) {
    filled.add(key);
    return 0;
  }
  const existing = await models.FinanceTransaction.findAll({
    where: {
      reference_type: 'rent_payment',
      reference_id: { [Op.in]: payments.map((row) => row.id) },
    },
    attributes: ['reference_id'],
  });
  const have = new Set(existing.map((row) => row.reference_id));
  const missing = payments.filter((row) => !have.has(row.id));
  if (missing.length) {
    const { PAYMENT_METHODS } = require('./rentCollect');
    await models.FinanceTransaction.bulkCreate(missing.map((row) => {
      const method = PAYMENT_METHODS.includes(row.payment_method) ? row.payment_method : 'cash';
      const ref = row.payment_reference ? String(row.payment_reference).trim() : '';
      return {
        hostel_id: row.hostel_id,
        type: 'income',
        category: 'rent',
        amount: Number(row.paid_amount) || 0,
        reference_id: row.id,
        reference_type: 'rent_payment',
        transaction_date: row.paid_date || new Date(),
        description: `Rent payment (${PAYMENT_METHOD_LABELS[method]}) - ${row.month_year || ''}${ref ? ` - Ref ${ref}` : ''}`,
        created_by: row.collected_by || null,
      };
    }));
  }
  filled.add(key);
  return missing.length;
};

const installmentsFor = async (models, paymentId) => {
  const rows = await models.FinanceTransaction.findAll({
    where: { reference_type: 'rent_payment', reference_id: paymentId, type: 'income' },
    order: [['transaction_date', 'ASC'], ['id', 'ASC']],
  });
  return rows.map(parseLedgerRow);
};

module.exports = { backfillRentLedger, installmentsFor, parseLedgerRow };
