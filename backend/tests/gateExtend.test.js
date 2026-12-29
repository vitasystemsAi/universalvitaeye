/** Extra gate time for a tenant with an unpaid due: given once per due, ends by itself, never outlives the due. */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const db = require('../models');
const { hashPassword } = require('../helpers/password');
const gateSync = require('../services/gateSync');

const fx = () => global.__erp;

describe('Extend gate access', () => {
  let token;
  let tenant;
  let pass;
  let second;
  let supervisor;
  let seq = 0;

  const sync = () => gateSync.syncPerson(fx().hostel.id, 'resident', tenant.id);
  const day = (offset) => dayjs(gateSync.indiaDate()).add(offset, 'day').format('YYYY-MM-DD');
  const extend = (body = { days: 3 }) => request(app).post(`/api/gate/passes/${pass.id}/extend`).set(auth(token)).send(body);
  const access = (value) => request(app).post(`/api/gate/passes/${pass.id}/access`).set(auth(token)).send({ access: value });
  const desk = async () => (await request(app).get(`/api/tenants/${tenant.id}/access-log`)
    .query({ hostelId: fx().hostel.id }).set(auth(token))).body.data;
  const listed = async () => (await request(app).get('/api/tenants')
    .query({ hostelId: fx().hostel.id, limit: 100 }).set(auth(token))).body.data.find((row) => row.id === tenant.id);
  const owe = (dueOffset, extra = {}) => {
    seq += 1;
    return db.RentPayment.create({
      tenant_id: tenant.id, hostel_id: fx().hostel.id, amount: 2000, total_amount: 2000, paid_amount: 0,
      due_date: day(dueOffset), month_year: dayjs('2020-01-01').add(seq, 'month').format('YYYY-MM'), status: 'overdue',
      invoice_number: `EXT-INV-${seq}`, receipt_number: `EXT-REC-${seq}`, ...extra,
    });
  };

  beforeAll(async () => {
    token = await login(fx().owner.email, PASSWORD);
    tenant = await db.Tenant.findOne({ where: { hostel_id: fx().hostel.id, status: 'active' } });
    supervisor = await db.User.create({
      first_name: 'Gate', last_name: 'Supervisor', email: `gate.sup.${Date.now()}@example.com`,
      phone: `9${String(Date.now()).slice(-9)}`, password: await hashPassword(PASSWORD), role: 'supervisor', is_active: true, email_verified: true,
    });
    await db.SupervisorHostel.create({ supervisor_id: supervisor.id, hostel_id: fx().hostel.id });
    const passes = [];
    for (const serial of ['TESTEXT01', 'TESTEXT02']) {
      const device = await db.GateDevice.create({ hostel_id: fx().hostel.id, name: serial, serial });
      passes.push(await gateSync.issuePass({
        hostelId: fx().hostel.id, deviceId: device.id, personType: 'resident', personId: tenant.id,
      }));
    }
    [second, pass] = passes;
  });

  beforeEach(async () => {
    await db.RentPayment.update({ status: 'cancelled' }, { where: { tenant_id: tenant.id } });
    await db.GatePass.update(
      { access: 'open', hold_reason: null, hold_flags: null, exemption_until: null, exemption_used: false },
      { where: { person_id: tenant.id, person_type: 'resident' } },
    );
    await sync();
    await pass.reload();
  });

  test('rent paid but an old due pending stays blocked, and extra time opens it on every reader', async () => {
    await owe(-20, { notes: 'Old due' });
    await owe(-10, { status: 'paid', paid_amount: 2000 });
    await sync();
    expect((await pass.reload()).access).toBe('hold');
    expect((await listed()).can_extend).toBe(true);
    expect((await desk()).can_extend).toBe(true);

    const res = await extend();
    expect(res.status).toBe(200);
    expect((await pass.reload())).toMatchObject({ access: 'open', exemption_until: day(3), exemption_used: true });
    expect((await second.reload()).access).toBe('open');
    expect(await desk()).toMatchObject({ access: 'open', can_extend: false, extension_active: true });
    expect((await extend()).status).toBe(422);
  });

  test('the block returns the day after the end date and only the owner can extend the same due again', async () => {
    await owe(-10);
    await sync();
    await extend({ until_date: day(0) });
    await sync();
    expect((await pass.reload()).access).toBe('open');

    await db.GatePass.update({ exemption_until: day(-1) }, { where: { person_id: tenant.id } });
    await sync();
    expect(await pass.reload()).toMatchObject({ access: 'hold', exemption_until: null, exemption_used: true });
    const ownerToken = token;
    token = await login(supervisor.email, PASSWORD);
    try {
      expect((await listed()).can_extend).toBe(false);
      expect((await desk()).can_extend).toBe(false);
      const refused = await extend();
      expect(refused.status).toBe(422);
      expect(refused.body.message).toMatch(/Only the owner/);
    } finally {
      token = ownerToken;
    }
    expect((await listed()).can_extend).toBe(true);
    expect((await desk()).can_extend).toBe(true);
    expect((await extend()).status).toBe(200);
    expect(await pass.reload()).toMatchObject({ access: 'open', exemption_until: day(3) });
  });

  test('paying ends the extension, so a later unpaid month is blocked and can get its own', async () => {
    const first = await owe(-10);
    await sync();
    await extend({ days: 60 });
    await first.update({ status: 'paid', paid_amount: 2000 });
    await sync();
    expect(await pass.reload()).toMatchObject({ access: 'open', exemption_until: null, exemption_used: false });

    await owe(-5);
    await sync();
    expect((await pass.reload()).access).toBe('hold');
    expect((await extend()).status).toBe(200);
    expect((await pass.reload()).access).toBe('open');
  });

  test('ending early blocks again, and payment still opens the gate by itself', async () => {
    const invoice = await owe(-10);
    await sync();
    await extend();
    const end = () => request(app).delete(`/api/gate/passes/${pass.id}/extend`).set(auth(token));
    expect((await end()).status).toBe(200);
    expect((await pass.reload()).access).toBe('hold');
    expect((await end()).status).toBe(422);
    await invoice.update({ status: 'paid', paid_amount: 2000 });
    await sync();
    expect((await pass.reload()).access).toBe('open');
  });

  test('extra time is not used up when it could not open the gate', async () => {
    expect((await extend()).status).toBe(422);
    await owe(-10);
    await access('hold');
    const refused = await extend();
    expect(refused.status).toBe(422);
    expect(refused.body.message).toMatch(/restricted by staff/);
    expect((await pass.reload()).exemption_used).toBe(false);

    const allowed = await access('open');
    expect(allowed.body.message).toMatch(/Still restricted.*press Extend/);
    expect((await extend()).status).toBe(200);
  });

  test('bad dates are refused and another PG cannot touch this pass', async () => {
    await owe(-10);
    await sync();
    for (const body of [{}, { days: 0 }, { days: 91 }, { until_date: day(-1) }, { until_date: day(91) }, { until_date: '2027-02-31' }]) {
      expect((await extend(body)).status).toBe(422);
    }
    const hostel = await db.Hostel.findByPk(fx().hostel.id);
    const owner = hostel.owner_id;
    const other = await db.User.findOne({ where: { id: { [db.Sequelize.Op.ne]: owner } } });
    await hostel.update({ owner_id: other.id });
    try {
      expect((await extend()).status).toBe(403);
      expect((await access('open')).status).toBe(403);
    } finally {
      await hostel.update({ owner_id: owner });
    }
    expect((await pass.reload()).access).toBe('hold');
  });

  test('the last day follows the India calendar, not the server clock', () => {
    const row = { exemption_until: '2026-12-31' };
    expect(gateSync.hasActiveExemption(row, new Date('2026-12-31T18:00:00Z'))).toBe(true);
    expect(gateSync.hasActiveExemption(row, new Date('2026-12-31T18:31:00Z'))).toBe(false);
  });
});
