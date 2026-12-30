/**
 * A tenant leaving and coming back: Vacate, the automatic vacate, the archive and Rejoin.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { hashPassword } = require('../helpers/password');
const { generateForDatabase, nextCycleAfter } = require('../services/rentCycle');
const { runAutoVacate } = require('../services/autoVacateService');

const day = (n) => dayjs().add(n, 'day').format('YYYY-MM-DD');
const month = dayjs().format('YYYY-MM');
let master; let db; let hostel; let room; let owner; let outsider;
let seq = 200;

const person = async (role) => {
  seq += 1;
  return master.User.create({
    email: `${role}${seq}@vacate.test`, password: await hashPassword(PASSWORD), first_name: role, last_name: 'X', role, is_active: true, email_verified: true, phone: `9876512${seq}`,
  });
};
const freeBed = () => { seq += 1; return db.Bed.create({ room_id: room.id, hostel_id: hostel.id, bed_number: `B${seq}`, status: 'vacant' }); };
const stayIn = async (bed, values = {}) => {
  const user = await person('tenant');
  const tenant = await db.Tenant.create({
    user_id: user.id, hostel_id: hostel.id, room_id: bed.room_id, bed_id: bed.id, full_name: `Guest ${seq}`, monthly_rent: 5000, deposit_amount: 3000, status: 'active', bio_id: seq, move_in_date: dayjs().subtract(3, 'month').startOf('month').format('YYYY-MM-DD'), rent_due_day: 1, next_rent_due_date: dayjs().add(1, 'month').startOf('month').format('YYYY-MM-DD'), ...values,
  });
  await bed.update({ status: 'occupied' });
  await db.BedAssignment.create({ bed_id: bed.id, tenant_id: tenant.id, status: 'active' });
  return { tenant, user, bed };
};
const bill = (tenant, values = {}) => {
  seq += 1;
  return db.RentPayment.create({
    tenant_id: tenant.id, hostel_id: hostel.id, amount: 5000, total_amount: 5000, paid_amount: 0, due_date: `${month}-01`, status: 'pending', receipt_number: `RV${seq}`, invoice_number: `IV${seq}`, month_year: month, notes: 'Monthly rent for test', ...values,
  });
};
const query = () => ({ hostelId: hostel.id, source: 'branch' });
const call = (method, tenant, path = '', body = {}, token = owner) => request(app)[method](`/api/tenants/${tenant.id}${path}`).query(query()).set(auth(token)).send(body);
const vacate = (tenant, body, token) => call('post', tenant, '/deactivate', body, token);
const rejoin = (tenant, body, token) => call('post', tenant, '/rejoin', body, token);
const bills = (tenant) => db.RentPayment.findAll({ where: { tenant_id: tenant.id }, order: [['month_year', 'ASC']] });

beforeAll(async () => {
  master = require('../models');
  db = master;
  hostel = await master.Hostel.create({
    owner_id: global.__erp.owner.id, name: 'Vacate House', code: 'VAC001', address: 'x', city: 'x', state: 'x', pincode: '560001', total_floors: 1, capacity: 40, status: 'active',
  });
  // Real PGs keep their own database. Where the test user may not create one, the shared database is used.
  const HD = require('../services/hostelDatabase');
  try {
    const made = await HD.provisionHostelDatabase(hostel);
    await hostel.reload();
    if (!hostel.database_name) await hostel.update({ database_name: made?.databaseName || made });
    global.__erpIsolatedDb = hostel.database_name;
    db = (await HD.getHostelConnection(hostel.database_name)).models;
    await require('../database/migrate-rent-month').ensureRentMonthSchema(db.Tenant.sequelize, () => {});
  } catch (err) {
    if (!/denied/i.test(err.message)) throw err;
    await hostel.update({ database_name: null });
  }
  room = await db.Room.create({
    hostel_id: hostel.id, room_number: '101', floor: 1, room_type: 'single', sharing_type: 1, rent: 5000, status: 'occupied',
  });
  owner = await login(global.__erp.owner.email, PASSWORD);
  outsider = await login((await person('owner')).email, PASSWORD);
}, 90000);

test('vacate archives the tenant, frees the bed, closes the login and records who did it', async () => {
  const { tenant, user, bed } = await stayIn(await freeBed());
  const due = await bill(tenant);
  expect((await vacate(tenant)).status).toBe(409);
  await due.update({ status: 'paid', paid_amount: 5000 });
  expect((await vacate(tenant)).status).toBe(200);
  await Promise.all([tenant.reload(), user.reload(), bed.reload()]);
  expect([tenant.status, tenant.bed_id, tenant.move_out_date, user.is_active, bed.status]).toEqual(['inactive', null, day(0), false, 'vacant']);
  const { body } = await call('get', tenant);
  expect(body.data.stay_events).toEqual([expect.objectContaining({ kind: 'vacated', by: 'Test Owner', place: `Room 101, Bed ${bed.bed_number}` })]);
});

test('another owner cannot read, vacate, rejoin, extend or delete my tenant', async () => {
  const { tenant } = await stayIn(await freeBed());
  const tries = [['get', '/dues'], ['get', '/payments'], ['get', '/access-log'], ['get', '/deposit'], ['get', '/rejoin'], ['post', '/deactivate'], ['post', '/extend-stay']];
  for (const [method, path] of tries) expect([path, (await call(method, tenant, path, {}, outsider)).status]).toEqual([path, 404]);
  await vacate(tenant);
  expect((await rejoin(tenant, {}, outsider)).status).toBe(404);
  expect((await call('delete', tenant, '', {}, outsider)).status).toBe(404);
  await tenant.reload();
  expect(tenant.status).toBe('inactive');
});

test('waiving keeps the money received and the reason', async () => {
  const { tenant } = await stayIn(await freeBed());
  await bill(tenant, { paid_amount: 2000, status: 'partial' });
  const older = await bill(tenant, { month_year: '2026-01', due_date: '2026-01-01' });
  expect((await vacate(tenant, { waive_dues: true, waive_reason: 'others' })).status).toBe(400);
  const res = await vacate(tenant, { waive_dues: true, waive_reason: 'others', waive_note: 'Family emergency' });
  expect(res.body.data.waived).toBe(8000);
  const rows = await bills(tenant);
  expect(rows.map((row) => [row.id === older.id, row.status, Number(row.total_amount), Number(row.paid_amount)]))
    .toEqual([[true, 'cancelled', 5000, 0], [false, 'paid', 2000, 2000]]);
  rows.forEach((row) => expect(row.notes).toMatch(/Waived ₹\d+\.00: Family emergency/));
});

test('refund and move-out date are checked', async () => {
  const { tenant } = await stayIn(await freeBed());
  expect((await vacate(tenant, { deposit_returned: true, deposit_returned_amount: 99999 })).status).toBe(422);
  expect((await vacate(tenant, { deposit_returned: true, deposit_returned_amount: 0 })).status).toBe(422);
  expect((await vacate(tenant, { move_out_date: day(1) })).status).toBe(422);
  expect((await vacate(tenant, { move_out_date: '2020-01-01' })).status).toBe(422);
  expect((await vacate(tenant, { move_out_date: '2026-02-31' })).status).toBe(422);
  await tenant.reload();
  expect(tenant.status).toBe('active');
  expect((await vacate(tenant, { deposit_returned: true, deposit_returned_amount: 2500 })).status).toBe(200);
  await tenant.reload();
  expect(Number(tenant.deposit_amount)).toBe(500);
});

test('rejoin after months away starts rent from the rejoin date', async () => {
  const { tenant, user, bed } = await stayIn(await freeBed(), { next_rent_due_date: dayjs().subtract(3, 'month').format('YYYY-MM-DD') });
  await vacate(tenant);
  await tenant.update({ move_out_date: day(-100) });
  expect((await rejoin(tenant, { rejoin_date: day(1) })).status).toBe(422);
  expect((await rejoin(tenant, { rejoin_date: day(-101) })).status).toBe(422);
  const res = await rejoin(tenant, { rejoin_date: day(0) });
  expect(res.status).toBe(200);
  await Promise.all([tenant.reload(), user.reload(), bed.reload()]);
  expect([tenant.status, tenant.bed_id, tenant.move_in_date, tenant.move_out_date, user.is_active, bed.status])
    .toEqual(['active', bed.id, day(0), null, true, 'occupied']);
  await generateForDatabase(db);
  expect((await bills(tenant)).map((row) => row.due_date)).toEqual([day(0)]);
});

// Dates are set from today, not the 1st: rent is raised two days early, so a next due date on the 1st moves at month end.
test('rejoin inside a month already billed carries on, without a second bill', async () => {
  const joined = dayjs().subtract(3, 'month').format('YYYY-MM-DD');
  const next = nextCycleAfter(day(0), dayjs(joined).date()).format('YYYY-MM-DD');
  const { tenant } = await stayIn(await freeBed(), { move_in_date: joined, rent_due_day: dayjs(joined).date(), next_rent_due_date: next });
  await bill(tenant, { due_date: day(0), paid_amount: 5000, status: 'paid' });
  expect((await vacate(tenant)).status).toBe(200);
  expect((await rejoin(tenant)).status).toBe(200);
  await tenant.reload();
  expect([tenant.status, tenant.move_in_date, tenant.next_rent_due_date]).toEqual(['active', joined, next]);
  expect(await bills(tenant)).toHaveLength(1);
});

test('rejoin two days before the next due date raises that bill once and moves the due date on', async () => {
  const joined = dayjs(day(2)).subtract(3, 'month').format('YYYY-MM-DD');
  const last = dayjs(day(2)).subtract(1, 'month');
  const { tenant } = await stayIn(await freeBed(), { move_in_date: joined, rent_due_day: dayjs(joined).date(), next_rent_due_date: day(2) });
  await bill(tenant, { due_date: last.format('YYYY-MM-DD'), month_year: last.format('YYYY-MM'), paid_amount: 5000, status: 'paid' });
  expect((await vacate(tenant)).status).toBe(200);
  expect((await rejoin(tenant)).status).toBe(200);
  await generateForDatabase(db);
  await tenant.reload();
  expect([tenant.move_in_date, tenant.next_rent_due_date]).toEqual([joined, nextCycleAfter(day(2), dayjs(joined).date()).format('YYYY-MM-DD')]);
  expect((await bills(tenant)).map((row) => [row.due_date, row.status])).toEqual([[last.format('YYYY-MM-DD'), 'paid'], [day(2), 'pending']]);
});

test('rejoin after a full waiver in the same month bills the month again', async () => {
  const { tenant } = await stayIn(await freeBed());
  await bill(tenant);
  await vacate(tenant, { waive_dues: true, waive_reason: 'left_without_info' });
  await rejoin(tenant);
  expect((await bills(tenant)).filter((row) => row.month_year === month).map((row) => row.status).sort()).toEqual(['cancelled', 'pending']);
});

test('when the old bed is taken, rejoin needs another free bed', async () => {
  const bed = await freeBed();
  const { tenant } = await stayIn(bed);
  await vacate(tenant);
  await stayIn(bed);
  const other = await freeBed();
  const options = (await call('get', tenant, '/rejoin')).body.data;
  expect(options.last_bed_id).toBeNull();
  expect(options.vacant_beds.map((row) => row.id)).toContain(other.id);
  expect((await rejoin(tenant)).status).toBe(409);
  expect((await rejoin(tenant, { bed_id: bed.id })).status).toBe(409);
  const twice = await Promise.all([rejoin(tenant, { bed_id: other.id }), rejoin(tenant, { bed_id: other.id })]);
  expect(twice.filter((res) => res.status === 200)).toHaveLength(1);
  await tenant.reload();
  expect([tenant.status, tenant.bed_id]).toEqual(['active', other.id]);
});

test('an archived tenant cannot be given a bed or made active by editing', async () => {
  const { tenant, bed } = await stayIn(await freeBed());
  await vacate(tenant);
  expect((await call('put', tenant, '', { bed_id: bed.id, room_id: room.id })).status).toBe(400);
  expect((await call('put', tenant, '', { status: 'active' })).status).toBe(400);
  expect((await call('put', tenant, '', { status: 'inactive', bed_id: '', room_id: '', city: 'Pune' })).status).toBe(200);
  // A bed left behind by the old behaviour is freed when the record is deleted.
  await tenant.update({ bed_id: bed.id, room_id: room.id });
  await bed.update({ status: 'occupied' });
  expect((await call('delete', tenant)).status).toBe(200);
  await bed.reload();
  expect(bed.status).toBe('vacant');
});

test('adding an archived person again points to Rejoin, and works once they are deleted', async () => {
  const { tenant, user } = await stayIn(await freeBed());
  const add = () => request(app).post('/api/tenants').set(auth(owner)).send({ hostel_id: hostel.id, full_name: 'Same Person', phone: user.phone, move_in_date: day(0) });
  const phone = user.phone;
  expect((await add()).body.message).toBe('Phone already exists');
  await vacate(tenant);
  const refused = await add();
  expect([refused.status, refused.body.errors.archived_tenant.id]).toEqual([409, tenant.id]);
  expect(refused.body.message).toMatch(/Rejoin/);
  await call('delete', tenant);
  expect((await add()).status).toBe(201);
  expect(await master.User.count({ where: { phone } })).toBe(1);
});

test('a vacate intimation leaves the other details alone', async () => {
  const { tenant } = await stayIn(await freeBed(), { is_student: true, same_as_permanent: false });
  await call('put', tenant, '', { move_out_date: day(5) });
  await tenant.reload();
  expect([tenant.move_out_date, tenant.is_student, tenant.same_as_permanent]).toEqual([day(5), true, false]);
});

test('the automatic vacate waits for unpaid rent and tells the owner once', async () => {
  const owing = await stayIn(await freeBed(), { move_out_date: day(0) });
  const due = await bill(owing.tenant, { due_date: day(0) });
  const clear = await stayIn(await freeBed(), { move_out_date: day(0) });
  const early = await bill(clear.tenant, { due_date: day(2), month_year: dayjs().add(2, 'day').format('YYYY-MM') });
  await runAutoVacate();
  await runAutoVacate();
  await Promise.all([owing.tenant.reload(), clear.tenant.reload(), early.reload()]);
  expect([owing.tenant.status, clear.tenant.status, early.status]).toEqual(['active', 'inactive', 'cancelled']);
  const notes = await master.Notification.findAll({ where: { user_id: global.__erp.owner.id, title: 'Vacate date reached with rent unpaid' } });
  expect(notes.filter((row) => row.message.includes(owing.tenant.full_name))).toHaveLength(1);
  await due.update({ status: 'paid', paid_amount: 5000 });
  await runAutoVacate();
  await owing.tenant.reload();
  expect(owing.tenant.status).toBe('inactive');
});
