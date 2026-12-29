/**
 * An unpaid month stays as its own due when the next month's rent is raised.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { generateForDatabase } = require('../services/rentCycle');
const { generateInvoiceNumber, generateReceiptNumber } = require('../helpers/token');

test('old balance, unpaid November and new December rent stay three separate dues', async () => {
  const db = require('../models');
  const { owner, hostel, otherTenant: tenant } = global.__erp;
  await db.RentPayment.destroy({ where: { tenant_id: tenant.id }, force: true });
  await tenant.update({
    status: 'active', monthly_rent: 7000, move_in_date: '2026-06-05', rent_due_day: 5, next_rent_due_date: '2026-11-05',
  });
  await db.RentPayment.create({
    tenant_id: tenant.id, hostel_id: hostel.id, amount: 2000, total_amount: 2000, paid_amount: 0,
    due_date: '2026-10-05', month_year: '2026-10', status: 'overdue', notes: 'Old due carried from before Nov 2026',
    invoice_number: generateInvoiceNumber(), receipt_number: generateReceiptNumber(),
  });
  const dues = async () => (await db.RentPayment.findAll({
    where: { tenant_id: tenant.id }, order: [['month_year', 'ASC']],
  })).map((row) => [row.month_year, Number(row.total_amount), Number(row.paid_amount)]);

  await generateForDatabase(db, dayjs('2026-11-05'));
  await tenant.reload();
  await generateForDatabase(db, dayjs('2026-12-05'));
  expect(await dues()).toEqual([['2026-10', 2000, 0], ['2026-11', 7000, 0], ['2026-12', 7000, 0]]);

  const token = await login(owner.email, PASSWORD);
  const rows = await db.RentPayment.findAll({ where: { tenant_id: tenant.id }, order: [['month_year', 'ASC']] });
  const res = await request(app).post('/api/rent/collect-stay').set(auth(token)).send({
    hostel_id: hostel.id,
    tenant_id: tenant.id,
    rent_due: {
      payment_id: rows[2].id,
      old_payment_ids: [rows[0].id, rows[1].id],
      payments: [{ method: 'cash', amount: 16000 }],
    },
  });
  expect(res.status).toBe(200);
  expect(res.body.data.receipts.map((r) => [r.kind, r.month_year, r.amount]))
    .toEqual([['old_due', '2026-10', 2000], ['old_due', '2026-11', 7000], ['rent', '2026-12', 7000]]);
  expect(await dues()).toEqual([['2026-10', 2000, 2000], ['2026-11', 7000, 7000], ['2026-12', 7000, 7000]]);
});
