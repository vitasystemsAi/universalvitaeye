/**
 * BIC-067 housekeeping, 068 selfie, 069 roster, 070 mess, 071 meters,
 * 072 water, 073 laundry, 074 room QR, 076 inspection, 077 notice.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-067 to BIC-077 living ops', () => {
  let ownerToken;
  let tenantToken;

  beforeAll(async () => {
    const { ensureLivingOpsSchema } = require('../database/migrate-living-ops');
    await ensureLivingOpsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
  });

  test('BIC-067 a finished checklist marks the room clean and the other room missed', async () => {
    const today = dayjs().format('YYYY-MM-DD');
    const done = await request(app).post('/api/ops/checklists').set(auth(ownerToken)).send({
      room_id: fx().doubleRoom.id,
      items: { bed: true, dustbin: true, bathroom: true },
      photo_path: 'uploads/room-101.jpg',
      run_date: today,
    });
    expect(done.status).toBe(201);
    expect(done.body.data.cleaning_status).toBe('clean');
    const missed = await request(app).get('/api/ops/checklists/missed')
      .set(auth(ownerToken)).query({ hostelId: fx().hostel.id, date: today });
    expect(missed.body.data.missed.map((row) => row.id)).toContain(fx().singleRoom.id);
    expect(missed.body.data.missed.map((row) => row.id)).not.toContain(fx().doubleRoom.id);
  });

  test('BIC-068 selfie inside the pin is ok and a far pin is outside', async () => {
    await fx().hostel.update({ latitude: 12.9716, longitude: 77.5946 });
    const near = await request(app).post('/api/ops/attendance/selfie').set(auth(ownerToken)).send({
      staff_id: fx().staff.id, photo_path: 'uploads/selfie.jpg', latitude: 12.9716, longitude: 77.5946,
    });
    expect(near.status).toBe(200);
    expect(near.body.data.geo_flag).toBe('ok');
    const far = await request(app).post('/api/ops/attendance/selfie').set(auth(ownerToken)).send({
      staff_id: fx().staff.id, photo_path: 'uploads/selfie.jpg', latitude: 13.1, longitude: 77.6,
    });
    expect(far.body.data.geo_flag).toBe('outside');
  });

  test('BIC-069 handover notifies the next shift', async () => {
    const today = dayjs().format('YYYY-MM-DD');
    const roster = await request(app).post('/api/ops/roster').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, staff_id: fx().staff.id, shift: 'night', on_date: today,
    });
    expect(roster.status).toBe(201);
    const note = await request(app).post('/api/ops/handover').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, shift: 'morning', note: 'Tank empty, plumber at 6',
    });
    expect(note.body.data.notified).toBe(1);
  });

  test('BIC-070 skip is once and an extra plate lands on the open invoice', async () => {
    const menu = await request(app).post('/api/ops/menu').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id,
      week_start: dayjs().startOf('week').format('YYYY-MM-DD'),
      day_of_week: 1,
      meal: 'lunch',
      title: 'Rice and dal',
    });
    expect(menu.status).toBe(201);
    const tomorrow = dayjs().add(1, 'day').format('YYYY-MM-DD');
    const skip = await request(app).post('/api/ops/meal-skip').set(auth(tenantToken)).send({
      skip_date: tomorrow, meal: 'lunch',
    });
    expect(skip.status).toBe(201);
    const again = await request(app).post('/api/ops/meal-skip').set(auth(tenantToken)).send({
      skip_date: tomorrow, meal: 'lunch',
    });
    expect(again.status).toBe(422);
    const before = await require('../models').RentPayment.findByPk(fx().pendingRent.id);
    const plate = await request(app).post('/api/ops/extra-plate').set(auth(ownerToken)).send({
      tenant_id: fx().tenant.id, amount: 80,
    });
    expect(plate.status).toBe(200);
    expect(Number(plate.body.data.total_amount)).toBe(Number(before.total_amount) + 80);
  });

  test('BIC-071 confirmed meter splits equally onto open invoices', async () => {
    const reading = await request(app).post('/api/ops/meters').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, previous_units: 100, current_units: 120, rate: 20,
    });
    expect(reading.body.data.amount).toBe(400);
    const bill = await request(app).post(`/api/ops/meters/${reading.body.data.id}/confirm`).set(auth(ownerToken));
    expect(bill.body.data.share).toBe(100);
    expect(bill.body.data.billed).toBe(2);
  });

  test('BIC-072 tanker cost becomes a water expense', async () => {
    const log = await request(app).post('/api/ops/water').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, kind: 'tanker', quantity: 5000, cost: 1800, logged_on: dayjs().format('YYYY-MM-DD'),
    });
    expect(log.status).toBe(201);
    const expense = await require('../models').Expense.findByPk(log.body.data.expense_id);
    expect(expense.category).toBe('water');
    expect(Number(expense.amount)).toBe(1800);
  });

  test('BIC-073 a bundle can be given and returned once', async () => {
    const given = await request(app).post('/api/ops/laundry').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, tenant_id: fx().tenant.id, item_count: 8, extra_charge: 40,
    });
    const back = await request(app).post(`/api/ops/laundry/${given.body.data.id}/return`).set(auth(ownerToken));
    expect(back.status).toBe(200);
    expect(back.body.data.extra_charge).toBe(40);
    const twice = await request(app).post(`/api/ops/laundry/${given.body.data.id}/return`).set(auth(ownerToken));
    expect(twice.status).toBe(422);
  });

  test('BIC-074 a signed room token opens that room', async () => {
    const qr = await request(app).get(`/api/ops/rooms/${fx().doubleRoom.id}/qr`).set(auth(ownerToken));
    const scan = await request(app).get(`/api/ops/scan/${qr.body.data.token}`).set(auth(tenantToken));
    expect(scan.status).toBe(200);
    expect(scan.body.data.room_number).toBe('101');
    const bad = await request(app).get('/api/ops/scan/nope.token').set(auth(tenantToken));
    expect(bad.status).toBe(422);
  });

  test('BIC-076 move-out needs the three photos and deducts damage', async () => {
    await fx().tenant.update({ deposit_amount: 2000, deposit_balance: null });
    const blocked = await request(app).post(`/api/tenants/${fx().tenant.id}/deposit`).set(auth(ownerToken))
      .send({ kind: 'refund', amount: 100 });
    expect(blocked.status).toBe(422);
    const shot = await request(app).post('/api/ops/inspections').set(auth(ownerToken)).send({
      tenant_id: fx().tenant.id, kind: 'out', photos: ['walls', 'mattress', 'bathroom'], signed: true, damage_amount: 500,
    });
    expect(shot.status).toBe(201);
    const held = await request(app).get(`/api/tenants/${fx().tenant.id}/deposit`).set(auth(ownerToken));
    expect(held.body.data.held).toBe(1500);
  });

  test('BIC-077 approved notice sets last day and final due', async () => {
    const ask = await request(app).post('/api/ops/notice').set(auth(tenantToken));
    expect(ask.status).toBe(201);
    const ok = await request(app).post(`/api/ops/notice/${ask.body.data.id}/approve`).set(auth(ownerToken));
    expect(ok.status).toBe(200);
    expect(ok.body.data.last_day).toBe(dayjs().add(1, 'month').format('YYYY-MM-DD'));
    expect(ok.body.data.final_due).toBe(Math.max(0, ok.body.data.outstanding - ok.body.data.deposit_credit));
  });
});
