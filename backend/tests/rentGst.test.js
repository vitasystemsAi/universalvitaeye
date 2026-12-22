/**
 * BIC-052 — GSTIN required for tax; CGST+SGST split; no placeholder GSTIN.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-052 rent GST', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensureRentGstSchema } = require('../database/migrate-rent-gst');
    await ensureRentGstSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('rejects a fake GSTIN and taxes only a real one', async () => {
    const bad = await request(app)
      .put(`/api/hostels/${fx().hostel.id}`)
      .set(auth(ownerToken))
      .send({ gstin: 'NOT-A-GSTIN', gst_rate: 18 });
    expect(bad.status).toBe(422);

    const ok = await request(app)
      .put(`/api/hostels/${fx().hostel.id}`)
      .set(auth(ownerToken))
      .send({ gstin: '29ABCDE1234F1Z5', gst_rate: 18 });
    expect(ok.status).toBe(200);

    const invoiceId = fx().pendingRent.id;
    await require('../models').RentPayment.update(
      { status: 'pending', paid_amount: 0, amount: 1000, total_amount: 1000, penalty_amount: 0, discount_amount: 0 },
      { where: { id: invoiceId } },
    );
    const set = await request(app)
      .put(`/api/rent/${invoiceId}/lines`)
      .set(auth(ownerToken))
      .send({ lines: [{ category: 'rent', amount: 1000 }] });
    expect(set.status).toBe(200);
    expect(set.body.data.gstin_snapshot).toBe('29ABCDE1234F1Z5');
    expect(Number(set.body.data.cgst_amount)).toBe(90);
    expect(Number(set.body.data.sgst_amount)).toBe(90);
    expect(Number(set.body.data.total_amount)).toBe(1180);
    expect(set.body.data.irn || null).toBeNull();
  });
});