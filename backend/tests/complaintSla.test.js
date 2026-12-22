/**
 * BIC-061 — due_by from priority, overdue flag, timeline hop notifies tenant.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-061 complaint SLA', () => {
  let tenantToken;
  let ownerToken;

  beforeAll(async () => {
    const { ensureComplaintSlaSchema } = require('../database/migrate-complaint-sla');
    await ensureComplaintSlaSchema(require('../models').sequelize, () => {});
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('urgent complaint is due in 4 hours and a status hop is logged', async () => {
    const created = await request(app)
      .post('/api/complaints')
      .set(auth(tenantToken))
      .send({ title: 'No water', description: 'Tap dry', category: 'plumbing', priority: 'urgent' });
    expect(created.status).toBe(201);
    const due = new Date(created.body.data.due_by).getTime();
    expect(due - Date.now()).toBeLessThan(4.2 * 3600 * 1000);
    expect(due - Date.now()).toBeGreaterThan(3.5 * 3600 * 1000);

    const hop = await request(app)
      .post(`/api/complaints/${created.body.data.id}/status`)
      .set(auth(ownerToken))
      .send({ status: 'in_progress', notes: 'Plumber called' });
    expect(hop.status).toBe(200);

    const got = await request(app)
      .get(`/api/complaints/${created.body.data.id}`)
      .set(auth(tenantToken));
    expect(got.body.data.timeline.map((row) => row.action)).toEqual(
      expect.arrayContaining(['created', 'in_progress']),
    );
    expect(got.body.data.overdue).toBe(false);
  });
});
