/** Room issues, jobs, guests and vacate requests for a PG that keeps its own database, like SkyIn. */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const db = require('../models');
const { hashPassword } = require('../helpers/password');
const { provisionHostelDatabase, dropHostelDatabase } = require('../services/hostelDatabase');
const { indiaDate } = require('../services/gateSync');

const fx = () => global.__erp;
const stamp = Date.now();

describe('Desk tickets, guests and notices in a separate PG database', () => {
  let hostel; let branch; let owner; let stranger; let tenant; let tenantRow; let worker; let desk; let outsider; let room; let photo;
  const user = async (role, tag) => db.User.create({
    first_name: tag, last_name: 'Desk', email: `${tag}.${stamp}@example.com`.toLowerCase(), phone: `9${String(stamp + tag.length * 7).slice(-9)}`,
    password: await hashPassword(PASSWORD), role, is_active: true, email_verified: true,
  });
  const call = (token, method, url, body) => {
    const req = request(app)[method](`/api${url}`).set(auth(token));
    return body ? req.send(body) : req;
  };
  const notes = (userId) => db.Notification.findAll({ where: { user_id: userId }, order: [['id', 'DESC']] });
  const raise = async (body = {}) => (await call(tenant.token, 'post', '/complaints', { title: 'Fan', description: 'Fan is not working', category: 'electric', ...body })).body.data;

  beforeAll(async () => {
    const people = {};
    for (const [role, tag] of [['owner', 'Ownera'], ['owner', 'Strangerab'], ['tenant', 'Tenantabc'], ['staff', 'Workerabcd'], ['staff', 'Deskabcdef'], ['staff', 'Outsiderabcde']]) {
      const row = await user(role, tag);
      people[tag] = { row, token: await login(row.email, PASSWORD) };
    }
    [owner, stranger, tenant, worker, desk, outsider] = Object.values(people);
    hostel = await db.Hostel.create({ ...(await db.Hostel.findByPk(fx().hostel.id)).get({ plain: true }), id: undefined, owner_id: owner.row.id, name: 'Branch PG', code: `BR${stamp}`, slug: null, eye_link_code: null, database_name: null });
    const made = await provisionHostelDatabase({ ...hostel.toJSON(), database_name: `vitastay_desk_${stamp}_test` });
    branch = made.models;
    await hostel.update({ database_name: made.databaseName });
    room = await branch.Room.create({ hostel_id: hostel.id, room_number: '212', floor: 2, room_type: 'double', capacity: 2, rent: 5000 });
    tenantRow = await branch.Tenant.create({ user_id: tenant.row.id, hostel_id: hostel.id, room_id: room.id, full_name: 'Branch Tenant', status: 'active', monthly_rent: 5000 });
    await db.Staff.create({ user_id: worker.row.id, hostel_id: hostel.id, first_name: 'Ravi', staff_role: 'maintenance' });
    await db.Staff.create({ user_id: desk.row.id, hostel_id: hostel.id, first_name: 'Desk', staff_role: 'reception', allowed_pages: ['maintenance', 'guests'] });
    await db.Staff.create({ user_id: outsider.row.id, hostel_id: fx().hostel.id, first_name: 'Other', staff_role: 'maintenance' });
    await require('../database/migrate-living-ops').ensureLivingOpsSchema(db.sequelize, () => {});
    await require('../database/migrate-preventive').ensurePreventiveSchema(db.sequelize, () => {});
    photo = path.join(os.tmpdir(), `desk-${stamp}.jpg`);
    fs.writeFileSync(photo, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  }, 60000);

  afterAll(async () => {
    if (photo) fs.unlinkSync(photo);
    const name = hostel.database_name;
    await hostel.update({ database_name: null });
    await dropHostelDatabase(name);
  });

  test('a tenant issue is worked by staff, checked by the tenant, and only then closed', async () => {
    const issue = await raise();
    expect(issue).toMatchObject({ status: 'open', hostel_id: hostel.id, tenant_id: tenantRow.id, room_id: room.id });
    expect((await notes(owner.row.id))[0].title).toBe('New room issue · Room 212');

    const list = (await call(owner.token, 'get', '/maintenance/tickets')).body.data;
    expect(list.rows.find((row) => row.kind === 'issue' && row.id === issue.id)).toMatchObject({ stage: 'new', tenant: { full_name: 'Branch Tenant' }, room: { room_number: '212' } });
    expect((await call(worker.token, 'get', '/maintenance/tickets')).body.data.rows).toHaveLength(0);
    expect((await call(worker.token, 'post', `/complaints/${issue.id}/status`, { status: 'in_progress' })).status).toBe(403);

    expect((await call(owner.token, 'post', `/complaints/${issue.id}/assign`, { assigned_to: outsider.row.id })).status).toBe(422);
    const people = (await call(owner.token, 'get', `/maintenance/assignees?hostelId=${hostel.id}`)).body.data;
    const ravi = people.find((row) => row.name.startsWith('Ravi'));
    expect((await call(owner.token, 'post', `/complaints/${issue.id}/assign`, { assigned_to: ravi.value })).status).toBe(200);
    expect((await notes(worker.row.id))[0].title).toBe('Complaint assigned to you');
    expect((await call(worker.token, 'get', '/dashboard/staff')).body.data.complaints).toHaveLength(1);
    expect((await call(worker.token, 'get', '/maintenance/tickets')).body.data.rows[0]).toMatchObject({ stage: 'assigned', assignee_name: expect.stringContaining('Ravi') });

    const step = (who, status, note) => call(who.token, 'post', `/complaints/${issue.id}/status`, { status, notes: note });
    expect((await step(tenant, 'closed')).status).toBe(403);
    expect((await step(worker, 'in_progress')).status).toBe(200);
    expect((await step(worker, 'resolved', 'Capacitor changed')).status).toBe(200);
    expect((await notes(owner.row.id))[0].title).toBe('Repair done, please check');
    expect((await step(worker, 'closed')).status).toBe(403);
    expect((await step(tenant, 'in_progress', 'Still slow')).body.data.stage).toBe('working');
    expect((await notes(owner.row.id))[0].title).toBe('Tenant says it is not fixed');
    expect((await step(worker, 'resolved')).status).toBe(200);
    expect((await step(tenant, 'closed')).body.data.stage).toBe('done');
    expect((await step(owner, 'resolved')).status).toBe(422);

    const seen = (await call(tenant.token, 'get', `/complaints/${issue.id}`)).body.data;
    expect(seen.timeline.map((row) => row.action).sort()).toEqual(['assigned', 'checked', 'completed', 'completed', 'created', 'in_progress', 'reopened'].sort());
  });

  test('another owner cannot see, change or create anything in this PG', async () => {
    const issue = await raise({ title: 'Tap' });
    expect((await call(stranger.token, 'get', `/complaints/${issue.id}?hostelId=${hostel.id}`)).status).toBe(404);
    expect((await call(stranger.token, 'post', `/complaints/${issue.id}/status`, { status: 'in_progress' })).status).toBe(404);
    expect((await call(stranger.token, 'delete', `/complaints/${issue.id}`)).status).toBe(404);
    expect((await call(stranger.token, 'post', '/maintenance', { hostel_id: hostel.id, title: 'X', type: 'other' })).status).toBe(403);
    expect((await call(stranger.token, 'post', '/maintenance/plans', { hostel_id: hostel.id, name: 'X', every_days: 3 })).status).toBe(403);
    expect((await call(stranger.token, 'get', '/maintenance/tickets')).body.data.rows).toHaveLength(0);
    expect((await call(owner.token, 'post', `/complaints/${issue.id}/status`, { status: 'rejected' })).status).toBe(422);
    expect((await call(desk.token, 'post', `/complaints/${issue.id}/status`, { status: 'rejected', notes: 'Duplicate' })).status).toBe(200);
  });

  test('a job is assigned, finished once, and its cost goes to this PG', async () => {
    const job = (await call(owner.token, 'post', '/maintenance', { hostel_id: hostel.id, title: 'Tank clean', type: 'other', status: 'completed', cost: 99999 })).body.data;
    expect(job).toMatchObject({ status: 'pending', stage: 'new' });
    expect(Number(job.cost)).toBe(0);
    const url = `/maintenance/${job.id}`;
    expect((await call(owner.token, 'post', `${url}/assign`, { assigned_to: worker.row.id })).status).toBe(200);
    expect((await notes(worker.row.id))[0].title).toBe('New job for you');
    expect((await call(worker.token, 'post', `${url}/status`, { status: 'in_progress' })).status).toBe(200);
    expect((await call(worker.token, 'post', `${url}/status`, { status: 'completed', cost: 900 })).status).toBe(403);
    expect((await call(desk.token, 'post', `${url}/status`, { status: 'completed', cost: 9000 })).status).toBe(422);
    expect((await call(desk.token, 'post', `${url}/quote`, { quoted_cost: 9000 })).body.data.approval_status).toBe('pending');
    expect((await call(desk.token, 'post', `${url}/approve`)).status).toBe(403);
    expect((await call(owner.token, 'post', `${url}/approve`)).status).toBe(200);
    expect((await call(worker.token, 'post', `${url}/status`, { status: 'completed' })).body.data.stage).toBe('done');
    expect((await call(owner.token, 'post', `${url}/complete`)).status).toBe(422);
    expect((await call(owner.token, 'post', `${url}/status`, { status: 'in_progress' })).status).toBe(422);
    const spent = await branch.Expense.findAll();
    expect(spent.map((row) => Number(row.amount))).toEqual([9000]);
    expect(await branch.FinanceTransaction.count()).toBe(1);
  });

  test('repeat servicing raises one job in this PG', async () => {
    const plan = (await call(owner.token, 'post', '/maintenance/plans', { hostel_id: hostel.id, name: 'RO', kind: 'ro', every_days: 30, next_on: '2026-01-01' })).body.data;
    const { runDue } = require('../services/preventivePlans');
    await runDue();
    await runDue();
    expect(await branch.Maintenance.count({ where: { title: 'RO' } })).toBe(1);
    expect((await db.PreventivePlan.findByPk(plan.id)).next_on > indiaDate()).toBe(true);
    expect((await call(stranger.token, 'delete', `/maintenance/plans/${plan.id}`)).status).toBe(404);
    expect((await call(owner.token, 'delete', `/maintenance/plans/${plan.id}`)).status).toBe(200);
  });

  test('a guest is approved, arrives and leaves in order', async () => {
    const guest = { visitor_name: 'Asha', visitor_phone: '9876543210', visitor_id_type: 'aadhar', visitor_id_number: '1234', purpose: 'Visit' };
    const noId = await call(tenant.token, 'post', '/visitors', { ...guest, visitor_id_number: '' });
    expect([noId.status, noId.body.message]).toEqual([422, 'Enter the guest ID number']);
    const made = (await call(tenant.token, 'post', '/visitors', { ...guest, status: 'checked_in' })).body.data;
    expect(made.status).toBe('pending');
    expect((await notes(owner.row.id))[0].title).toBe('New guest request');
    const url = `/visitors/${made.id}`;
    const go = (who, action) => call(who.token, 'post', `${url}/${action}`);
    expect((await go(stranger, 'approve')).status).toBe(404);
    expect((await go(worker, 'approve')).status).toBe(403);
    expect((await go(worker, 'checkin')).status).toBe(422);
    expect((await go(owner, 'approve')).status).toBe(200);
    expect((await notes(tenant.row.id))[0].message).toBe('Asha is approved.');
    expect((await go(owner, 'checkout')).status).toBe(422);
    expect((await go(worker, 'checkin')).body.data.status).toBe('checked_in');
    expect((await call(owner.token, 'delete', url)).status).toBe(422);
    expect((await go(worker, 'checkout')).body.data.out_time).toBeTruthy();
    expect((await go(owner, 'reject')).status).toBe(422);
    expect((await call(owner.token, 'delete', url)).status).toBe(200);
  });

  test('gate staff pick a resident, take a photo, and need the resident code', async () => {
    const residents = (await call(worker.token, 'get', '/visitors/residents')).body.data;
    expect(residents).toEqual([{ id: tenantRow.id, full_name: 'Branch Tenant', room_number: '212', hostel_id: hostel.id, hostel_name: 'Branch PG' }]);
    const form = (withPhoto) => {
      const req = request(app).post('/api/visitors').set(auth(worker.token)).field('tenant_id', String(tenantRow.id))
        .field('visitor_name', 'Kiran').field('visitor_phone', '9876543211').field('visitor_id_number', '55').field('purpose', 'Visit');
      return withPhoto ? req.attach('photo', photo) : req;
    };
    expect((await form(false)).status).toBe(422);
    const { visitor } = (await form(true)).body.data;
    const verify = (otp) => call(worker.token, 'post', `/visitors/${visitor.id}/verify-otp`, { otp });
    expect((await call(worker.token, 'post', `/visitors/${visitor.id}/checkin`)).status).toBe(422);
    for (let i = 0; i < 5; i += 1) expect((await verify('0000')).status).toBe(422);
    expect((await verify(visitor.debug_otp)).body.message).toMatch(/Send a new OTP/);
    expect((await call(worker.token, 'post', `/visitors/${visitor.id}/resend-otp`)).status).toBe(429);
    await branch.Visitor.update({ otp_expires_at: new Date() }, { where: { id: visitor.id } });
    const again = (await call(worker.token, 'post', `/visitors/${visitor.id}/resend-otp`)).body.data;
    expect((await verify(again.debug_otp)).body.data.status).toBe('checked_in');
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const real = (await form(true)).body.data;
    process.env.NODE_ENV = env;
    expect(JSON.stringify(real)).not.toMatch(/debug_otp|otp_hash/);
  });

  test('a tenant asks to vacate and the owner approves the date', async () => {
    await branch.RentPayment.create({
      tenant_id: tenantRow.id, hostel_id: hostel.id, amount: 5000, total_amount: 5000, paid_amount: 0, due_date: indiaDate(), month_year: indiaDate().slice(0, 7), status: 'pending', invoice_number: `D${stamp}`, receipt_number: `R${stamp}`,
    });
    const day = '2099-01-10';
    expect((await call(tenant.token, 'post', '/ops/notice', { last_day: '2020-01-01' })).status).toBe(422);
    expect((await call(tenant.token, 'post', '/ops/notice', { last_day: day })).status).toBe(201);
    expect((await call(tenant.token, 'post', '/ops/notice', { last_day: day })).status).toBe(422);
    const [ask] = (await call(owner.token, 'get', '/ops/notices')).body.data;
    expect(ask).toMatchObject({ last_day: day, outstanding: 5000, tenant: { full_name: 'Branch Tenant', room_number: '212' } });
    expect((await call(stranger.token, 'get', '/ops/notices')).body.data).toEqual([]);
    expect((await call(stranger.token, 'post', `/ops/notice/${ask.id}/approve`)).status).toBe(404);
    expect((await call(owner.token, 'post', `/ops/notice/${ask.id}/reject`, { reason: 'Come to office' })).status).toBe(200);
    expect((await tenantRow.reload()).move_out_date).toBeNull();
    const second = (await call(tenant.token, 'post', '/ops/notice', { last_day: day })).body.data;
    expect((await call(owner.token, 'post', `/ops/notice/${second.id}/approve`)).status).toBe(200);
    expect((await tenantRow.reload()).move_out_date).toBe(day);
    expect((await call(tenant.token, 'get', '/ops/notice/mine')).body.data).toMatchObject({ move_out_date: day, request: { status: 'approved' } });
  });

  test('the tenant home, rent and notices pages open for this PG', async () => {
    await branch.Notice.create({ hostel_id: hostel.id, title: 'Water off', content: 'Today', type: 'general', created_by: owner.row.id });
    expect((await call(tenant.token, 'get', '/dashboard/tenant')).body.data).toMatchObject({ profile: { full_name: 'Branch Tenant', room: { room_number: '212' } }, rentDue: { total_amount: '5000.00' } });
    const [bill] = (await call(tenant.token, 'get', '/rent')).body.data;
    expect(Number(bill.total_amount)).toBe(5000);
    expect((await call(tenant.token, 'get', `/rent/${bill.id}`)).status).toBe(200);
    expect((await call(tenant.token, 'get', '/notices')).body.data.map((row) => row.title)).toEqual(['Water off']);
  });
});
