/**
 * BIC-050 — rent UPI Autopay mandate consent + debit after pre-notify.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-050 rent Autopay', () => {
  let tenantToken;

  beforeAll(async () => {
    const { ensureRentAutopaySchema } = require('../database/migrate-rent-autopay');
    await ensureRentAutopaySchema(require('../models').sequelize, () => {});
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    const tenant = await require('../models').Tenant.findByPk(fx().tenant.id);
    await tenant.update({
      monthly_rent: 8000,
      rent_mandate_status: 'none',
      rent_mandate_id: null,
      rent_mandate_fail_count: 0,
    });
  });

  test('tenant enables mandate and debit settles open invoice after notify window', async () => {
    const enable = await request(app)
      .post('/api/rent/autopay')
      .set(auth(tenantToken))
      .send({ max_amount: 10000 });
    expect(enable.status).toBe(200);
    expect(enable.body.data.status).toBe('active');
    expect(enable.body.data.mandate_id).toMatch(/^mand_/);

    const status = await request(app)
      .get('/api/rent/autopay')
      .set(auth(tenantToken));
    expect(status.status).toBe(200);
    expect(status.body.data.active).toBe(true);

    const tenant = await require('../models').Tenant.findByPk(fx().tenant.id);
    const invoice = await require('../models').RentPayment.findByPk(fx().pendingRent.id);
    await invoice.update({ status: 'pending', paid_amount: 0 });

    const rentAutopay = require('../services/rentAutopay');
    const run = await rentAutopay.runOnceForInvoice({ tenant, invoice });
    expect(run.result.success).toBeGreaterThanOrEqual(1);

    await invoice.reload();
    expect(invoice.status).toBe('paid');
    expect(Number(invoice.paid_amount)).toBe(Number(invoice.total_amount));
  });

  test('tenant can revoke Autopay', async () => {
    const res = await request(app)
      .delete('/api/rent/autopay')
      .set(auth(tenantToken));
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('revoked');
  });
});
