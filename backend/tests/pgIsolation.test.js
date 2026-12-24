const roomController = require('../controllers/roomController');
const tenantController = require('../controllers/tenantController');
const rentController = require('../controllers/rentController');
const { PASSWORD } = require('./helpers/fixtures');

const call = (handler, req) => new Promise((resolve, reject) => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  handler(req, res, reject).then(() => resolve(res)).catch(reject);
});

describe('PG isolation', () => {
  test('an owner does not see another PG on the room list or by record id', async () => {
    const db = require('../models');
    const { hashPassword } = require('../helpers/password');
    const owner = global.__erp.owner;
    const other = await db.User.create({
      email: 'other-owner@test.vitastay.local',
      password: await hashPassword(PASSWORD),
      first_name: 'Other',
      last_name: 'Owner',
      role: 'owner',
      is_active: true,
      email_verified: true,
      phone: '9876500099',
    });
    const hostel = await db.Hostel.create({
      owner_id: other.id,
      name: 'Other Garden',
      code: 'OTH001',
      address: '9 Other Street',
      city: 'Bangalore',
      state: 'Karnataka',
      pincode: '560003',
      total_floors: 1,
      capacity: 4,
      status: 'active',
    });
    await db.Room.create({
      hostel_id: hostel.id,
      room_number: '901',
      floor: 1,
      room_type: 'single',
      sharing_type: 1,
      rent: 5000,
      status: 'vacant',
    });
    const tenant = await db.Tenant.create({
      user_id: other.id,
      hostel_id: hostel.id,
      full_name: 'Other Resident',
      monthly_rent: 5000,
      status: 'active',
    });
    const payment = await db.RentPayment.create({
      tenant_id: tenant.id,
      hostel_id: hostel.id,
      amount: 5000,
      total_amount: 5000,
      paid_amount: 0,
      due_date: '2026-11-05',
      status: 'pending',
      receipt_number: 'RCP-OTH-1',
      invoice_number: 'INV-OTH-1',
      month_year: '2026-11',
    });

    const req = {
      user: { id: owner.id, role: 'owner', email: owner.email },
      get: () => undefined,
      query: { limit: '100' },
      params: {},
    };

    const rooms = await call(roomController.getAll, req);
    expect(rooms.statusCode).toBe(200);
    expect(rooms.body.data.some((row) => row.room_number === '101')).toBe(true);
    expect(rooms.body.data.some((row) => Number(row.hostel?.id || row.hostel_id) === Number(hostel.id))).toBe(false);

    const { liveHostelsFor } = require('../services/liveScope');
    const live = await liveHostelsFor(req);
    expect(live).toBeNull();

    const tenantRes = await call(tenantController.getById, { ...req, params: { id: String(tenant.id) } });
    expect(tenantRes.statusCode).toBe(404);

    const rentRes = await call(rentController.getById, { ...req, params: { id: String(payment.id) } });
    expect(rentRes.statusCode).toBe(404);

    const badRoom = await call(roomController.create, {
      ...req,
      body: {
        hostel_id: global.__erp.hostel.id,
        floor: 1,
        room_type: 'single',
        room_number: '12',
        rent: 1000,
      },
    });
    expect(badRoom.statusCode).toBe(400);

    const saved = await call(roomController.create, {
      ...req,
      body: {
        hostel_id: global.__erp.hostel.id,
        floor: 1,
        room_type: 'single',
        room_number: 'a101',
        rent: 1000,
      },
    });
    expect(saved.statusCode).toBe(201);
    expect(saved.body.data.room_number).toBe('A101');
  });
});
