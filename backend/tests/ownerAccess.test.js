/**
 * One owner must not reach another owner's PG, its records or its people, on any route.
 * Both PGs live in the main database here, where a missing check would leak.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('owner access', () => {
  let db;
  let mine;
  let theirs;
  let other;
  let otherPg;
  const day = dayjs().format('YYYY-MM-DD');
  const send = (method, path, token, body) => request(app)[method](`/api${path}`).set(auth(token)).send(body);

  beforeAll(async () => {
    db = require('../models');
    const { hashPassword } = require('../helpers/password');
    other = await db.User.create({
      email: 'access-other@test.vitastay.local', password: await hashPassword(PASSWORD), first_name: 'Other', last_name: 'Owner', role: 'owner', is_active: true, email_verified: true, phone: '9876500188',
    });
    otherPg = await db.Hostel.create({
      owner_id: other.id, name: 'Access Other PG', code: 'ACC001', address: '1 Road', city: 'Pune', state: 'Maharashtra', pincode: '411001', total_floors: 1, capacity: 2, status: 'active',
    });
    mine = await login(fx().owner.email, PASSWORD);
    theirs = await login(other.email, PASSWORD);
  });

  test('an owner cannot reset or lock an account outside their PGs', async () => {
    const admin = await db.User.create({
      email: 'access-admin@test.vitastay.local', password: 'x', first_name: 'A', last_name: 'B', role: 'super_admin', is_active: true,
    });
    for (const id of [admin.id, fx().owner.id, fx().tenantUser.id]) {
      expect((await send('post', `/settings/users/${id}/reset-password`, theirs, { newPassword: 'Another123!' })).status).toBe(404);
      expect((await send('patch', `/settings/users/${id}/lock`, theirs, { is_locked: true })).status).toBe(404);
    }
    await admin.reload();
    expect(admin.password).toBe('x');
    const own = await send('patch', `/settings/users/${fx().tenantUser.id}/lock`, mine, { is_locked: false });
    expect(own.status).toBe(200);
  });

  test('an owner cannot give a supervisor another owner\'s PG, or take their supervisor', async () => {
    const made = await send('post', '/settings/supervisors', theirs, {
      email: 'access-sup@test.vitastay.local', password: PASSWORD, first_name: 'S', last_name: 'V', hostelIds: [fx().hostel.id],
    });
    expect(made.status).toBe(403);
    const sup = await db.User.create({ email: 'access-sup2@test.vitastay.local', password: 'x', first_name: 'S', last_name: 'V', role: 'supervisor' });
    await db.SupervisorHostel.create({ supervisor_id: sup.id, hostel_id: fx().hostel.id });
    expect((await send('patch', `/settings/supervisors/${sup.id}`, theirs, { hostelIds: [otherPg.id] })).status).toBe(404);
    expect(await db.SupervisorHostel.count({ where: { supervisor_id: sup.id, hostel_id: fx().hostel.id } })).toBe(1);
  });

  test('expenses, stock and notices stay inside their PG', async () => {
    const hostel_id = fx().hostel.id;
    const cases = [
      ['/expenses', { hostel_id, category: 'water', amount: 10, expense_date: day }, { amount: 20 }],
      ['/inventory', { hostel_id, name: 'Bucket', category: 'buckets', quantity: 3 }, { name: 'Changed' }],
      ['/notices', { hostel_id, title: 'Hello', content: 'World' }, { title: 'Changed' }],
    ];
    for (const [path, body, change] of cases) {
      expect((await send('post', path, theirs, body)).status).toBe(403);
      const made = await send('post', path, mine, body);
      expect(made.status).toBe(201);
      const one = `${path}/${made.body.data.id}`;
      expect((await request(app).get(`/api${one}`).set(auth(theirs))).status).toBe(404);
      expect((await send('put', one, theirs, change)).status).toBe(404);
      expect((await send('delete', one, theirs)).status).toBe(404);
      const list = await request(app).get(`/api${path}`).set(auth(theirs)).query({ limit: 100 });
      expect(list.body.data.some((row) => row.hostel_id === hostel_id)).toBe(false);
      expect((await send('put', one, mine, change)).status).toBe(200);
      expect((await send('delete', one, mine)).status).toBe(200);
    }
  });

  test('naming my own PG does not open another PG\'s room, tenant or bed', async () => {
    const hostel_id = otherPg.id;
    const room = fx().doubleRoom;
    const bed = await db.Bed.findOne({ where: { room_id: room.id, status: 'vacant' } })
      || await db.Bed.create({ room_id: room.id, bed_number: 'Z', status: 'vacant' });
    const q = `?hostelId=${hostel_id}`;
    for (const query of ['', q]) {
      expect((await request(app).get(`/api/rooms/${room.id}${query}`).set(auth(theirs))).status).toBe(404);
      expect((await send('put', `/rooms/${room.id}${query}`, theirs, { rent: 1 })).status).toBe(404);
      expect((await send('patch', `/rooms/${room.id}/active${query}`, theirs, { is_active: false })).status).toBe(404);
      expect((await request(app).get(`/api/beds/room/${room.id}${query}`).set(auth(theirs))).body.data).toEqual([]);
      const pending = await request(app).get(`/api/rent/pending${query}`).set(auth(theirs));
      expect(pending.body.data.some((row) => row.hostel_id === fx().hostel.id)).toBe(false);
    }
    expect((await send('post', `/tenants/${fx().tenant.id}/check-in`, theirs, { hostel_id })).status).not.toBe(200);
    expect((await send('post', '/rent/charges', theirs, { hostel_id, tenant_id: fx().tenant.id, amount: 5 })).status).toBe(404);
    const added = await send('post', '/tenants', theirs, {
      hostel_id, full_name: 'Wrong Bed', phone: '9876500177', room_id: room.id, bed_id: bed.id, move_in_date: day, monthly_rent: 100,
    });
    expect([added.status, added.body.message]).toEqual([404, 'Selected bed not found in this room']);
    await bed.reload();
    expect(bed.status).toBe('vacant');
  });

  test('an owner can approve a leave request from their own tenant only', async () => {
    const leave = await db.LeaveRequest.create({ tenant_id: fx().tenant.id, start_date: day, end_date: day, reason: 'Home', status: 'pending' });
    expect((await send('post', `/leave/${leave.id}/approve`, theirs, {})).status).toBe(404);
    expect((await send('post', `/leave/${leave.id}/approve`, mine, {})).status).toBe(200);
    await leave.reload();
    expect(leave.status).toBe('approved');
    const own = await db.Tenant.create({ user_id: other.id, hostel_id: otherPg.id, move_in_date: day, monthly_rent: 1, status: 'active' });
    const theirLeave = await db.LeaveRequest.create({ tenant_id: own.id, start_date: day, end_date: day, reason: 'Home', status: 'pending' });
    expect((await send('put', `/leave/${theirLeave.id}`, theirs, { tenant_id: fx().tenant.id, reason: 'Trip' })).status).toBe(200);
    await theirLeave.reload();
    expect([theirLeave.tenant_id, theirLeave.reason]).toEqual([own.id, 'Trip']);
  });

  test('a tenant asks for leave for themselves only', async () => {
    const tenantToken = await login(fx().tenantUser.email, PASSWORD);
    const user = await db.User.create({ email: 'access-tenant@test.vitastay.local', password: 'x', first_name: 'O', last_name: 'T', role: 'tenant' });
    const someone = await db.Tenant.create({ user_id: user.id, hostel_id: otherPg.id, move_in_date: day, monthly_rent: 1, status: 'active' });
    const asked = await send('post', '/leave', tenantToken, { tenant_id: someone.id, start_date: day, end_date: day, reason: 'Home' });
    expect([asked.status, asked.body.data.tenant_id]).toEqual([201, fx().tenant.id]);
    const backwards = await send('post', '/leave', tenantToken, { start_date: '2027-02-05', end_date: '2027-02-01', reason: 'Home' });
    expect(backwards.status).toBe(422);
    const byOwner = await send('post', '/leave', theirs, { hostel_id: otherPg.id, tenant_id: fx().tenant.id, start_date: day, end_date: day, reason: 'x' });
    expect(byOwner.status).toBe(404);
  });

  test('stock cannot go below what is there', async () => {
    const made = await send('post', '/inventory', mine, { hostel_id: fx().hostel.id, name: 'Lamp', category: 'other', quantity: 3 });
    const path = `/inventory/${made.body.data.id}/adjust`;
    for (const quantity of [4, -1, 'two', null]) {
      expect((await send('post', path, mine, { type: 'out', quantity })).status).toBe(422);
    }
    const out = await send('post', path, mine, { type: 'out', quantity: '2' });
    expect([out.status, out.body.data.quantity]).toEqual([200, 1]);
  });

  test('staff work only the pages their owner gave them, in their own PG', async () => {
    const password = await require('../helpers/password').hashPassword(PASSWORD);
    const staffer = async (tag, allowed_pages) => {
      const user = await db.User.create({ email: `access-${tag}@test.vitastay.local`, password, first_name: tag, last_name: 'S', role: 'staff', is_active: true, email_verified: true });
      await db.Staff.create({ user_id: user.id, hostel_id: fx().hostel.id, first_name: tag, staff_role: 'other', allowed_pages });
      return login(user.email, PASSWORD);
    };
    const get = async (token, path) => (await request(app).get(`/api${path}`).set(auth(token))).status;
    const guests = await staffer('guests', ['guests']);
    for (const path of ['/expenses', '/tenants', '/rooms', '/staff', '/revenue', '/reports/occupancy']) expect([path, await get(guests, path)]).toEqual([path, 403]);
    expect((await send('delete', `/tenants/${fx().tenant.id}`, guests)).status).toBe(403);
    expect((await send('post', `/tenants/${fx().tenant.id}/deactivate`, guests, {})).status).toBe(403);
    expect(await get(guests, '/visitors')).toBe(200);

    const books = await staffer('books', ['expenses', 'attendance']);
    const bill = { category: 'maintenance', amount: 10, expense_date: day, description: 'x' };
    expect((await send('post', '/expenses', books, { ...bill, hostel_id: fx().hostel.id })).status).toBe(201);
    expect((await send('post', '/expenses', books, { ...bill, hostel_id: otherPg.id })).status).toBe(403);
    expect(await get(books, '/staff')).toBe(200);
    const someone = await db.Staff.findOne({ where: { hostel_id: fx().hostel.id } });
    expect((await send('delete', `/staff/${someone.id}`, books)).status).toBe(403);
  });

  test('a notice for all PGs reaches every PG of that owner and no other', async () => {
    const second = await db.Hostel.create({ ...otherPg.get({ plain: true }), id: undefined, name: 'Access Second PG', code: 'ACC002', slug: null, eye_link_code: null });
    expect((await send('post', '/notices', theirs, { title: 'To all', content: 'x', type: 'general' })).status).toBe(201);
    const rows = await db.Notice.findAll({ where: { title: 'To all' } });
    expect(rows.map((row) => row.hostel_id).sort()).toEqual([otherPg.id, second.id].sort());
  });
});
