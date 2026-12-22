/**
 * BIC-044 — report listing; SA queue; reporter hidden from owner; auto-unpublish threshold.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { refreshListingProjection } = require('../services/listingProjection');

const fx = () => global.__erp;

describe('BIC-044 listing reports', () => {
  let ownerToken;
  let saToken;
  let seekerToken;

  beforeAll(async () => {
    const { ensureListingReportsSchema } = require('../database/migrate-listing-reports');
    await ensureListingReportsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    saToken = await login(fx().superAdmin.email, PASSWORD);
    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({
      listing_published: true,
      status: 'active',
      plan: 'silver',
      plan_status: 'comp',
      media_override_reason: 'BIC-044 reports',
      media_override_by: fx().superAdmin.id,
      media_override_at: new Date(),
    });
    await refreshListingProjection(hostel.id);

    const email = `rep${Date.now()}@test.vitastay.local`;
    const phone = `98765${String(Date.now()).slice(-5)}`;
    await request(app).post('/api/public/auth/otp').send({ email, phone });
    const { OtpVerification } = require('../models');
    const emailOtp = await OtpVerification.findOne({
      where: { email, type: 'email_verify', is_used: false },
      order: [['created_at', 'DESC']],
    });
    const phoneOtp = await OtpVerification.findOne({
      where: { email, type: 'phone_verify', is_used: false },
      order: [['created_at', 'DESC']],
    });
    const reg = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
      email,
      phone,
      first_name: 'Rep',
      last_name: 'Orter',
      password: 'SeekerPass1',
      email_otp: emailOtp.otp,
      phone_otp: phoneOtp.otp,
    });
    seekerToken = reg.body.data.accessToken;
  });

  test('seeker can report; queue hides nothing sensitive from SA; owner never sees reporter', async () => {
    const res = await request(app)
      .post(`/api/public/listings/${fx().hostel.code}/report`)
      .set(auth(seekerToken))
      .send({ reason: 'misleading_photos', details: 'Photos look outdated' });
    expect(res.status).toBe(201);
    expect(res.body.data.message).toMatch(/private/i);

    const queue = await request(app)
      .get('/api/super-admin/listing-reports')
      .set(auth(saToken));
    expect(queue.status).toBe(200);
    expect(queue.body.data.items.length).toBeGreaterThan(0);
    const item = queue.body.data.items.find((row) => row.hostel_id === fx().hostel.id);
    expect(item.reason).toBe('misleading_photos');
    expect(item.reporter_user_id).toBeTruthy();

    // Owner APIs must not expose reporter — queue is SA-only
    const ownerQueue = await request(app)
      .get('/api/super-admin/listing-reports')
      .set(auth(ownerToken));
    expect(ownerQueue.status).toBe(403);
  });

  test('five open reports auto-unpublish the listing', async () => {
    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({ listing_published: true });
    await require('../models').ListingReport.destroy({ where: { hostel_id: hostel.id } });

    for (let i = 0; i < 5; i += 1) {
      const r = await request(app)
        .post(`/api/public/listings/${hostel.code}/report`)
        .set(auth(seekerToken))
        .send({ reason: 'closed_pg', details: `report ${i}` });
      expect(r.status).toBe(201);
    }
    await hostel.reload();
    expect(hostel.listing_published).toBe(false);
  });
});
