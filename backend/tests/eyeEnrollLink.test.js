/** Each resident has their own enrollment link, and an erased face leaves Vita Stay too. */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { hashPassword } = require('../helpers/password');
const db = require('../models');

const KEY = 'test-vita-link-key';
let hostel; let previousKey;
const call = (path, body) => request(app).post(`/api/integrations/vita-eye/${hostel.eye_link_code}${path}`).set('X-Vita-Link-Key', KEY).send(body);
const find = async (mobile) => (await request(app)
  .get(`/api/integrations/vita-eye/${hostel.eye_link_code}/tenants?mobile=${mobile}&include=staff`).set('X-Vita-Link-Key', KEY)).body.data[0];
const addTenant = async (mobile, dob) => {
  const user = await db.User.create({
    email: `o${mobile}@eye-otp.test`, password: await hashPassword(PASSWORD), first_name: 'Ten', last_name: 'Ant', phone: `+91 ${mobile}`, role: 'tenant', is_active: true, email_verified: true,
  });
  const room = await db.Room.create({
    hostel_id: hostel.id, room_number: `O${mobile.slice(-3)}`, floor: 1, room_type: 'single', sharing_type: 1, rent: 5000, status: 'vacant',
  });
  return db.Tenant.create({
    hostel_id: hostel.id, user_id: user.id, room_id: room.id, full_name: 'Ten Ant', monthly_rent: 5000, status: 'active', date_of_birth: dob,
  });
};

beforeAll(async () => {
  previousKey = process.env.VITA_LINK_SECRET;
  process.env.VITA_LINK_SECRET = KEY;
  hostel = await db.Hostel.create({
    owner_id: global.__erp.owner.id, name: 'Otp PG', code: 'OTPEYE01', address: 'x', city: 'Pune', state: 'MH', pincode: '411001', status: 'active',
    plan: 'gold', plan_status: 'active', plan_expires_at: dayjs().add(1, 'year').toDate(),
  });
  await require('../services/eyeLinkCode').ensureEyeLinkCode(hostel);
});
afterAll(() => {
  if (previousKey === undefined) delete process.env.VITA_LINK_SECRET;
  else process.env.VITA_LINK_SECRET = previousKey;
});

test('the owner gets one resident their own link, and no code route is left', async () => {
  const token = await login(global.__erp.owner.email, PASSWORD);
  const tenant = await addTenant('9811200001', '1998-01-01');
  const info = async () => (await request(app).get(`/api/tenants/${tenant.id}/face-enrollment`).query({ hostelId: hostel.id }).set(auth(token))).body.data;
  const mine = await info();
  expect(mine).toMatchObject({ name: 'Ten Ant', mobile: '9811200001', blocked_reason: null, link_code: hostel.eye_link_code, vita_eye: { enrolled: false } });
  expect(mine.invite).toMatch(/^9811200001\.\d{10}\.[\w-]{43}$/);
  expect((await call('/enroll-otp', { mobile: '9811200001', otp: '123456' })).status).toBe(404);
  await tenant.update({ status: 'inactive' });
  expect(await info()).toMatchObject({ link_code: null, invite: null, blocked_reason: expect.stringMatching(/current residents/) });
});

test('another owner cannot get the link', async () => {
  const tenant = await addTenant('9811200006', '1998-01-01');
  await db.User.create({
    email: 'outsider@eye-link.test', password: await hashPassword(PASSWORD), first_name: 'Out', last_name: 'Sider', role: 'owner', is_active: true, email_verified: true,
  });
  const res = await request(app).get(`/api/tenants/${tenant.id}/face-enrollment`).query({ hostelId: hostel.id }).set(auth(await login('outsider@eye-link.test', PASSWORD)));
  expect([403, 404]).toContain(res.status);
  expect(JSON.stringify(res.body)).not.toContain('invite');
});

test('Vita Eye learns whether someone is under 18, not their date of birth', async () => {
  await addTenant('9811200002', dayjs().subtract(18, 'year').add(1, 'day').format('YYYY-MM-DD'));
  await addTenant('9811200003', dayjs().subtract(18, 'year').format('YYYY-MM-DD'));
  await addTenant('9811200004', null);
  expect((await find('9811200002')).isMinor).toBe(true);
  expect((await find('9811200003')).isMinor).toBe(false);
  expect((await find('9811200004')).isMinor).toBeNull();
  expect(JSON.stringify(await find('9811200002'))).not.toMatch(/birth/);
});

test('erasing a face in Vita Eye removes the copy here', async () => {
  const tenant = await addTenant('9811200005', '1998-01-01');
  await call('/enrollments', { mobile: '9811200005', embedding: Array.from({ length: 16 }, (_, i) => i / 16), faceCount: 3 });
  const where = { hostel_id: hostel.id, person_type: 'resident', person_id: tenant.id };
  expect(await db.FaceEnrollment.count({ where })).toBe(1);
  expect((await call('/enrollments/erase', { mobile: '9811200005' })).body.data).toEqual({ revoked: 1 });
  expect(await db.FaceEnrollment.count({ where })).toBe(0);
  expect((await call('/enrollments/erase', { mobile: '9811200005' })).body.data).toEqual({ revoked: 0 });
});
