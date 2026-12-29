/**
 * Profile rent change → current month's rent due, and split payment on collect.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { generateInvoiceNumber, generateReceiptNumber } = require('../helpers/token');

const fx = () => global.__erp;

describe('Rent profile sync and split collect', () => {
  let token;
  let tenant;
  let db;
  const today = dayjs();
  const joinDay = today.subtract(6, 'month');

  const invoiceFor = (date, extra = {}) => db.RentPayment.create({
    tenant_id: tenant.id,
    hostel_id: fx().hostel.id,
    amount: 6000,
    total_amount: 6000,
    paid_amount: 0,
    due_date: date.format('YYYY-MM-DD'),
    month_year: date.format('YYYY-MM'),
    status: 'pending',
    invoice_number: generateInvoiceNumber(),
    receipt_number: generateReceiptNumber(),
    notes: 'Monthly rent for test',
    ...extra,
  });

  const setRent = (monthly_rent) => request(app)
    .put(`/api/tenants/${tenant.id}`)
    .query({ hostelId: fx().hostel.id })
    .set(auth(token))
    .send({ monthly_rent });

  const collect = (id, body) => request(app).post(`/api/rent/${id}/collect`).set(auth(token)).send(body);

  beforeAll(async () => {
    db = require('../models');
    token = await login(fx().owner.email, PASSWORD);
  });

  beforeEach(async () => {
    tenant = fx().otherTenant;
    await db.RentPayment.destroy({ where: { tenant_id: tenant.id }, force: true });
    await tenant.reload();
    await tenant.update({ monthly_rent: 6000, move_in_date: joinDay.format('YYYY-MM-DD') });
  });

  afterAll(async () => {
    await db.RentPayment.destroy({ where: { tenant_id: tenant.id }, force: true });
  });

  test('updates only the current month, keeping the late fee and money received', async () => {
    const old = await invoiceFor(today.subtract(2, 'month'), { status: 'overdue' });
    const current = await invoiceFor(today, {
      penalty_amount: 100, total_amount: 6100, paid_amount: 2000, status: 'partial',
    });
    const res = await setRent(7000);
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/rent due is now ₹5,100/);
    await old.reload();
    await current.reload();
    expect(Number(old.total_amount)).toBe(6000);
    expect(Number(current.amount)).toBe(7000);
    expect(Number(current.total_amount)).toBe(7100);
    expect(Number(current.paid_amount)).toBe(2000);
    expect(current.status).toBe('partial');
  });

  test('leaves paid invoices and extra charges alone', async () => {
    const paid = await invoiceFor(today, { paid_amount: 6000, status: 'paid' });
    const extra = await invoiceFor(today.add(1, 'month'), { amount: 300, total_amount: 300, notes: 'Key replacement' });
    const res = await setRent(7000);
    expect(res.body.data.rent_updates).toEqual([]);
    await paid.reload();
    await extra.reload();
    expect(Number(paid.total_amount)).toBe(6000);
    expect(Number(extra.total_amount)).toBe(300);
  });

  test('saving an unchanged rent repairs an outdated due, but not a custom invoice', async () => {
    await tenant.update({ monthly_rent: 7900 });
    const old = await invoiceFor(today.subtract(2, 'month'), { amount: 7500, total_amount: 7500 });
    const stale = await invoiceFor(today, { amount: 7500, total_amount: 7500, status: 'overdue' });
    const custom = await invoiceFor(today.add(1, 'month'), { amount: 5000, total_amount: 5000, notes: 'Agreed amount' });

    const other = await request(app).put(`/api/tenants/${tenant.id}`).query({ hostelId: fx().hostel.id })
      .set(auth(token)).send({ occupation: 'Engineer' });
    expect(other.body.data.rent_updates).toEqual([]);

    const res = await setRent(7900);
    expect(res.body.message).toMatch(/rent due is now ₹7,900/);
    await Promise.all([old.reload(), stale.reload(), custom.reload()]);
    expect(Number(stale.total_amount)).toBe(7900);
    expect(Number(old.total_amount)).toBe(7500);
    expect(Number(custom.total_amount)).toBe(5000);
  });

  test('recalculates GST and the rent line', async () => {
    const current = await invoiceFor(today, {
      gst_rate: 18, taxable_amount: 6000, cgst_amount: 540, sgst_amount: 540, total_amount: 7080,
    });
    const line = await db.RentPaymentLine.create({
      rent_payment_id: current.id, category: 'rent', label: 'Room rent', amount: 6000, sort_order: 0,
    });
    await setRent(7000);
    await current.reload();
    await line.reload();
    expect(Number(current.total_amount)).toBe(8260);
    expect(Number(line.amount)).toBe(7000);
  });

  test('a rent below the paid amount closes the invoice, and correcting it reopens it', async () => {
    const current = await invoiceFor(today, { paid_amount: 2000, status: 'partial' });
    const low = await setRent(1500);
    expect(low.body.message).toMatch(/₹500 received extra/);
    await current.reload();
    expect(current.status).toBe('paid');
    await setRent(7000);
    await current.reload();
    expect(current.status).toBe('partial');
    expect(Number(current.total_amount)).toBe(7000);
  });

  test('split collect writes one ledger row per method', async () => {
    const current = await invoiceFor(today);
    const res = await collect(current.id, {
      payments: [
        { method: 'cash', amount: 2000 },
        { method: 'upi', amount: 4000, reference: 'SPLIT-UPI-1' },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('paid');
    expect(res.body.data.payment_method).toBe('upi');
    const { installmentsFor } = require('../services/rentLedger');
    const rows = await installmentsFor(db, current.id);
    expect(rows.map((r) => [r.method, r.amount])).toEqual([['cash', 2000], ['upi', 4000]]);
  });

  test('split collect rejects overpayment, repeated references and bad methods without saving', async () => {
    const current = await invoiceFor(today);
    const bad = [
      [{ method: 'cash', amount: 4000 }, { method: 'upi', amount: 4000 }],
      [{ method: 'upi', amount: 100, reference: 'X1' }, { method: 'upi', amount: 100, reference: 'x1' }],
      [{ method: 'cheque', amount: 100 }],
    ];
    for (const payments of bad) {
      expect((await collect(current.id, { payments })).status).toBe(400);
    }
    await current.reload();
    expect(Number(current.paid_amount)).toBe(0);
  });

  test('a split that fails midway saves nothing', async () => {
    const current = await invoiceFor(today, { payment_reference: 'OLD-1' });
    const res = await collect(current.id, {
      payments: [{ method: 'cash', amount: 1000 }, { method: 'upi', amount: 1000, reference: 'OLD-1' }],
    });
    expect(res.status).toBe(409);
    await current.reload();
    expect(Number(current.paid_amount)).toBe(0);
    expect(await db.FinanceTransaction.count({
      where: { reference_type: 'rent_payment', reference_id: current.id },
    })).toBe(0);
  });

  test('collect-stay accepts splits for the rent due', async () => {
    const current = await invoiceFor(today);
    const res = await request(app).post('/api/rent/collect-stay').set(auth(token)).send({
      hostel_id: fx().hostel.id,
      tenant_id: tenant.id,
      rent_due: {
        payment_id: current.id,
        payments: [{ method: 'cash', amount: 1000 }, { method: 'card', amount: 2000 }],
      },
    });
    expect(res.status).toBe(200);
    expect(Number(res.body.data.rent_payment.paid_amount)).toBe(3000);
    expect(res.body.data.rent_payment.status).toBe('partial');
  });

  test('old due and rent are paid together but stay separate invoices', async () => {
    const old = await invoiceFor(today.subtract(1, 'month'), { amount: 1000, total_amount: 1000, status: 'overdue' });
    const rent = await invoiceFor(today);
    const stay = (rent_due) => request(app).post('/api/rent/collect-stay').set(auth(token))
      .send({ hostel_id: fx().hostel.id, tenant_id: tenant.id, rent_due });

    const tooMuch = await stay({ payment_id: rent.id, payments: [{ method: 'cash', amount: 7000 }] });
    expect(tooMuch.status).toBe(400);
    const foreign = await stay({ payment_id: rent.id, old_payment_ids: [fx().pendingRent.id], payments: [{ method: 'cash', amount: 100 }] });
    expect(foreign.status).toBe(404);

    const res = await stay({
      payment_id: rent.id,
      old_payment_ids: [old.id],
      payments: [{ method: 'cash', amount: 3000 }, { method: 'upi', amount: 4000, reference: 'OLD-UPI' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.receipts.map((r) => [r.payment_id, r.kind, r.amount]))
      .toEqual([[old.id, 'old_due', 1000], [rent.id, 'rent', 6000]]);
    await Promise.all([old.reload(), rent.reload()]);
    expect([old.status, rent.status]).toEqual(['paid', 'paid']);
    const { installmentsFor } = require('../services/rentLedger');
    expect((await installmentsFor(db, old.id)).map((r) => [r.method, r.amount])).toEqual([['cash', 1000]]);
    expect((await installmentsFor(db, rent.id)).map((r) => [r.method, r.amount])).toEqual([['cash', 2000], ['upi', 4000]]);
  });

  test('an extra payment can be recorded in a month that already has rent', async () => {
    const rent = await invoiceFor(today);
    const res = await request(app).post('/api/rent/collect-stay').set(auth(token)).send({
      hostel_id: fx().hostel.id,
      tenant_id: tenant.id,
      rent_due: { payment_id: rent.id, payments: [{ method: 'cash', amount: 6000 }] },
      new_payment: { amount: 300, payment_method: 'upi', notes: 'Mess' },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.receipts.map((r) => [r.kind, r.amount])).toEqual([['rent', 6000], ['extra', 300]]);
    expect(res.body.data.new_payment.notes).toBe('extra_charge | Mess');

    const charge = await request(app).post('/api/rent/charges').set(auth(token))
      .send({ hostel_id: fx().hostel.id, tenant_id: tenant.id, amount: 200 });
    expect(charge.status).toBe(201);
    await expect(invoiceFor(today)).rejects.toThrow();
  });

  test('the migration widens an older month rule and keeps it for rent', async () => {
    const { ensureRentMonthSchema } = require('../database/migrate-rent-month');
    await invoiceFor(today);
    await db.sequelize.query(`ALTER TABLE rent_payments DROP INDEX uq_rent_tenant_month, DROP COLUMN open_month,
      ADD COLUMN open_month VARCHAR(7) GENERATED ALWAYS AS (IF(status = 'cancelled', NULL, month_year)) VIRTUAL,
      ADD UNIQUE INDEX uq_rent_tenant_month (tenant_id, open_month)`);
    await expect(invoiceFor(today, { notes: 'extra_charge | Mess' })).rejects.toThrow();
    const logs = [];
    await ensureRentMonthSchema(db.sequelize, (line) => logs.push(line));
    await ensureRentMonthSchema(db.sequelize, (line) => logs.push(line));
    expect(logs).toEqual(['rent_payments.open_month now allows extra charges']);
    await invoiceFor(today, { notes: 'extra_charge | Mess' });
    await expect(invoiceFor(today)).rejects.toThrow();
  });

  test('imported previous balances move to their own invoice, once', async () => {
    const { splitOldDues } = require('../services/oldDues');
    const mixed = await invoiceFor(today, { total_amount: 7000, status: 'overdue', notes: 'previous_balance=1000 | dec_balance=6000' });
    const partPaid = await invoiceFor(today.add(1, 'month'), { total_amount: 6500, paid_amount: 100, status: 'partial', notes: 'dec_balance=400' });
    const mine = (r) => [r.split, r.review].map((rows) => rows.filter((x) => x.tenant_id === tenant.id).length);

    expect(mine(await splitOldDues(db))).toEqual([1, 1]);
    await mixed.reload();
    expect(Number(mixed.total_amount)).toBe(7000);

    await splitOldDues(db, { apply: true });
    await Promise.all([mixed.reload(), partPaid.reload()]);
    expect(Number(mixed.total_amount)).toBe(6000);
    expect(Number(partPaid.total_amount)).toBe(6500);
    const old = await db.RentPayment.findOne({ where: { tenant_id: tenant.id, month_year: today.subtract(1, 'month').format('YYYY-MM') } });
    expect(Number(old.total_amount)).toBe(1000);
    expect([old.status, old.due_date]).toEqual(['overdue', mixed.due_date]);
    expect(mine(await splitOldDues(db, { apply: true }))).toEqual([0, 1]);

    await setRent(7000);
    await Promise.all([old.reload(), mixed.reload()]);
    expect(Number(old.total_amount)).toBe(1000);
    expect(Number(mixed.total_amount)).toBe(7000);
  });

  test('a part-paid rent with an old due splits, counting the money towards the rent first', async () => {
    const { splitOldDues } = require('../services/oldDues');
    const split = async (offset, paid_amount) => {
      const mixed = await invoiceFor(today.add(offset, 'month'), {
        amount: 9400, total_amount: 10900, paid_amount, status: 'partial', notes: 'previous_balance=1500 | dec_balance=9400',
      });
      const result = await splitOldDues(db, { apply: true });
      await mixed.reload();
      const old = await db.RentPayment.findByPk(result.split.find((row) => row.invoice_id === mixed.id).old_invoice_id);
      return [mixed.total_amount, mixed.status, old.total_amount, old.paid_amount, old.status]
        .map((v) => (Number.isNaN(Number(v)) ? v : Number(v)));
    };
    expect(await split(0, 5000)).toEqual([9400, 'partial', 1500, 0, 'pending']);
    expect(await split(3, 9400)).toEqual([9400, 'paid', 1500, 0, 'pending']);
    expect(await split(6, 9900)).toEqual([9900, 'paid', 1000, 0, 'pending']);
  });

  test('an unpaid old due stays listed this month as its own entry until it is paid', async () => {
    const rent = await invoiceFor(today, { amount: 9400, total_amount: 9400 });
    const old = await invoiceFor(today.subtract(1, 'month'), {
      amount: 1500, total_amount: 1500, status: 'overdue', notes: 'Old due carried from before',
    });
    const thisMonth = async () => {
      const res = await request(app).get('/api/rent').set(auth(token)).query({
        hostelId: fx().hostel.id, tenantId: tenant.id, limit: 50, dateField: 'due_date',
        from: today.startOf('month').format('YYYY-MM-DD'), to: today.endOf('month').format('YYYY-MM-DD'),
      });
      return res.body.data.map((row) => [row.id, Number(row.total_amount)]).sort((a, b) => a[0] - b[0]);
    };
    expect(await thisMonth()).toEqual([[rent.id, 9400], [old.id, 1500]]);

    const { applyCollection } = require('../services/rentCollect');
    await db.sequelize.transaction((transaction) => applyCollection({ paymentId: old.id, paidAmount: 1500, method: 'cash', transaction }));
    expect(await thisMonth()).toEqual([[rent.id, 9400]]);
  });

  test('branch database: due follows the profile and a later late fee keeps the new rent', async () => {
    const { provisionHostelDatabase } = require('../services/hostelDatabase');
    const hostel = await db.Hostel.create({
      owner_id: fx().owner.id, name: 'Rent Sync Branch', code: `RS${Date.now().toString(36)}`, status: 'active',
      address: 'Test Road', city: 'Hyderabad', state: 'Telangana', pincode: '500001', contact_phone: '9876543210',
    });
    let provisioned;
    try {
      provisioned = await provisionHostelDatabase(hostel);
    } catch (err) {
      // CI's database user cannot create databases; same skip as TC-E-14.
      if (!/access denied/i.test(err.message)) throw err;
      console.warn(`Branch rent sync skipped: ${err.message}`);
      return;
    }
    const { databaseName, models } = provisioned;
    global.__erpIsolatedDb = databaseName;
    await hostel.update({ database_name: databaseName });
    await models.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
    const due = dayjs().subtract(6, 'day');
    const fields = { user_id: fx().otherTenant.user_id, hostel_id: hostel.id, full_name: 'Branch Resident', monthly_rent: 6000, status: 'active', move_in_date: due.subtract(3, 'month').format('YYYY-MM-DD') };
    const branchTenant = await models.Tenant.create(fields);
    const invoice = await models.RentPayment.create({
      tenant_id: branchTenant.id, hostel_id: hostel.id, amount: 6000, total_amount: 6000, paid_amount: 0,
      due_date: due.format('YYYY-MM-DD'), month_year: due.format('YYYY-MM'), status: 'pending',
      invoice_number: generateInvoiceNumber(), receipt_number: generateReceiptNumber(), notes: 'Monthly rent for test',
    });
    // Same id in the master line table belongs to an unrelated invoice.
    await db.sequelize.query('SET FOREIGN_KEY_CHECKS = 0');
    await db.RentPaymentLine.create({ rent_payment_id: invoice.id, category: 'rent', label: 'Room rent', amount: 6000 });

    const res = await request(app).put(`/api/tenants/${branchTenant.id}`).query({ hostelId: hostel.id })
      .set(auth(token)).send({ monthly_rent: 7000 });
    expect(res.status).toBe(200);
    await invoice.reload();
    expect(Number(invoice.total_amount)).toBe(7000);

    await models.Setting.create({ hostel_id: hostel.id, group: 'general', key: 'late_fee_percent', value: '10', type: 'number' });
    await require('../services/rentCycle').applyLateFeesForDatabase(models);
    await invoice.reload();
    expect(Number(invoice.penalty_amount)).toBe(700);
    expect(Number(invoice.total_amount)).toBe(7700);

    const paid = await request(app).post(`/api/rent/${invoice.id}/collect`).query({ hostelId: hostel.id })
      .set(auth(token)).send({ payments: [{ method: 'cash', amount: 3000 }, { method: 'upi', amount: 4700 }] });
    expect(paid.status).toBe(200);
    expect(paid.body.data.status).toBe('paid');
  });
});
