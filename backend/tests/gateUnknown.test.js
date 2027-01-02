/** Faces on the reader that match nobody in Vita Stay can be blocked, and allowed again. */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const db = require('../models');
const gateSync = require('../services/gateSync');

const fx = () => global.__erp;

describe('unknown faces at the gate', () => {
  let token;
  let device;
  const scan = (pin) => request(app).post(`/iclock/cdata?SN=${device.serial}&table=ATTLOG`)
    .set('Content-Type', 'text/plain').send(`${pin}\t2027-01-02 10:00:00\t0\t15`);
  const list = async () => (await request(app).get('/api/gate/unknown').query({ hostelId: fx().hostel.id }).set(auth(token))).body.data.faces;
  const face = async (pin) => (await list()).find((row) => row.pin === String(pin));
  const change = (access, pins, as = token) => request(app).post('/api/gate/unknown/access').set(auth(as))
    .send({ hostel_id: fx().hostel.id, access, faces: pins.map((pin) => ({ device_id: device.id, pin: String(pin) })) });
  const pending = () => db.GateCommand.findAll({ where: { device_id: device.id, state: 'pending' }, order: [['id', 'ASC']] });
  const readerAccepts = async () => {
    for (const row of await pending()) {
      await request(app).post(`/iclock/devicecmd?SN=${device.serial}`).set('Content-Type', 'text/plain').send(`ID=${row.id}&Return=0&CMD=DATA`);
    }
  };

  beforeAll(async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-02T06:00:00Z'));
    token = await login(fx().owner.email, PASSWORD);
    device = await db.GateDevice.create({ hostel_id: fx().hostel.id, name: 'Main gate', serial: 'TESTUNKN01' });
  });
  afterAll(() => jest.restoreAllMocks());

  test('an unknown face is listed, blocked with the shut schedule, and allowed again', async () => {
    await scan(7001);
    await scan(7001);
    expect(await face(7001)).toMatchObject({ scans: 2, status: 'open', can_block: true, owner: null });
    expect((await change('hold', [7001])).status).toBe(200);
    const sent = (await pending()).map((row) => row.body);
    expect(sent[0]).toMatch(/^DATA UPDATE AccTimeZone/);
    expect(sent.some((body) => /USERINFO PIN=7001\t.*TZ=0001000900000000/.test(body))).toBe(true);
    expect(sent.some((body) => /DELETE USERINFO/.test(body))).toBe(false);
    expect((await face(7001)).status).toBe('waiting');
    await readerAccepts();
    expect((await face(7001)).status).toBe('blocked');
    expect((await change('hold', [7001])).status).toBe(422);
    expect((await change('open', [7001])).status).toBe(200);
    await readerAccepts();
    expect((await face(7001)).status).toBe('open');
  });

  test('current tenants and a staff second face ID cannot be blocked here', async () => {
    const staff = await db.Staff.findOne({ where: { hostel_id: fx().hostel.id, status: 'active' } });
    await staff.update({ extra_bio_id: 7002 });
    await scan(7002);
    expect(await face(7002)).toMatchObject({ can_block: false, owner: { type: 'staff', active: true } });
    expect((await change('hold', [7002])).status).toBe(422);
    const tenant = await db.Tenant.findOne({ where: { hostel_id: fx().hostel.id, status: 'active' } });
    await tenant.update({ bio_id: 7003 });
    await scan(7003);
    expect(await face(7003)).toBeUndefined();
    expect((await change('hold', [7003])).status).toBe(422);
  });

  test('a face that gets an owner drops its waiting block and the reader is told to open', async () => {
    await scan(7004);
    await change('hold', [7004]);
    const tenant = await db.Tenant.findOne({ where: { hostel_id: fx().hostel.id, status: 'active' } });
    await db.RentPayment.update({ status: 'cancelled' }, { where: { tenant_id: tenant.id } });
    await db.GatePass.destroy({ where: { device_id: device.id, person_type: 'resident', person_id: tenant.id } });
    await tenant.update({ bio_id: 7004 });
    await gateSync.issuePass({ hostelId: fx().hostel.id, deviceId: device.id, personType: 'resident', personId: tenant.id });
    const sent = (await pending()).filter((row) => /PIN=7004\b/i.test(row.body));
    expect(sent.map((row) => row.kind)).not.toContain('unknown_hold');
    expect(sent.some((row) => row.kind === 'open')).toBe(true);
    expect(await face(7004)).toBeUndefined();
  });

  test('desk staff cannot see or block unknown faces', async () => {
    const staffToken = await login(fx().staffUser.email, PASSWORD);
    expect((await change('hold', [7001], staffToken)).status).toBe(403);
    expect((await request(app).get('/api/gate/unknown').query({ hostelId: fx().hostel.id }).set(auth(staffToken))).status).toBe(403);
  });
});

describe('commands that need attention', () => {
  const { commandsNeedingAttention } = require('../services/gateDesk');
  const now = Date.parse('2027-01-02T10:00:00Z');
  const row = (id, state, body, minutes = 60, kind = 'hold') => ({ id, device_id: 2, kind, state, body, updatedAt: new Date(now - minutes * 60000) });
  const user = (pin) => `DATA UPDATE USERINFO PIN=${pin}\tName=A`;
  const ids = (rows, doors = []) => commandsNeedingAttention(rows, { now, doorReaders: new Set(doors) }).map((r) => r.id);

  test('unsupported door commands and replaced failures are left out', () => {
    const door = row(1, 'failed', 'DATA DELETE userauthorize Pin=5');
    expect(ids([door])).toEqual([]);
    expect(ids([door], [2])).toEqual([1]);
    expect(ids([row(1, 'failed', user(5)), row(2, 'acked', user(5))])).toEqual([]);
  });

  test('a refusal, a long wait and a refused schedule are shown', () => {
    expect(ids([row(1, 'failed', user(5)), row(2, 'pending', user(6)), row(3, 'pending', user(7), 2),
      row(4, 'failed', 'DATA UPDATE AccTimeZone UID=9', 60, 'zone')])).toEqual([4, 2, 1]);
  });

  test('the Gate page answers with the face ID and time', async () => {
    const token = await login(fx().owner.email, PASSWORD);
    const device = await db.GateDevice.create({ hostel_id: fx().hostel.id, name: 'Side gate', serial: 'TESTSTUCK1' });
    await db.GateCommand.create({ hostel_id: fx().hostel.id, device_id: device.id, kind: 'hold', body: user(5), state: 'failed' });
    await db.GateCommand.create({ hostel_id: fx().hostel.id, device_id: device.id, kind: 'hold', body: 'DATA DELETE userauthorize Pin=6', state: 'failed' });
    const res = await request(app).get('/api/gate').query({ hostelId: fx().hostel.id }).set(auth(token));
    const mine = res.body.data.stuck_commands.filter((item) => item.device_id === device.id);
    expect(mine).toMatchObject([{ kind: 'hold', state: 'failed', pin: '5' }]);
    expect(Number.isFinite(Date.parse(mine[0].updated_at))).toBe(true);
  });
});
