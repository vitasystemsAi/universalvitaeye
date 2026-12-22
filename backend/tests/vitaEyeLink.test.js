/**
 * Vita Stay → Vita Eye tenant link: the 12-digit hostel code, the stale-code reason,
 * and the hostel-id lookup Vita Eye uses to refresh a changed code.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;
const KEY = 'test-vita-link-key';

describe('Vita Eye link', () => {
  jest.setTimeout(60000);
  let previousKey;
  let hostel;
  let ownerToken;
  let staffToken;

  beforeAll(async () => {
    previousKey = process.env.VITA_LINK_SECRET;
    process.env.VITA_LINK_SECRET = KEY;
    ownerToken = await login(fx().owner.email, PASSWORD);
    staffToken = await login(fx().staffUser.email, PASSWORD);
    const { Hostel } = require('../models');
    hostel = await Hostel.create({
      owner_id: fx().owner.id,
      name: 'Eye Link PG',
      code: 'EYELNK01',
      address: '1 Link Lane',
      city: 'Pune',
      state: 'MH',
      pincode: '411001',
      status: 'active',
    });
    await require('../services/eyeLinkCode').ensureEyeLinkCode(hostel);
    await hostel.reload();
  });

  afterAll(async () => {
    if (previousKey === undefined) delete process.env.VITA_LINK_SECRET;
    else process.env.VITA_LINK_SECRET = previousKey;
    const { Hostel } = require('../models');
    if (hostel?.id) await Hostel.destroy({ where: { id: hostel.id }, force: true }).catch(() => {});
  });

  const linked = (path) => request(app).get(`/api/integrations/vita-eye${path}`).set('X-Vita-Link-Key', KEY);

  it('needs the shared link key', async () => {
    const res = await request(app).get(`/api/integrations/vita-eye/${hostel.eye_link_code}`);
    expect(res.status).toBe(401);
  });

  it('finds the hostel by its code', async () => {
    const res = await linked(`/${hostel.eye_link_code}`);
    expect(res.status).toBe(200);
    expect(res.body.data.hostelId).toBe(hostel.id);
  });

  it('marks an unknown code so Vita Eye can tell it from a missing tenant', async () => {
    const unknown = hostel.eye_link_code === '000000000000' ? '000000000001' : '000000000000';
    const res = await linked(`/${unknown}/tenants?q=ab`);
    expect(res.status).toBe(404);
    expect(res.body.errors).toEqual({ reason: 'link_code_unknown' });

    const tenant = await linked(`/${hostel.eye_link_code}/tenants/999999999`);
    expect(tenant.status).toBe(404);
    expect(tenant.body.errors).toBeFalsy();
  });

  it('returns the current code by hostel id after the code changes', async () => {
    await hostel.update({ eye_link_code: null });
    const res = await linked(`/hostels/${hostel.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.name).toBe('Eye Link PG');
    expect(res.body.data.linkCode).toMatch(/^\d{12}$/);
    await hostel.reload();
    expect(hostel.eye_link_code).toBe(res.body.data.linkCode);

    expect((await linked('/hostels/0')).status).toBe(404);
  });

  it('finds a tenant by exact mobile for QR self-enrollment', async () => {
    const { getModelsForHostel } = require('../helpers/hostelContext');
    const { User } = require('../models');
    const { hashPassword } = require('../helpers/password');
    const ctx = await getModelsForHostel(hostel);
    const phone = '9876500123';
    const user = await User.create({
      email: `eye-mobile-${Date.now()}@test.vitastay.local`,
      password: await hashPassword(PASSWORD),
      first_name: 'Qr',
      last_name: 'Tenant',
      phone,
      role: 'tenant',
      is_active: true,
      email_verified: true,
    });
    const room = await ctx.models.Room.create({
      hostel_id: hostel.id,
      room_number: 'Q1',
      floor: 1,
      room_type: 'single',
      sharing_type: 1,
      rent: 5000,
      status: 'vacant',
    });
    await ctx.models.Tenant.create({
      hostel_id: hostel.id,
      user_id: user.id,
      room_id: room.id,
      full_name: 'Qr Tenant',
      monthly_rent: 5000,
      status: 'active',
    });

    const hit = await linked(`/${hostel.eye_link_code}/tenants?mobile=${phone}`);
    expect(hit.status).toBe(200);
    expect(hit.body.data).toHaveLength(1);
    expect(hit.body.data[0].name).toBe('Qr Tenant');
    expect(hit.body.data[0].roomNumber).toBe('Q1');
    expect(String(hit.body.data[0].mobile || '')).toMatch(/9876500123$/);

    const miss = await linked(`/${hostel.eye_link_code}/tenants?mobile=9000000000`);
    expect(miss.status).toBe(200);
    expect(miss.body.data).toEqual([]);
  });

  it('shows the code to the owner but not to staff', async () => {
    const owner = await request(app).get(`/api/hostels/${hostel.id}`).set(auth(ownerToken));
    expect(owner.status).toBe(200);
    expect(owner.body.data.eye_link_code).toMatch(/^\d{12}$/);

    const staff = await request(app).get(`/api/hostels/${hostel.id}`).set(auth(staffToken));
    if (staff.status === 200) expect(staff.body.data.eye_link_code).toBeUndefined();
  });
});
