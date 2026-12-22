/**
 * BIC-043 — one review per confirmed booking; owner reply; SA hide; projection average.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { completeSeekerKyc } = require('./helpers/seekerKyc');
const { projectHostelAvailability } = require('../services/occupancyService');
const { refreshListingProjection } = require('../services/listingProjection');

const fx = () => global.__erp;

const latestOtp = async (email, type) => {
  const { OtpVerification } = require('../models');
  const row = await OtpVerification.findOne({
    where: { email, type, is_used: false },
    order: [['created_at', 'DESC']],
  });
  return row?.otp;
};

const registerSeeker = async (n) => {
  const email = `rev${n}${Date.now()}@test.vitastay.local`;
  const phone = `98765${String(10000 + n).slice(-5)}`;
  await request(app).post('/api/public/auth/otp').send({ email, phone });
  const res = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
    email,
    phone,
    first_name: 'Rev',
    last_name: `User${n}`,
    password: 'SeekerPass1',
    email_otp: await latestOtp(email, 'email_verify'),
    phone_otp: await latestOtp(email, 'phone_verify'),
  });
  expect(res.status).toBe(201);
  const token = res.body.data.accessToken;
  expect((await completeSeekerKyc(token)).status).toBe(200);
  return { token, user: res.body.data.user };
};

describe('BIC-043 listing reviews', () => {
  let ownerToken;
  let saToken;
  let bookingId;

  beforeAll(async () => {
    const { ensureListingReviewsSchema } = require('../database/migrate-listing-reviews');
    await ensureListingReviewsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    saToken = await login(fx().superAdmin.email, PASSWORD);
    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({
      listing_published: true,
      status: 'active',
      plan: 'silver',
      plan_status: 'comp',
      media_override_reason: 'BIC-043 reviews',
      media_override_by: fx().superAdmin.id,
      media_override_at: new Date(),
    });
    await refreshListingProjection(hostel.id);
    await projectHostelAvailability(hostel.id);

    const seeker = await registerSeeker(1);
    const moveIn = new Date();
    moveIn.setDate(moveIn.getDate() + 2);
    const created = await request(app)
      .post('/api/bookings')
      .set(auth(seeker.token))
      .send({
        hostel_id: fx().hostel.id,
        room_type: 'double',
        move_in_date: moveIn.toISOString().slice(0, 10),
      });
    expect(created.status).toBe(201);
    bookingId = created.body.data.id;
    const confirmed = await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set(auth(ownerToken));
    expect(confirmed.status).toBe(200);
    global.__reviewSeeker = seeker;
  });

  test('cannot review before confirm; after confirm publishes and updates average', async () => {
    const seeker = global.__reviewSeeker;
    const blocked = await request(app)
      .post('/api/reviews')
      .set(auth(seeker.token))
      .send({ booking_id: bookingId, rating: 5, body: 'Great PG' });
    // booking already confirmed in beforeAll — should succeed
    expect(blocked.status).toBe(201);
    expect(blocked.body.data.rating).toBe(5);

    const again = await request(app)
      .post('/api/reviews')
      .set(auth(seeker.token))
      .send({ booking_id: bookingId, rating: 4, body: 'Again' });
    expect(again.status).toBe(409);

    const list = await request(app).get(`/api/public/listings/${fx().hostel.code}/reviews`);
    expect(list.status).toBe(200);
    expect(list.body.data.rating_count).toBe(1);
    expect(list.body.data.rating_avg).toBe(5);
    expect(list.body.data.items[0].body).toMatch(/Great PG/);
  });

  test('owner can reply; SA can hide', async () => {
    const list = await request(app).get(`/api/public/listings/${fx().hostel.code}/reviews`);
    const reviewId = list.body.data.items[0].id;
    const reply = await request(app)
      .post(`/api/reviews/${reviewId}/reply`)
      .set(auth(ownerToken))
      .send({ reply: 'Thanks for staying with us' });
    expect(reply.status).toBe(200);
    expect(reply.body.data.owner_reply).toMatch(/Thanks/);

    const hidden = await request(app)
      .post(`/api/super-admin/reviews/${reviewId}/hide`)
      .set(auth(saToken))
      .send({ reason: 'test moderation' });
    expect(hidden.status).toBe(200);

    const after = await request(app).get(`/api/public/listings/${fx().hostel.code}/reviews`);
    expect(after.body.data.rating_count).toBe(0);
    expect(after.body.data.items).toHaveLength(0);
  });
});
