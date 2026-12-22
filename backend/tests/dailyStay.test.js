/**
 * DAY-001–008 nightly rate, stay length, weekend price, GST, and no double book.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('DAY nightly stays', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensureDailyStaySchema } = require('../database/migrate-daily-stay');
    await ensureDailyStaySchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('owner prices nights, a second booking and a monthly move-in are refused', async () => {
    const closed = await request(app).post('/api/daily-stays/quote').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id,
      room_id: fx().doubleRoom.id,
      check_in: '2026-11-27',
      check_out: '2026-11-30',
    });
    expect(closed.status).toBe(422);

    await fx().hostel.update({ gst_rate: 18 });
    const saved = await request(app).put(`/api/daily-stays/hostels/${fx().hostel.id}`).set(auth(ownerToken)).send({
      stay_mode: 'both',
      min_nights: 2,
      max_nights: 5,
      weekend_daily_rate: 1500,
      rooms: [{ room_id: fx().doubleRoom.id, daily_rent: 1000 }],
    });
    expect(saved.status).toBe(200);

    const short = await request(app).post('/api/daily-stays/quote').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id,
      room_id: fx().doubleRoom.id,
      check_in: '2026-11-27',
      check_out: '2026-11-28',
    });
    expect(short.status).toBe(422);

    const quote = await request(app).post('/api/daily-stays/quote').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id,
      room_id: fx().doubleRoom.id,
      check_in: '2026-11-27',
      check_out: '2026-11-30',
    });
    expect(quote.status).toBe(200);
    expect(quote.body.data.nights).toBe(3);
    expect(quote.body.data.amount).toBe(4000);
    expect(quote.body.data.gst_amount).toBe(720);
    expect(quote.body.data.total).toBe(4720);

    const checkIn = require('dayjs')().add(2, 'day').format('YYYY-MM-DD');
    const checkIn2 = require('dayjs')().add(3, 'day').format('YYYY-MM-DD');
    const checkOut = require('dayjs')().add(5, 'day').format('YYYY-MM-DD');

    const booked = await request(app).post('/api/daily-stays').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id,
      room_id: fx().doubleRoom.id,
      bed_id: fx().bed101a.id,
      check_in: checkIn,
      check_out: checkOut,
    });
    expect(booked.status).toBe(201);

    const again = await request(app).post('/api/daily-stays').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id,
      room_id: fx().doubleRoom.id,
      bed_id: fx().bed101a.id,
      check_in: checkIn2,
      check_out: checkOut,
    });
    expect(again.status).toBe(409);

    const monthly = await request(app)
      .post(`/api/hostels/${fx().hostel.id}/beds/${fx().bed101a.id}/book`)
      .set(auth(ownerToken))
      .send({ tenant_id: fx().tenant.id });
    expect(monthly.status).toBe(409);

    const calendar = await request(app)
      .get(`/api/daily-stays/hostels/${fx().hostel.id}/calendar`)
      .set(auth(ownerToken))
      .query({ from: checkIn, to: checkOut });
    expect(calendar.body.data).toHaveLength(1);

    const projection = await require('../models').ListingProjection.findOne({ where: { hostel_id: fx().hostel.id } });
    const modes = typeof projection.stay_modes === 'string' ? JSON.parse(projection.stay_modes) : projection.stay_modes;
    expect(modes).toContain('daily');
    expect(Number(projection.daily_rent)).toBe(1000);
  });
});
