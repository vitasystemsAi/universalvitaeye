/**
 * BIC-056 partial pay, BIC-057 bill scan, BIC-058 budget, BIC-059 coupon,
 * BIC-064 parts, BIC-065 vendors, BIC-066 work-order approval.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { generateReceiptNumber, generateInvoiceNumber } = require('../helpers/token');

const fx = () => global.__erp;

describe('BIC-056 to BIC-066 ops', () => {
  let ownerToken;
  let tenantToken;

  beforeAll(async () => {
    const { ensureOpsBatchSchema } = require('../database/migrate-ops-batch');
    await ensureOpsBatchSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
  });

  test('BIC-056 second installment must clear the balance', async () => {
    const invoice = await require('../models').RentPayment.create({
      tenant_id: fx().tenant.id,
      hostel_id: fx().hostel.id,
      amount: 8000,
      total_amount: 8000,
      paid_amount: 0,
      due_date: dayjs().format('YYYY-MM-DD'),
      status: 'pending',
      receipt_number: generateReceiptNumber(),
      invoice_number: generateInvoiceNumber(),
      month_year: '2099-03',
    });
    const first = await request(app).post(`/api/rent/${invoice.id}/pay`).set(auth(tenantToken)).send({ amount: 3000 });
    expect(first.status).toBe(200);
    expect(first.body.data.amount).toBe(3000);
    const paid = await request(app).post(`/api/rent/${invoice.id}/pay/confirm`).set(auth(tenantToken))
      .send({ gateway_order_id: first.body.data.order_id, method: 'upi' });
    expect(paid.status).toBe(200);
    const short = await request(app).post(`/api/rent/${invoice.id}/pay`).set(auth(tenantToken)).send({ amount: 1000 });
    expect(short.status).toBe(422);
    const rest = await request(app).post(`/api/rent/${invoice.id}/pay`).set(auth(tenantToken)).send({ amount: 5000 });
    expect(rest.status).toBe(200);
  });

  test('BIC-057 scan reads text in the file and still returns blanks for a photo', async () => {
    const file = path.join(os.tmpdir(), `bill-${Date.now()}.pdf`);
    fs.writeFileSync(file, 'Vendor: Metro Electric\nTotal Rs. 1,250\n2026-11-01');
    const hit = await request(app).post('/api/expenses/scan').set(auth(ownerToken)).attach('bill', file);
    expect(hit.status).toBe(200);
    expect(hit.body.data.amount).toBe(1250);
    expect(hit.body.data.vendor).toBe('Metro Electric');
    fs.writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const blank = await request(app).post('/api/expenses/scan').set(auth(ownerToken))
      .attach('bill', file, { contentType: 'image/jpeg', filename: 'photo.jpg' });
    expect(blank.status).toBe(200);
    expect(blank.body.data.ocr).toBe(false);
    expect(blank.body.data.amount).toBeNull();
    fs.unlinkSync(file);
  });

  test('BIC-058 budget flags 80 percent', async () => {
    await request(app).put('/api/expenses/budget').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, category: 'food', month_year: dayjs().format('YYYY-MM'), cap_amount: 1000,
    });
    await request(app).post('/api/expenses').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, category: 'food', amount: 900, expense_date: dayjs().format('YYYY-MM-DD'), description: 'Rice',
    });
    const status = await request(app).get('/api/expenses/budget').set(auth(ownerToken))
      .query({ hostelId: fx().hostel.id, month: dayjs().format('YYYY-MM') });
    expect(status.status).toBe(200);
    expect(status.body.data.items.find((row) => row.category === 'food').alert).toBe(true);
  });

  test('BIC-059 coupon reduces the invoice once', async () => {
    const { CouponCode, RentPayment } = require('../models');
    const code = `SAVE${Date.now().toString().slice(-6)}`;
    await CouponCode.create({ code, kind: 'flat', value: 500, max_uses: 5, hostel_id: fx().hostel.id });
    const invoice = await RentPayment.create({
      tenant_id: fx().tenant.id, hostel_id: fx().hostel.id, amount: 2000, total_amount: 2000, paid_amount: 0,
      due_date: dayjs().format('YYYY-MM-DD'), status: 'pending',
      receipt_number: generateReceiptNumber(), invoice_number: generateInvoiceNumber(), month_year: '2099-04',
    });
    const applied = await request(app).post(`/api/rent/${invoice.id}/coupon`).set(auth(tenantToken)).send({ code });
    expect(applied.status).toBe(200);
    expect(Number(applied.body.data.discount_amount)).toBe(500);
    expect(Number(applied.body.data.total_amount)).toBe(1500);
    const again = await request(app).post(`/api/rent/${invoice.id}/coupon`).set(auth(tenantToken)).send({ code });
    expect(again.status).toBe(422);
  });

  test('BIC-064 using a part writes an inventory out against the ticket', async () => {
    const { InventoryItem, Maintenance, InventoryTransaction } = require('../models');
    const item = await InventoryItem.create({
      hostel_id: fx().hostel.id, name: 'Tap washer', category: 'other', quantity: 4, min_stock: 1, unit_price: 20,
    });
    const ticket = await Maintenance.create({
      hostel_id: fx().hostel.id, type: 'plumbing', title: 'Leaky tap', created_by: fx().owner.id, status: 'in_progress',
    });
    const used = await request(app).post(`/api/maintenance/${ticket.id}/parts`).set(auth(ownerToken))
      .send({ item_id: item.id, quantity: 1 });
    expect(used.status).toBe(200);
    const txn = await InventoryTransaction.findOne({ where: { reference_type: 'maintenance', reference_id: ticket.id } });
    expect(txn.type).toBe('out');
    await item.reload();
    expect(item.quantity).toBe(3);
  });

  test('BIC-065 vendor directory rejects a bad GSTIN', async () => {
    const bad = await request(app).post('/api/vendors').set(auth(ownerToken))
      .send({ hostel_id: fx().hostel.id, name: 'Raju', trade: 'plumber', gstin: 'NOPE' });
    expect(bad.status).toBe(422);
    const ok = await request(app).post('/api/vendors').set(auth(ownerToken))
      .send({ hostel_id: fx().hostel.id, name: 'Raju Plumbing', trade: 'plumber', phone: '9876500111', rate_note: '₹500 visit' });
    expect(ok.status).toBe(201);
  });

  test('BIC-066 a quote over 5000 needs approval before complete', async () => {
    const ticket = await require('../models').Maintenance.create({
      hostel_id: fx().hostel.id, type: 'other', title: 'Tank clean', created_by: fx().owner.id,
    });
    const quote = await request(app).post(`/api/maintenance/${ticket.id}/quote`).set(auth(ownerToken))
      .send({ quoted_cost: 8000, eta: dayjs().add(2, 'day').format('YYYY-MM-DD') });
    expect(quote.status).toBe(200);
    expect(quote.body.data.approval_status).toBe('pending');
    const blocked = await request(app).post(`/api/maintenance/${ticket.id}/complete`).set(auth(ownerToken));
    expect(blocked.status).toBe(422);
    const approved = await request(app).post(`/api/maintenance/${ticket.id}/approve`).set(auth(ownerToken)).send({ approved: true });
    expect(approved.status).toBe(200);
    const done = await request(app).post(`/api/maintenance/${ticket.id}/complete`).set(auth(ownerToken));
    expect(done.status).toBe(200);
    expect(done.body.data.status).toBe('completed');
  });
});
