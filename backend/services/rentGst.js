/**
 * BIC-052 — GST break-up on rent invoices. IRN is not invented; NIC creds are required for e-invoice.
 * shortcut: intra-state CGST+SGST only, IGST when a hostel serves another state.
 */
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const RATES = new Set([0, 5, 12, 18]);

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const normalizeGstin = (value) => {
  const gstin = String(value || '').trim().toUpperCase();
  if (!gstin) return null;
  if (!GSTIN_RE.test(gstin)) httpError(422, 'GSTIN format is invalid');
  return gstin;
};

const normalizeRate = (value) => {
  const rate = round2(value);
  if (!RATES.has(rate)) httpError(422, 'GST rate must be 0, 5, 12, or 18');
  return rate;
};

/** Snapshot tax onto an invoice from its hostel. No GSTIN → zero tax, never a placeholder GSTIN. */
const applyToInvoice = async (payment, { transaction } = {}) => {
  const { Hostel, RentPaymentLine, sequelize } = require('../models');
  // GST settings and line items live in the master DB. A branch invoice has its own ids and its own
  // transaction, so neither may be used against those tables.
  const isBranch = payment.sequelize !== sequelize;
  const hostel = await Hostel.findByPk(payment.hostel_id, isBranch ? {} : { transaction });
  const gstin = hostel?.gstin && GSTIN_RE.test(String(hostel.gstin).toUpperCase())
    ? String(hostel.gstin).toUpperCase()
    : null;
  const rate = gstin ? round2(hostel.gst_rate) : 0;

  const lines = isBranch ? [] : await RentPaymentLine.findAll({
    where: { rent_payment_id: payment.id },
    transaction,
  });
  const taxable = lines.length
    ? round2(lines.reduce((sum, row) => sum + Number(row.amount || 0), 0))
    : round2(payment.amount);

  const tax = rate > 0 ? round2(taxable * rate / 100) : 0;
  const cgst = round2(tax / 2);
  const sgst = round2(tax - cgst);
  const total = round2(
    taxable
    + cgst + sgst
    + (Number(payment.penalty_amount) || 0)
    + (Number(payment.advance_amount) || 0)
    + (Number(payment.deposit_amount) || 0)
    + (Number(payment.extension_charge) || 0)
    - (Number(payment.discount_amount) || 0)
  );

  await payment.update({
    gstin_snapshot: gstin,
    gst_rate: rate,
    taxable_amount: taxable,
    cgst_amount: cgst,
    sgst_amount: sgst,
    total_amount: Math.max(0, total),
  }, { transaction });
  return payment;
};

module.exports = { GSTIN_RE, normalizeGstin, normalizeRate, applyToInvoice };
