/**
 * BIC-045 — tenant SOS contacts, tel: payloads, tap log, owner notify.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-045 tenant SOS', () => {
  let tenantToken;
  let ownerToken;

  beforeAll(async () => {
    const { ensureTenantSosSchema } = require('../database/migrate-tenant-sos');
    await ensureTenantSosSchema(require('../models').sequelize, () => {});
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    ownerToken = await login(fx().owner.email, PASSWORD);

    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({
      contact_phone: '08011112222',
      sos_warden_phone: '9876500999',
      sos_police_number: '112',
      sos_notes: 'Night desk on floor 1',
    });
    const tenant = await require('../models').Tenant.findByPk(fx().tenant.id);
    await tenant.update({
      emergency_contact_name: 'Parent',
      emergency_contact_phone: '9876500888',
      emergency_contact_relation: 'Father',
    });
  });

  test('tenant gets contacts with tel: links; owner cannot', async () => {
    const res = await request(app)
      .get('/api/tenant/sos/contacts')
      .set(auth(tenantToken));
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.warden.tel).toBe('tel:9876500999');
    expect(data.police.tel).toBe('tel:112');
    expect(data.personal_emergency.tel).toBe('tel:9876500888');
    expect(data.confirm_required).toBe(true);
    expect(data.notes).toMatch(/Night desk/);

    const denied = await request(app)
      .get('/api/tenant/sos/contacts')
      .set(auth(ownerToken));
    expect(denied.status).toBe(403);
  });

  test('tap logs action and notify_owner creates owner notification', async () => {
    const { Notification, SosEvent } = require('../models');
    await Notification.destroy({ where: { user_id: fx().owner.id } });
    await SosEvent.destroy({ where: { user_id: fx().tenantUser.id } });

    const open = await request(app)
      .post('/api/tenant/sos/tap')
      .set(auth(tenantToken))
      .send({ action: 'open' });
    expect(open.status).toBe(200);

    const call = await request(app)
      .post('/api/tenant/sos/tap')
      .set(auth(tenantToken))
      .send({ action: 'call_warden' });
    expect(call.status).toBe(200);
    expect(call.body.data.action).toBe('call_warden');

    const notify = await request(app)
      .post('/api/tenant/sos/tap')
      .set(auth(tenantToken))
      .send({
        action: 'notify_owner',
        latitude: 12.9716,
        longitude: 77.5946,
        location_shared: true,
      });
    expect(notify.status).toBe(200);
    expect(notify.body.data.location_shared).toBe(true);

    const n = await Notification.findOne({
      where: { user_id: fx().owner.id },
      order: [['id', 'DESC']],
    });
    expect(n).toBeTruthy();
    expect(n.type).toBe('warning');
    expect(n.title).toMatch(/SOS/);
    const payload = typeof n.data === 'string' ? JSON.parse(n.data) : n.data;
    expect(payload?.kind).toBe('tenant_sos');

    const events = await SosEvent.findAll({
      where: { user_id: fx().tenantUser.id },
      order: [['id', 'ASC']],
    });
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(['open', 'call_warden', 'notify_owner']),
    );
  });

  test('dashboard includes sos block for tenant', async () => {
    const res = await request(app)
      .get('/api/dashboard/tenant')
      .set(auth(tenantToken));
    expect(res.status).toBe(200);
    expect(res.body.data.sos.police.tel).toBe('tel:112');
  });
});
