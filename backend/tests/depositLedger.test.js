/**
 * BIC-053 — deposit collect / deduct / refund cannot exceed what is held.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-053 deposit ledger', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensureDepositLedgerSchema } = require('../database/migrate-deposit-ledger');
    await ensureDepositLedgerSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    await require('../models').Tenant.update(
      { deposit_amount: 5000, deposit_balance: null },
      { where: { id: fx().tenant.id } },
    );
    await require('../models').DepositLedger.destroy({ where: { tenant_id: fx().tenant.id } });
  });

  test('collect, damage deduction, and refund stay inside the held balance', async () => {
    const collect = await request(app)
      .post(`/api/tenants/${fx().tenant.id}/deposit`)
      .set(auth(ownerToken))
      .send({ kind: 'collect', amount: 2000, method: 'upi', note: 'Top-up' });
    expect(collect.status).toBe(200);
    expect(collect.body.data.held).toBe(7000);

    const over = await request(app)
      .post(`/api/tenants/${fx().tenant.id}/deposit`)
      .set(auth(ownerToken))
      .send({ kind: 'refund', amount: 8000 });
    expect(over.status).toBe(422);

    const damage = await request(app)
      .post(`/api/tenants/${fx().tenant.id}/deposit`)
      .set(auth(ownerToken))
      .send({ kind: 'deduct', amount: 1000, note: 'Broken chair' });
    expect(damage.status).toBe(200);
    expect(damage.body.data.held).toBe(6000);

    await require('../models').MoveInspection.create({
      hostel_id: fx().hostel.id,
      tenant_id: fx().tenant.id,
      kind: 'out',
      photos: ['walls', 'mattress', 'bathroom'],
      signed: true,
    });

    const refund = await request(app)
      .post(`/api/tenants/${fx().tenant.id}/deposit`)
      .set(auth(ownerToken))
      .send({ kind: 'refund', amount: 6000, method: 'upi' });
    expect(refund.status).toBe(200);
    expect(refund.body.data.held).toBe(0);
    expect(refund.body.data.status).toBe('refunded');
  });
});
