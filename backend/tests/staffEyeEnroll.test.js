/**
 * Staff register their face the way tenants do: by the mobile on their record. Vita Eye finds them,
 * sends the face back, and is told when they leave.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { hashPassword } = require('../helpers/password');
const db = require('../models');

const KEY = 'test-vita-link-key';
const embedding = Array.from({ length: 16 }, (_, i) => i / 16);
const settle = () => new Promise((resolve) => { setTimeout(resolve, 400); });
let hostel; let token; let outsider; let previousKey; let seq = 0;

const phone = () => { seq += 1; return `98111000${String(seq).padStart(2, '0')}`; };
const link = (method, path, body) => {
  const call = request(app)[method](`/api/integrations/vita-eye/${hostel.eye_link_code}${path}`).set('X-Vita-Link-Key', KEY);
  return body ? call.send(body) : call;
};
const addStaff = async (values = {}) => (await request(app).post('/api/staff').set(auth(token)).send({
  hostel_id: hostel.id, first_name: 'Ravi', last_name: 'Kumar', phone: phone(), designation: 'cook', status: 'active', ...values,
})).body.data;
const sendFace = (mobile, faceCount = 3) => link('post', '/enrollments', { mobile, embedding, faceCount });
const standing = async (mobile) => (await link('get', '/standings')).body.data.standings.find((row) => row.mobile === mobile);
const faceOf = (id) => db.FaceEnrollment.findOne({ where: { hostel_id: hostel.id, person_type: 'staff', person_id: id } });
const info = async (id, as = token) => request(app).get(`/api/staff/${id}/face-enrollment`).set(auth(as));
const events = async (id) => (await db.VitaEyeOutbox.findAll({ where: { event_type: 'staff.changed' }, order: [['id', 'ASC']] }))
  .map((row) => row.payload).filter((row) => row.staff.stayStaffId === id);
const addTenant = async (mobile, values = {}) => {
  const user = await db.User.create({
    email: `t${mobile}@staff-eye.test`, password: await hashPassword(PASSWORD), first_name: 'Ten', last_name: 'Ant', phone: mobile, role: 'tenant', is_active: true, email_verified: true,
  });
  const room = await db.Room.create({
    hostel_id: hostel.id, room_number: `R${mobile.slice(-3)}`, floor: 1, room_type: 'single', sharing_type: 1, rent: 5000, status: 'vacant',
  });
  return db.Tenant.create({
    hostel_id: hostel.id, user_id: user.id, room_id: room.id, full_name: 'Ten Ant', monthly_rent: 5000, status: 'active', ...values,
  });
};

beforeAll(async () => {
  previousKey = process.env.VITA_LINK_SECRET;
  process.env.VITA_LINK_SECRET = KEY;
  const dayjs = require('dayjs');
  hostel = await db.Hostel.create({
    owner_id: global.__erp.owner.id, name: 'Staff Eye PG', code: 'STFEYE01', address: 'x', city: 'Pune', state: 'MH', pincode: '411001', status: 'active',
    plan: 'gold', plan_status: 'active', plan_expires_at: dayjs().add(1, 'year').toDate(),
  });
  await require('../services/eyeLinkCode').ensureEyeLinkCode(hostel);
  token = await login(global.__erp.owner.email, PASSWORD);
  await db.User.create({
    email: 'outsider@staff-eye.test', password: await hashPassword(PASSWORD), first_name: 'Out', last_name: 'Sider', role: 'owner', is_active: true, email_verified: true,
  });
  outsider = await login('outsider@staff-eye.test', PASSWORD);
});

afterAll(() => {
  if (previousKey === undefined) delete process.env.VITA_LINK_SECRET;
  else process.env.VITA_LINK_SECRET = previousKey;
});

test('Vita Eye finds staff by mobile and by name, only when it asks for them', async () => {
  const staff = await addStaff({ first_name: 'Findme' });
  const [hit] = (await link('get', `/tenants?mobile=${staff.phone}&include=staff`)).body.data;
  expect(hit).toMatchObject({ personType: 'staff', stayStaffId: staff.id, name: 'Findme Kumar', role: 'Cook', mobile: staff.phone });
  expect((await link('get', `/tenants?mobile=${staff.phone}`)).body.data).toEqual([]);
  expect((await link('get', '/tenants?q=findme&include=staff')).body.data.map((row) => row.stayStaffId)).toEqual([staff.id]);
  expect((await link('get', '/tenants?q=findme')).body.data).toEqual([]);
  expect((await link('get', `/staff/${staff.id}`)).body.data.name).toBe('Findme Kumar');
  expect((await link('get', '/staff/999999')).status).toBe(404);
});

test('the face from Vita Eye is saved and shows on the Staff page', async () => {
  const staff = await addStaff();
  const before = (await info(staff.id)).body.data;
  expect(before).toMatchObject({ mobile: staff.phone, blocked_reason: null, link_code: hostel.eye_link_code, vita_eye: { enrolled: false } });
  const res = await sendFace(staff.phone);
  expect(res.body.data).toMatchObject({ personType: 'staff', personId: staff.id, complete: true });
  expect((await info(staff.id)).body.data.vita_eye).toMatchObject({ enrolled: true, face_count: 3 });
  const list = (await request(app).get('/api/staff').query({ hostelId: hostel.id, limit: 100 }).set(auth(token))).body.data;
  expect(list.find((row) => row.id === staff.id).vita_eye.enrolled).toBe(true);
  expect(await standing(staff.phone)).toMatchObject({ personType: 'staff', status: 'ACTIVE', role: 'Cook', faceInStay: true, faceCountInStay: 3 });
  expect(JSON.stringify(list)).not.toMatch(/embedding/);
});

test('the owner gets a signed link for that one person, steady while the dialog refreshes', async () => {
  const { enrollInvite } = require('../services/eyeEnrollInvite');
  const staff = await addStaff();
  expect((await info(staff.id)).body.data.invite).toMatch(new RegExp(`^${staff.phone}\\.\\d{10}\\.[\\w-]{43}$`));
  const start = Date.UTC(2027, 0, 5);
  const at = (hours) => enrollInvite(hostel.eye_link_code, staff.phone, start + hours * 3_600_000);
  expect(at(23)).toBe(at(0));
  expect(at(24)).not.toBe(at(0));
  expect(Number(at(23).split('.')[1]) * 1000 - (start + 23 * 3_600_000)).toBeGreaterThanOrEqual(24 * 3_600_000);
});

test('it says why someone cannot enroll', async () => {
  const none = await addStaff({ phone: '' });
  expect((await info(none.id)).body.data).toMatchObject({ link_code: null, invite: null, blocked_reason: expect.stringMatching(/mobile/) });
  const first = await addStaff({ first_name: 'First' });
  const second = await addStaff({ phone: first.phone });
  expect((await info(first.id)).body.data.blocked_reason).toBeNull();
  expect((await info(second.id)).body.data.blocked_reason).toMatch(/First Kumar uses the same mobile/);
  await hostel.update({ plan: 'silver' });
  expect((await info(first.id)).body.data.blocked_reason).toMatch(/Gold/);
  await hostel.update({ plan: 'gold' });
});

test('a new mobile, leaving and coming back all reach Vita Eye', async () => {
  const staff = await addStaff();
  await sendFace(staff.phone);
  const next = phone();
  const put = (body) => request(app).put(`/api/staff/${staff.id}`).set(auth(token)).send(body);
  expect((await put({ phone: '12345' })).status).toBe(400);
  expect((await put({ phone: next })).status).toBe(200);
  await settle();
  expect((await events(staff.id)).pop().staff).toMatchObject({ mobile: next, previousMobile: staff.phone, status: 'ACTIVE' });
  await put({ status: 'inactive' });
  await settle();
  expect(await faceOf(staff.id)).toBeNull();
  expect((await events(staff.id)).pop().staff.status).toBe('INACTIVE');
  expect((await standing(next)).status).toBe('INACTIVE');
  expect((await sendFace(next)).status).toBe(404);
  await put({ status: 'active' });
  await settle();
  expect((await events(staff.id)).pop().staff.status).toBe('ACTIVE');
});

test('removing staff deletes the face, closes the gate and tells Vita Eye', async () => {
  const staff = await addStaff();
  await sendFace(staff.phone);
  const device = await db.GateDevice.create({ hostel_id: hostel.id, name: 'Gate', serial: 'STAFFEYE01' });
  const pass = await require('../services/gateSync').issuePass({ hostelId: hostel.id, deviceId: device.id, personType: 'staff', personId: staff.id });
  expect(pass.access).toBe('open');
  expect((await request(app).delete(`/api/staff/${staff.id}`).set(auth(token))).status).toBe(200);
  await settle();
  await pass.reload();
  expect([await faceOf(staff.id), pass.access]).toEqual([null, 'removed']);
  expect((await standing(staff.phone)).status).toBe('INACTIVE');
});

test('a resident who also works here is one person, and stays active as staff after moving out', async () => {
  const staff = await addStaff();
  const tenant = await addTenant(staff.phone);
  await sendFace(staff.phone);
  expect(await faceOf(staff.id)).toBeTruthy();
  expect(await db.FaceEnrollment.count({ where: { hostel_id: hostel.id, person_type: 'resident', person_id: tenant.id } })).toBe(1);
  expect(await standing(staff.phone)).toMatchObject({ stayTenantId: tenant.id, status: 'ACTIVE', faceInStay: true });
  await tenant.update({ status: 'inactive' });
  await require('../services/vitaEyeOutbox').emitTenantEvent(hostel.id, tenant.id, 'tenant.inactive');
  expect((await events(staff.id)).pop().staff.status).toBe('ACTIVE');
  expect(await standing(staff.phone)).toMatchObject({ personType: 'staff', status: 'ACTIVE' });
});

test('a late message carries the staff standing as it is now', async () => {
  const staff = await addStaff();
  await settle();
  await db.VitaEyeOutbox.destroy({ where: {}, force: true });
  const spy = jest.spyOn(require('../services/vitaEyeClient'), 'request').mockResolvedValue({ body: {} });
  try {
    await db.Staff.update({ status: 'terminated' }, { where: { id: staff.id } });
    const outbox = require('../services/vitaEyeOutbox');
    await outbox.enqueue(hostel.id, 'staff.changed', { staff: { stayStaffId: staff.id, mobile: staff.phone, status: 'ACTIVE' } });
    await settle();
    await outbox.drainOutbox();
    const sent = spy.mock.calls.map((call) => JSON.parse(call[1].body)).filter((body) => body.staff);
    expect(sent.map((body) => body.staff.status)).toContain('INACTIVE');
    expect(sent.map((body) => body.staff.status)).not.toContain('ACTIVE');
  } finally {
    spy.mockRestore();
  }
});

test('another owner cannot read, change or move staff', async () => {
  const staff = await addStaff();
  const as = (method, path, body = {}) => request(app)[method](`/api/staff/${staff.id}${path}`).set(auth(outsider)).send(body);
  for (const [method, path] of [['get', ''], ['get', '/face-enrollment'], ['put', ''], ['post', '/login'], ['delete', '']]) {
    expect([method, path, (await as(method, path)).status]).toEqual([method, path, 404]);
  }
  const res = await request(app).post('/api/staff').set(auth(outsider)).send({ hostel_id: hostel.id, first_name: 'X', phone: phone() });
  expect(res.status).toBe(403);
});
