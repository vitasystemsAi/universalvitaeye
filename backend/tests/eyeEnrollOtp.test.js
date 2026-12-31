/** The code for face self-registration goes to the mobile on file, and an erased face leaves Vita Stay too. */
jest.mock('../services/smsService', () => ({ sendSms: jest.fn(async () => ({ success: true })), isConfigured: () => true }));
const dayjs = require('dayjs');
const { request, app } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { hashPassword } = require('../helpers/password');
const { sendSms } = require('../services/smsService');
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
beforeEach(() => sendSms.mockClear());

test('the code goes only to a mobile registered at this PG', async () => {
  await addTenant('9811200001', '1998-01-01');
  expect((await call('/enroll-otp', { mobile: '9811200001', otp: '123456' })).body.data).toEqual({ registered: true, sent: true });
  expect(sendSms).toHaveBeenCalledWith({ to: '9811200001', text: expect.stringContaining('123456') });
  sendSms.mockClear();
  expect((await call('/enroll-otp', { mobile: '9811299999', otp: '123456' })).body.data).toEqual({ registered: false, sent: false });
  expect(sendSms).not.toHaveBeenCalled();
  expect((await call('/enroll-otp', { mobile: '9811200001', otp: 'hello' })).status).toBe(422);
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
