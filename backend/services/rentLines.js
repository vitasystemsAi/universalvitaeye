/**
 * BIC-051 — split rent invoice into line items. Collect still pays the total.
 */
const CATEGORIES = new Set(['rent', 'food', 'electricity', 'wifi', 'other']);
const LABELS = {
  rent: 'Room rent',
  food: 'Food / mess',
  electricity: 'Electricity',
  wifi: 'WiFi',
  other: 'Other',
};

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const normalizeLines = (raw) => {
  if (!Array.isArray(raw) || !raw.length) return null;
  const lines = raw.map((row, index) => {
    const category = String(row.category || 'other').toLowerCase();
    if (!CATEGORIES.has(category)) httpError(422, `Unknown line category: ${category}`);
    const amount = round2(row.amount);
    if (amount < 0) httpError(422, 'Line amount cannot be negative');
    const label = String(row.label || LABELS[category] || category).trim().slice(0, 120);
    return {
      category,
      label: label || LABELS[category],
      amount,
      sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : index,
    };
  }).filter((row) => row.amount > 0 || row.category === 'rent');
  if (!lines.length) httpError(422, 'At least one line item is required');
  return lines;
};

const sumLines = (lines) => round2(lines.reduce((s, row) => s + Number(row.amount || 0), 0));

const defaultLinesForRent = (rentAmount) => ([{
  category: 'rent',
  label: LABELS.rent,
  amount: round2(rentAmount),
  sort_order: 0,
}]);

const replaceLines = async (payment, lines, { transaction } = {}) => {
  const { RentPaymentLine } = require('../models');
  await RentPaymentLine.destroy({
    where: { rent_payment_id: payment.id },
    force: true,
    transaction,
  });
  const created = [];
  for (const row of lines) {
    created.push(await RentPaymentLine.create({
      rent_payment_id: payment.id,
      ...row,
    }, { transaction }));
  }
  return created;
};

const syncTotalsFromLines = async (payment, lines, { transaction } = {}) => {
  const rentLine = lines.find((row) => row.category === 'rent');
  const amount = rentLine ? round2(rentLine.amount) : sumLines(lines);
  const extras = sumLines(lines.filter((row) => row.category !== 'rent'));
  const penalty = round2(payment.penalty_amount);
  const discount = round2(payment.discount_amount);
  const advance = round2(payment.advance_amount);
  const deposit = round2(payment.deposit_amount);
  const total = round2(amount + extras + penalty + advance + deposit - discount);
  await payment.update({
    amount,
    total_amount: total,
  }, { transaction });
  await payment.reload({ transaction });
  await require('./rentGst').applyToInvoice(payment, { transaction });
  return payment;
};

const setLines = async (payment, rawLines, { transaction } = {}) => {
  const lines = normalizeLines(rawLines) || defaultLinesForRent(payment.amount || payment.total_amount);
  await replaceLines(payment, lines, { transaction });
  await syncTotalsFromLines(payment, lines, { transaction });
  return listFor(payment.id, { transaction });
};

const ensureDefaultLine = async (payment, { transaction } = {}) => {
  const { RentPaymentLine } = require('../models');
  const count = await RentPaymentLine.count({
    where: { rent_payment_id: payment.id },
    transaction,
  });
  if (count) return listFor(payment.id, { transaction });
  return setLines(payment, defaultLinesForRent(payment.amount || payment.total_amount), { transaction });
};

const listFor = async (paymentId, { transaction } = {}) => {
  const { RentPaymentLine } = require('../models');
  const rows = await RentPaymentLine.findAll({
    where: { rent_payment_id: paymentId },
    order: [['sort_order', 'ASC'], ['id', 'ASC']],
    transaction,
  });
  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    label: row.label,
    amount: Number(row.amount),
    sort_order: row.sort_order,
  }));
};

module.exports = {
  CATEGORIES,
  LABELS,
  normalizeLines,
  sumLines,
  defaultLinesForRent,
  setLines,
  ensureDefaultLine,
  listFor,
  replaceLines,
  syncTotalsFromLines,
};
