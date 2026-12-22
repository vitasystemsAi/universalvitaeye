/**
 * BIC-063 — room asset register.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-063 room assets', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensureRoomAssetsSchema } = require('../database/migrate-room-assets');
    await ensureRoomAssetsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('owner can store a serial and warranty on a room', async () => {
    const created = await request(app)
      .post(`/api/rooms/${fx().doubleRoom.id}/assets`)
      .set(auth(ownerToken))
      .send({ name: 'Split AC', category: 'ac', serial_no: 'AC-100', warranty_until: '2027-01-01' });
    expect(created.status).toBe(201);
    const list = await request(app)
      .get(`/api/rooms/${fx().doubleRoom.id}/assets`)
      .set(auth(ownerToken));
    expect(list.status).toBe(200);
    expect(list.body.data.some((row) => row.serial_no === 'AC-100')).toBe(true);
  });
});
