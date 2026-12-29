/**
 * Imported stays carried the earlier balance inside the current month's total
 * (`previous_balance=N` in notes, total = rent + N). Move it onto its own invoice so the old due and
 * the month's rent are collected, receipted and listed separately.
 */
const dayjs = require('dayjs');
const { generateInvoiceNumber, generateReceiptNumber } = require('../helpers/token');
const { UNPAID_STATUSES, round2 } = require('./rentCollect');

const OLD_DUE_NOTE = 'Old due';

/** A due from before the current month: a carried balance, or an earlier month's unpaid rent. */
const isOldDue = (invoice, today = dayjs()) => /^\s*old due/i.test(String(invoice?.notes || ''))
  || String(invoice?.month_year || '9999') < dayjs(today).format('YYYY-MM');

/** What the invoice is for, in words a tenant understands. */
const dueName = (invoice) => {
  if (/^\s*old due/i.test(String(invoice?.notes || ''))) return 'Old due';
  return invoice?.month_year ? dayjs(`${invoice.month_year}-01`).format('MMM YYYY') : 'this month';
};

/** { oldDue } when the split is certain, { review } when a person must decide, null when nothing is carried. */
const planSplit = (invoice) => {
  const carried = round2(/previous_balance=([\d.]+)/i.exec(String(invoice.notes || ''))?.[1]);
  const other = ['penalty_amount', 'extension_charge', 'deposit_amount', 'advance_amount', 'cgst_amount', 'sgst_amount']
    .reduce((sum, key) => sum + (Number(invoice[key]) || 0), 0) - (Number(invoice.discount_amount) || 0);
  const extra = round2(Number(invoice.total_amount) - Number(invoice.amount) - other);
  if (extra <= 0) return null;
  if (!(carried > 0)) return { review: 'not marked as a previous balance (may be an unpaid advance)', extra };
  if (Math.abs(carried - extra) > 0.009) return { review: 'extra amount does not match previous_balance', extra };
  // Money already received counts towards the rent first; anything above the rent reduced the old due.
  const rentTotal = Math.max(round2(Number(invoice.total_amount) - extra), round2(invoice.paid_amount));
  const oldDue = round2(Number(invoice.total_amount) - rentTotal);
  if (!(oldDue > 0)) return null;
  return { oldDue, rentTotal };
};

const splitOldDues = async (db, { hostelId, apply = false } = {}) => {
  const result = { split: [], review: [] };
  await db.sequelize.transaction(async (transaction) => {
    const invoices = await db.RentPayment.findAll({
      where: { status: UNPAID_STATUSES, ...(hostelId ? { hostel_id: hostelId } : {}) },
      order: [['id', 'ASC']],
      transaction,
      ...(apply ? { lock: transaction.LOCK.UPDATE } : {}),
    });
    for (const invoice of invoices) {
      const plan = planSplit(invoice);
      if (!plan) continue;
      const row = { invoice_id: invoice.id, tenant_id: invoice.tenant_id, month_year: invoice.month_year, rent: Number(invoice.amount), total: Number(invoice.total_amount), paid: Number(invoice.paid_amount) };
      if (plan.review) {
        result.review.push({ ...row, extra: plan.extra, reason: plan.review });
        continue;
      }
      const oldMonth = dayjs(`${invoice.month_year}-01`).subtract(1, 'month').format('YYYY-MM');
      const taken = await db.RentPayment.count({
        where: { tenant_id: invoice.tenant_id, month_year: oldMonth }, transaction,
      });
      if (taken) {
        result.review.push({ ...row, extra: plan.oldDue, reason: `an invoice for ${oldMonth} already exists` });
        continue;
      }
      if (apply) {
        const old = await db.RentPayment.create({
          tenant_id: invoice.tenant_id,
          hostel_id: invoice.hostel_id,
          room_id: invoice.room_id,
          amount: plan.oldDue,
          total_amount: plan.oldDue,
          paid_amount: 0,
          // Same due date, so gate access and the grace period stay exactly as they were.
          due_date: invoice.due_date,
          month_year: oldMonth,
          status: invoice.status === 'partial' ? 'pending' : invoice.status,
          late_fee_waived: true,
          invoice_number: generateInvoiceNumber(),
          receipt_number: generateReceiptNumber(),
          notes: `${OLD_DUE_NOTE} carried from before ${dayjs(`${invoice.month_year}-01`).format('MMM YYYY')} (moved from ${invoice.invoice_number || `invoice ${invoice.id}`})`,
        }, { transaction });
        await invoice.update({
          total_amount: plan.rentTotal,
          ...(Number(invoice.paid_amount) + 0.009 >= plan.rentTotal ? { status: 'paid' } : {}),
          notes: `${invoice.notes}\nPrevious balance ₹${plan.oldDue.toFixed(2)} moved to ${old.invoice_number}`,
        }, { transaction });
        row.old_invoice_id = old.id;
      }
      result.split.push({ ...row, old_due: plan.oldDue });
    }
  });
  return result;
};

module.exports = { planSplit, splitOldDues, isOldDue, dueName, OLD_DUE_NOTE };
