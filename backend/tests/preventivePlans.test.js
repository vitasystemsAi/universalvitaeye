/**
 * BIC-062 — a due preventive plan becomes one scheduled maintenance ticket.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-062 preventive plans', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensurePreventiveSchema } = require('../database/migrate-preventive');
    await ensurePreventiveSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('a plan due today creates a maintenance row and rolls forward', async () => {
    const res = await request(app)
      .post('/api/maintenance/plans')
      .set(auth(ownerToken))
      .send({
        hostel_id: fx().hostel.id,
        name: 'RO service',
        kind: 'ro',
        every_days: 30,
        lead_days: 3,
        next_on: dayjs().format('YYYY-MM-DD'),
      });
    expect(res.status).toBe(200);
    const { runDue } = require('../services/preventivePlans');
    const out = await runDue();
    expect(out.created).toBeGreaterThanOrEqual(1);
    const ticket = await require('../models').Maintenance.findOne({
      where: { hostel_id: fx().hostel.id, title: 'RO service' },
      order: [['id', 'DESC']],
    });
    expect(ticket.status).toBe('scheduled');
    const plan = await require('../models').PreventivePlan.findByPk(res.body.data.id);
    expect(dayjs(plan.next_on).isAfter(dayjs(), 'day')).toBe(true);
  });
});
