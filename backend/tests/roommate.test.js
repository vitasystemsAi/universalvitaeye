/**
 * BIC-037 roommate match is opt-in and does not expose contact details.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-037 roommate matching', () => {
  let tenantToken;
  let otherToken;
  let ownerToken;

  beforeAll(async () => {
    const { ensureRoommateSchema } = require('../database/migrate-roommate');
    await ensureRoommateSchema(require('../models').sequelize, () => {});
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    otherToken = await login(fx().otherTenantUser.email, PASSWORD);
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('opted-in residents match on shift and food, and contact fields stay hidden', async () => {
    const hidden = await request(app).get('/api/roommates/matches').set(auth(tenantToken));
    expect(hidden.status).toBe(422);

    const mine = await request(app).post('/api/roommates/profile').set(auth(tenantToken)).send({
      shift: 'night', food: 'veg', cleanliness: 4, guests: 'rare', student: true, opt_in: true,
    });
    expect(mine.status).toBe(200);

    await request(app).post('/api/roommates/profile').set(auth(otherToken)).send({
      shift: 'night', food: 'veg', cleanliness: 5, guests: 'rare', student: true, opt_in: true,
    });

    const list = await request(app).get('/api/roommates/matches').set(auth(tenantToken));
    expect(list.status).toBe(200);
    expect(list.body.data[0].first_name).toBe('Other');
    expect(list.body.data[0].score).toBe(4);
    expect(list.body.data[0].phone).toBeUndefined();
    expect(list.body.data[0].email).toBeUndefined();
    expect(JSON.stringify(list.body.data)).not.toContain('9876500003');

    await request(app).post('/api/roommates/student-only').set(auth(ownerToken))
      .send({ hostel_id: fx().hostel.id, student_only: true });
    await request(app).post('/api/roommates/profile').set(auth(otherToken)).send({
      shift: 'night', food: 'veg', cleanliness: 5, guests: 'rare', student: false, opt_in: true,
    });
    const students = await request(app).get('/api/roommates/matches').set(auth(tenantToken));
    expect(students.body.data).toHaveLength(0);
  });
});