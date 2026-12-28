/**
 * Single ledger write for staff collect and tenant gateway capture.
 * Never create a second rent table — both paths update rent_payments + finance_transactions.
 */
const dayjs = require('dayjs');
const masterModels = require('../models');

const PAYMENT_METHODS = ['cash', 'upi', 'card', 'bank', 'online'];
const PAYMENT_METHOD_LABELS = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank: 'Bank Transfer',
  online: 'Online',
};
const UNPAID_STATUSES = ['pending', 'partial', 'overdue'];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Marks a charge that sits beside the month's rent; uq_rent_tenant_month exempts this prefix. */
const extraChargeNote = (text) => {
  const label = String(text || '').replace(/^\s*extra_charge\s*\|?\s*/i, '').trim() || 'Additional charge';
  return `extra_charge | ${label}`.slice(0, 500);
};

const remainingOf = (payment) => round2(
  (Number(payment.total_amount) || 0) - (Number(payment.paid_amount) || 0)
);

const mapGatewayMethod = (raw) => {
  const v = String(raw || '').toLowerCase();
  if (v === 'upi') return 'upi';
  if (v === 'card') return 'card';
  if (v === 'netbanking' || v === 'wallet' || v === 'emi' || v === 'online') return 'online';
  return 'online';
};

/**
 * @returns {{ payment, duplicate: boolean, alreadyPaid: boolean }}
 */
const applyCollection = async ({
  paymentId,
  paidAmount,
  method,
  reference,
  collectedBy,
  paidDate,
  transaction,
  models,
}) => {
  const db = models || masterModels;
  const payment = await db.RentPayment.findByPk(paymentId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!payment) {
    const err = new Error('Payment not found');
    err.statusCode = 404;
    throw err;
  }

  const ref = reference ? String(reference).trim() : '';
  if (ref && payment.payment_reference === ref) {
    return { payment, duplicate: true, alreadyPaid: remainingOf(payment) <= 0.009 };
  }

  const remaining = remainingOf(payment);
  if (remaining <= 0.009) {
    return { payment, duplicate: false, alreadyPaid: true };
  }

  const amount = round2(paidAmount);
  if (!(amount > 0)) {
    const err = new Error('Amount must be greater than 0');
    err.statusCode = 400;
    throw err;
  }
  if (amount - remaining > 0.009) {
    const err = new Error('Amount exceeds the balance due on this invoice');
    err.statusCode = 400;
    throw err;
  }

  const newPaidTotal = round2(Number(payment.paid_amount) + amount);
  const totalAmount = Number(payment.total_amount);
  const resolvedMethod = PAYMENT_METHODS.includes(method) ? method : 'cash';
  const date = paidDate || dayjs().format('YYYY-MM-DD');

  let status = 'partial';
  if (newPaidTotal + 0.009 >= totalAmount) status = 'paid';
  else if (newPaidTotal === 0) status = 'pending';

  await payment.update({
    paid_amount: newPaidTotal,
    paid_date: date,
    payment_method: resolvedMethod,
    payment_reference: ref || payment.payment_reference || null,
    status,
    collected_by: collectedBy || payment.collected_by,
  }, { transaction });

  await db.FinanceTransaction.create({
    hostel_id: payment.hostel_id,
    type: 'income',
    category: 'rent',
    amount,
    reference_id: payment.id,
    reference_type: 'rent_payment',
    transaction_date: date,
    description: `Rent payment (${PAYMENT_METHOD_LABELS[resolvedMethod]}) - ${payment.month_year}${ref ? ` - Ref ${ref}` : ''}`,
    created_by: collectedBy || null,
  }, { transaction });

  await payment.reload({ transaction });
  return { payment, duplicate: false, alreadyPaid: false };
};

const badRequest = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const MAX_SPLITS = 5;

/** Validated split rows, or null when the caller sent a plain single payment. */
const normalizeSplits = (raw) => {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || !raw.length) throw badRequest('Add at least one payment');
  if (raw.length > MAX_SPLITS) throw badRequest(`A payment can be split at most ${MAX_SPLITS} ways`);
  const seen = new Set();
  return raw.map((row) => {
    const amount = round2(row?.amount);
    if (!(amount > 0)) throw badRequest('Each split amount must be greater than 0');
    if (!PAYMENT_METHODS.includes(row.method)) throw badRequest('Choose a valid payment method for each split');
    const reference = String(row.reference || '').trim();
    const key = reference.toLowerCase();
    if (key && seen.has(key)) throw badRequest('Each split needs its own reference number');
    if (key) seen.add(key);
    return { method: row.method, amount, reference };
  });
};

const sumSplits = (splits) => round2(splits.reduce((sum, row) => sum + row.amount, 0));

/** Record every split as its own ledger row. The caller's transaction makes it all-or-nothing. */
const applySplitCollection = async ({ splits, ...common }) => {
  let result = null;
  for (const split of splits) {
    result = await applyCollection({
      ...common,
      paidAmount: split.amount,
      method: split.method,
      reference: split.reference,
    });
    if (splits.length > 1 && (result.duplicate || result.alreadyPaid)) {
      throw badRequest(result.duplicate
        ? `Reference ${split.reference} is already recorded on this invoice`
        : 'Invoice is already paid', 409);
    }
  }
  if (splits.length > 1) {
    const primary = [...splits].sort((a, b) => b.amount - a.amount)[0];
    await result.payment.update({
      payment_method: primary.method,
      payment_reference: splits.map((row) => row.reference).filter(Boolean).join(', ').slice(0, 255) || null,
    }, { transaction: common.transaction });
  }
  return result;
};

/**
 * Pay several invoices from one collection, filling them in the order given. Each invoice keeps its
 * own ledger rows and receipt; a payment that spans two invoices is recorded in part on each.
 * @param targets [{ id, remaining }]
 * @returns [{ payment, amount }] for the invoices that received money
 */
const collectAcrossInvoices = async ({ targets, splits, ...common }) => {
  const pool = splits.map((row) => ({ ...row }));
  const results = [];
  for (const target of targets) {
    let need = round2(target.remaining);
    const slices = [];
    for (const row of pool) {
      const take = round2(Math.min(need, row.amount));
      if (!(take > 0)) continue;
      slices.push({ ...row, amount: take });
      row.amount = round2(row.amount - take);
      need = round2(need - take);
    }
    if (!slices.length) continue;
    const result = await applySplitCollection({ ...common, paymentId: target.id, splits: slices });
    if (result.duplicate || result.alreadyPaid) {
      throw badRequest('One of these payments is already recorded. Refresh and try again.', 409);
    }
    results.push({ payment: result.payment, amount: sumSplits(slices) });
  }
  return results;
};

module.exports = {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  UNPAID_STATUSES,
  round2,
  remainingOf,
  mapGatewayMethod,
  applyCollection,
  normalizeSplits,
  sumSplits,
  applySplitCollection,
  collectAcrossInvoices,
  extraChargeNote,
};
