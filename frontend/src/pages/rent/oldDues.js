import dayjs from 'dayjs';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const balanceOf = (row) => Math.max(0, round2(Number(row?.total_amount || 0) - Number(row?.paid_amount || 0)));

export const monthLabel = (row) => (row?.month_year
  ? dayjs(`${row.month_year}-01`).format('MMM YYYY')
  : (row?.invoice_number || `Invoice #${row?.id}`));

/** Balance brought forward from an imported ledger; its month only means "before the current one". */
export const isCarriedDue = (row) => /^\s*old due/i.test(String(row?.notes || ''));

/** What an extra charge was for ("Mess"), or '' when the row is rent. */
export const extraChargeLabel = (row) => {
  const match = /^\s*extra_charge\s*\|?\s*([^|\n]*)/i.exec(String(row?.notes || ''));
  return match ? match[1].trim() || 'Additional charge' : '';
};

export const invoiceName = (row) => {
  if (isCarriedDue(row)) return 'Old due (previous balance)';
  const extra = extraChargeLabel(row);
  return extra ? `${monthLabel(row)} · ${extra}` : monthLabel(row);
};

const WAIVED = /Waived ₹([\d.]+): (.+)/;

/** The unpaid part was given up when the tenant left. */
export const isWaived = (row) => WAIVED.test(String(row?.notes || ''));

export const waivedNote = (row) => {
  const [, amount, reason] = WAIVED.exec(String(row?.notes || '')) || [];
  return amount ? `₹${Number(amount).toLocaleString('en-IN')}: ${reason}` : '';
};

export const oldDueLabel = (row) => (isCarriedDue(row) ? invoiceName(row) : `Old due · ${invoiceName(row)}`);

/** Unpaid from before this month: a carried balance, or an earlier month's rent. */
export const isOldDue = (row) => isCarriedDue(row)
  || String(row?.month_year || '9999') < dayjs().format('YYYY-MM');

const byMonth = (a, b) => String(a.month_year || '').localeCompare(String(b.month_year || ''))
  || String(a.due_date || '').localeCompare(String(b.due_date || ''))
  || Number(a.id) - Number(b.id);

export const openInvoicesOf = (rows) => (rows || [])
  .filter((row) => row.status && !['paid', 'cancelled'].includes(row.status) && balanceOf(row) > 0)
  .sort(byMonth);

/** The latest unpaid month that has started; an invoice raised early for next month is not picked. */
export const currentInvoiceOf = (openInvoices) => {
  const started = openInvoices.filter((row) => String(row.month_year || '') <= dayjs().format('YYYY-MM'));
  const latest = started[started.length - 1];
  if (!latest) return openInvoices[0] || null;
  const sameMonth = started.filter((row) => row.month_year === latest.month_year);
  return sameMonth.find((row) => !extraChargeLabel(row)) || sameMonth[0];
};

export const oldDuesFor = (openInvoices, selected) => (selected
  ? openInvoices.filter((row) => String(row.month_year || '') < String(selected.month_year || ''))
  : []);

export const sumBalances = (rows) => round2(rows.reduce((sum, row) => sum + balanceOf(row), 0));

/** Mirrors the server: old dues are cleared first, then the selected rent. */
export const allocate = (total, oldDues, selected) => {
  let left = round2(total);
  return [...oldDues, selected].filter(Boolean).map((row) => {
    const amount = Math.min(left, balanceOf(row));
    left = round2(left - amount);
    return { row, amount: round2(amount), old: row !== selected };
  });
};
