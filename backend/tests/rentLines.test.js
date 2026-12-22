/**
 * BIC-051 — rent invoice line items; collect still pays the total.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-051 rent line items', () => {
  let ownerToken;
  let tenantToken;

  beforeAll(async () => {
    const { ensureRentLinesSchema } = require('../database/migrate-rent-lines');
    await ensureRentLinesSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
  });

  test('owner can set lines; total = sum; tenant sees split on GET', async () => {
    const invoiceId = fx().pendingRent.id;
    await require('../models').RentPayment.update(
      { status: 'pending', paid_amount: 0, amount: 8000, total_amount: 8000, penalty_amount: 0, discount_amount: 0 },
      { where: { id: invoiceId } },
    );

    const set = await request(app)
      .put(`/api/rent/${invoiceId}/lines`)
      .set(auth(ownerToken))
      .send({
        lines: [
          { category: 'rent', amount: 7000 },
          { category: 'food', amount: 2000 },
          { category: 'electricity', amount: 500 },
          { category: 'wifi', amount: 300 },
        ],
      });
    expect(set.status).toBe(200);
    expect(set.body.data.lines).toHaveLength(4);
    expect(Number(set.body.data.total_amount)).toBe(9800);
    expect(Number(set.body.data.amount)).toBe(7000);

    const get = await request(app)
      .get(`/api/rent/${invoiceId}`)
      .set(auth(tenantToken));
    expect(get.status).toBe(200);
    expect(get.body.data.lines.map((l) => l.category)).toEqual(
      expect.arrayContaining(['rent', 'food', 'electricity', 'wifi']),
    );

    const collect = await request(app)
      .post(`/api/rent/${invoiceId}/collect`)
      .set(auth(ownerToken))
      .send({ paid_amount: 9800, payment_method: 'upi' });
    expect(collect.status).toBe(200);
    expect(collect.body.data.status).toBe('paid');
  });
});
