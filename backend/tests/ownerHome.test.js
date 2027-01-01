/** BIC-090 owner today counts. BIC-094 per-PG rollup on the same payload. */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-090 owner home', () => {
  test('owner home returns dues, beds, complaints, bookings, and each PG', async () => {
    const token = await login(fx().owner.email, PASSWORD);
    const res = await request(app).get('/api/dashboard/owner/home').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.data.vacantBeds).toBeGreaterThan(0);
    expect(res.body.data.openComplaints).toBe(0);
    expect(res.body.data.bookingRequests).toBe(0);
    expect(typeof res.body.data.dues).toBe('number');
    const row = res.body.data.properties.find((item) => item.hostel_id === fx().hostel.id);
    expect(row.name).toBeTruthy();
    expect(typeof row.occupancy_rate).toBe('number');
    expect(typeof row.outstanding).toBe('number');
  });

  test('the dashboard still opens when the saved summary table or one PG cannot be read', async () => {
    const { OccupancySnapshot, Room } = require('../models');
    const get = async (path) => request(app).get(`/api/dashboard/owner${path}`).set(auth(await login(fx().owner.email, PASSWORD)));
    const broken = () => Promise.reject(new Error('table is missing'));
    const spies = [jest.spyOn(OccupancySnapshot, 'upsert').mockImplementation(broken), jest.spyOn(OccupancySnapshot, 'findOne').mockImplementation(broken)];
    try {
      const saved = await get('');
      expect([saved.status, saved.body.data.unavailable]).toEqual([200, []]);
      expect(saved.body.data.stats.vacantBeds).toBeGreaterThan(0);

      spies.push(jest.spyOn(Room, 'findAll').mockImplementation(broken));
      for (const path of ['', '/home']) {
        const res = await get(path);
        expect(res.status).toBe(200);
        expect(res.body.data.unavailable).toContain(fx().hostel.name);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
