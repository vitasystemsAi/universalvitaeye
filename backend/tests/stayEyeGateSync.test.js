/**
 * What staff see on the tenant desk must match the gate decision, and a face registered in
 * Vita Eye must show up against the same tenant.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const db = require('../models');
const gateSync = require('../services/gateSync');

const fx = () => global.__erp;
const KEY = 'test-vita-link-key';

describe('Stay, Vita Eye and gate stay in step', () => {
  let token;
  let device;
  let pass;
  let tenant;
  let previousKey;

  const listed = async () => {
    const res = await request(app).get('/api/tenants').query({ hostelId: fx().hostel.id, limit: 100 }).set(auth(token));
    expect(res.status).toBe(200);
    return res.body.data.find((row) => row.id === tenant.id);
  };
  const desk = async () => (await request(app).get(`/api/tenants/${tenant.id}/access-log`)
    .query({ hostelId: fx().hostel.id }).set(auth(token))).body.data;
  const pendingDoor = async () => (await db.GateCommand.findAll({ where: { device_id: device.id, state: 'pending' } }))
    .filter((row) => gateSync.isDoorCommand(row.body));
  const reply = (command, code) => request(app).post(`/iclock/devicecmd?SN=${device.serial}`)
    .set('Content-Type', 'text/plain').send(`ID=${command.id}&Return=${code}&CMD=DATA`);

  beforeAll(async () => {
    previousKey = process.env.VITA_LINK_SECRET;
    process.env.VITA_LINK_SECRET = KEY;
    token = await login(fx().owner.email, PASSWORD);
    tenant = await db.Tenant.findOne({ where: { hostel_id: fx().hostel.id, status: 'active' } });
    await db.RentPayment.update({ status: 'cancelled' }, { where: { tenant_id: tenant.id } });
    device = await db.GateDevice.create({ hostel_id: fx().hostel.id, name: 'Main gate', serial: 'TESTSYNC01' });
    pass = await gateSync.issuePass({
      hostelId: fx().hostel.id, deviceId: device.id, personType: 'resident', personId: tenant.id,
    });
  });

  afterAll(() => {
    if (previousKey === undefined) delete process.env.VITA_LINK_SECRET;
    else process.env.VITA_LINK_SECRET = previousKey;
  });

  test('a tenant with no dues is Active even before the reader confirms', async () => {
    await pass.reload();
    expect([pass.access, pass.sync_state]).toEqual(['open', 'pending']);
    expect((await listed()).gate_access).toBe('active');
  });

  test('a rent hold written by the import lifts when nothing is due', async () => {
    await pass.update({ access: 'hold', hold_reason: 'Rent unpaid after grace period' });
    await gateSync.syncPerson(fx().hostel.id, 'resident', tenant.id);
    await pass.reload();
    expect([pass.access, pass.hold_reason]).toEqual(['open', null]);
  });

  test('collecting the full rent clears the due and the restriction', async () => {
    const past = require('dayjs')().subtract(10, 'day');
    const invoice = await db.RentPayment.create({
      tenant_id: tenant.id, hostel_id: fx().hostel.id, amount: 500, total_amount: 500, paid_amount: 0,
      due_date: past.format('YYYY-MM-DD'), month_year: '2020-01', status: 'overdue',
      invoice_number: 'SYNC-INV-1', receipt_number: 'SYNC-REC-1',
    });
    await gateSync.syncPerson(fx().hostel.id, 'resident', tenant.id);
    await pass.reload();
    await pass.update({ hold_reason: 'Rent unpaid after grace period' });
    expect(await listed()).toMatchObject({ gate_access: 'restricted', rent_owing: 0, old_due_owing: 500 });

    await invoice.update({ paid_amount: 500, status: 'paid' });
    await gateSync.syncPerson(fx().hostel.id, 'resident', tenant.id);
    expect(await listed()).toMatchObject({ gate_access: 'active', rent_owing: 0, old_due_owing: 0 });
  });

  test('a reader that refuses door commands stops getting them and the pass confirms', async () => {
    const [door] = await pendingDoor();
    expect(door).toBeTruthy();
    await reply(door, -1004);
    expect(await pendingDoor()).toHaveLength(0);

    const users = await db.GateCommand.findAll({ where: { device_id: device.id, state: 'pending' } });
    for (const row of users) await reply(row, 0);
    await gateSync.syncPerson(fx().hostel.id, 'resident', tenant.id);
    expect(await pendingDoor()).toHaveLength(0);
    expect((await pass.reload()).sync_state).toBe('acked');
  });

  test('a manual restriction shows on the list and the tenant desk', async () => {
    const res = await request(app).post(`/api/gate/passes/${pass.id}/access`).set(auth(token)).send({ access: 'hold' });
    expect(res.status).toBe(200);
    expect((await listed()).gate_access).toBe('restricted');
    expect((await desk()).access).toBe('hold');
  });

  test('a face registered in Vita Eye shows in Stay, and Vita Eye is told about the restriction', async () => {
    expect((await listed()).vita_eye_face).toBe(false);
    const hostel = await db.Hostel.findByPk(fx().hostel.id);
    await require('../services/eyeLinkCode').ensureEyeLinkCode(hostel);
    await hostel.reload();
    await db.VitaEyeOutbox.destroy({ where: { hostel_id: hostel.id } });
    const res = await request(app).post(`/api/integrations/vita-eye/${hostel.eye_link_code}/enrollments`)
      .set('X-Vita-Link-Key', KEY)
      .send({ stayTenantId: tenant.id, embedding: Array.from({ length: 16 }, (_, i) => i / 16), faceCount: 5 });
    expect(res.status).toBe(200);
    expect((await listed()).vita_eye_face).toBe(true);
    expect((await desk()).vita_eye.enrolled).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const events = await db.VitaEyeOutbox.findAll({ where: { hostel_id: hostel.id, event_type: 'gate.access_changed' } });
    expect(events.map((row) => row.payload.gate.access)).toContain('hold');
  });

  test('a hold uses a shut schedule, is confirmed only by the reader, and lifts on payment', async () => {
    const { HOLD_TZ, OPEN_TZ, closedZoneCommand } = require('../services/gateRules');
    await db.GateCommand.destroy({ where: { device_id: device.id } });
    await pass.reload();
    await pass.update({ access: 'open', hold_reason: null, hold_flags: null });
    const invoice = await db.RentPayment.create({
      tenant_id: tenant.id, hostel_id: fx().hostel.id, amount: 500, total_amount: 500, paid_amount: 0,
      due_date: require('dayjs')().subtract(10, 'day').format('YYYY-MM-DD'), month_year: '2020-02', status: 'overdue',
      invoice_number: 'SYNC-INV-2', receipt_number: 'SYNC-REC-2',
    });
    const sync = () => gateSync.syncPerson(fx().hostel.id, 'resident', tenant.id);
    const queued = async () => (await db.GateCommand.findAll({ where: { device_id: device.id, state: 'pending' }, order: [['id', 'ASC']] }));
    await sync();
    await sync();
    const [zone, hold, ...rest] = await queued();
    expect(rest).toEqual([]);
    expect(zone.body).toBe(closedZoneCommand());
    expect(hold.body).toContain(`TZ=${HOLD_TZ}`);
    expect(HOLD_TZ.slice(0, 4)).toBe('0001');

    const scan = () => request(app).post(`/iclock/cdata?SN=${device.serial}&table=ATTLOG`)
      .set('Content-Type', 'text/plain').send(`${pass.pin}\t2026-12-29 10:00:00\t0\t15`);
    await scan();
    await pass.reload();
    expect([pass.access, pass.sync_state]).toEqual(['hold', 'pending']);
    await reply(zone, 0);
    await reply(hold, 0);
    await pass.reload();
    expect(pass.sync_state).toBe('acked');
    await scan();
    const last = await db.GateScan.findOne({ where: { device_id: device.id }, order: [['id', 'DESC']] });
    expect(last.result).toBe('held');
    expect(last.note).toMatch(/still accepted this face/);

    await invoice.update({ paid_amount: 500, status: 'paid' });
    await sync();
    await pass.reload();
    expect([pass.access, pass.hold_reason]).toEqual(['open', null]);
    expect((await queued()).map((row) => row.body).join()).toContain(`TZ=${OPEN_TZ}`);
  });

  test('a late Vita Eye message carries the gate state as it is now', async () => {
    const client = require('../services/vitaEyeClient');
    const outbox = require('../services/vitaEyeOutbox');
    await db.VitaEyeOutbox.destroy({ where: {}, force: true });
    const spy = jest.spyOn(client, 'request').mockResolvedValue({ body: {} });
    try {
      await pass.update({ access: 'open', hold_reason: null });
      await outbox.enqueue(fx().hostel.id, 'gate.access_changed', {
        tenant: { stayTenantId: tenant.id }, gate: { access: 'hold', holdReason: 'old' },
      });
      await new Promise((resolve) => { setTimeout(resolve, 300); });
      await outbox.drainOutbox();
      const sent = spy.mock.calls.map((call) => JSON.parse(call[1].body)).filter((body) => body.gate);
      expect(sent.length).toBeGreaterThan(0);
      sent.forEach((body) => expect(body.gate).toMatchObject({ access: 'open', holdReason: null }));
    } finally {
      spy.mockRestore();
    }
  });
});
