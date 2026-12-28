/**
 * When staff change a resident's monthly rent, carry it onto the rent invoice for the current
 * billing cycle (and any already raised for the next one). Older unpaid months stay as billed.
 */
const { Op } = require('sequelize');
const dayjs = require('dayjs');
const { nextCycleAfter, billingDayOf } = require('./rentCycle');
const { UNPAID_STATUSES, round2 } = require('./rentCollect');

const EXTRA_NOTE = /^\s*(extra_charge|additional charge|stay extended|old due)/i;
const CYCLE_NOTE = /^\s*monthly rent for/i;

/** Extra charges share this table, so only touch rows we can tell are the monthly rent. */
const isRentInvoice = (invoice, oldRent) => {
  const notes = String(invoice.notes || '');
  if (EXTRA_NOTE.test(notes)) return false;
  return CYCLE_NOTE.test(notes) || Math.abs(Number(invoice.amount) - oldRent) < 0.01;
};

const isCurrentOrLater = (invoice, day, today) => {
  if (invoice.month_year >= today.format('YYYY-MM')) return true;
  const start = invoice.original_due_date || invoice.due_date;
  return nextCycleAfter(start, day || dayjs(start).date()).isAfter(today);
};

const isOverpaid = (invoice) => Number(invoice.paid_amount) - Number(invoice.total_amount) > 0.009;

const applyRentToInvoice = async (db, invoice, newRent, transaction) => {
  const oldRent = round2(invoice.amount);
  const delta = round2(newRent - oldRent);
  const patch = { amount: newRent };

  // Move the total by the difference so late fees, discounts, deposits and add-ons are untouched.
  let taxDelta = 0;
  const oldTaxable = round2(invoice.taxable_amount);
  if (oldTaxable > 0) {
    const taxable = Math.max(0, round2(oldTaxable + delta));
    const tax = round2((taxable * (Number(invoice.gst_rate) || 0)) / 100);
    const cgst = round2(tax / 2);
    const sgst = round2(tax - cgst);
    taxDelta = round2(tax - Number(invoice.cgst_amount || 0) - Number(invoice.sgst_amount || 0));
    Object.assign(patch, { taxable_amount: taxable, cgst_amount: cgst, sgst_amount: sgst });
  }
  const total = Math.max(0, round2(Number(invoice.total_amount) + delta + taxDelta));
  const paid = round2(invoice.paid_amount);
  patch.total_amount = total;
  if (paid > 0 && paid + 0.009 >= total) patch.status = 'paid';
  else if (invoice.status === 'paid') patch.status = 'partial';

  const line = `[${dayjs().format('DD MMM YYYY')}] Monthly rent changed from ₹${oldRent.toFixed(2)} to ₹${newRent.toFixed(2)} in the resident profile`;
  patch.notes = [invoice.notes, line].filter(Boolean).join('\n');
  await invoice.update(patch, { transaction });

  // Line items are a master-database table; branch invoices do not use them.
  if (db.RentPaymentLine) {
    const rentLine = await db.RentPaymentLine.findOne({
      where: { rent_payment_id: invoice.id, category: 'rent' },
      order: [['sort_order', 'ASC'], ['id', 'ASC']],
      transaction,
    });
    if (rentLine) await rentLine.update({ amount: newRent }, { transaction });
  }

  return {
    id: invoice.id,
    month_year: invoice.month_year,
    total_amount: total,
    paid_amount: paid,
    balance: Math.max(0, round2(total - paid)),
    excess_paid: Math.max(0, round2(paid - total)),
    status: invoice.status,
  };
};

const syncRentFromProfile = async ({ db, tenant, previousRent, transaction, today = dayjs() }) => {
  const oldRent = round2(previousRent);
  const newRent = round2(tenant.monthly_rent);
  if (!(newRent > 0)) return [];
  // Saving an unchanged rent still repairs a due left behind by an earlier rent change, but only on
  // system-raised monthly invoices. Their amount always came from the profile rent.
  const rentChanged = Math.abs(newRent - oldRent) >= 0.01;

  const now = dayjs(today).startOf('day');
  const day = billingDayOf(tenant);
  const invoices = await db.RentPayment.findAll({
    // Overpaid rows are included so that correcting a mistyped low rent reopens the invoice.
    where: { tenant_id: tenant.id, status: { [Op.in]: [...UNPAID_STATUSES, 'paid'] } },
    order: [['due_date', 'ASC'], ['id', 'ASC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  const updated = [];
  for (const invoice of invoices) {
    if (invoice.status === 'paid' && !isOverpaid(invoice)) continue;
    const matches = rentChanged ? isRentInvoice(invoice, oldRent) : CYCLE_NOTE.test(String(invoice.notes || ''));
    if (!matches || !isCurrentOrLater(invoice, day, now)) continue;
    if (Math.abs(Number(invoice.amount) - newRent) < 0.01) continue;
    updated.push(await applyRentToInvoice(db, invoice, newRent, transaction));
  }
  return updated;
};

const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

const syncMessage = (updated) => updated.map((row) => {
  const month = dayjs(`${row.month_year}-01`).format('MMM YYYY');
  return row.excess_paid > 0
    ? `${month} rent is now fully paid, with ${rupees(row.excess_paid)} received extra`
    : `${month} rent due is now ${rupees(row.balance)}`;
}).join('. ');

module.exports = { syncRentFromProfile, syncMessage };
