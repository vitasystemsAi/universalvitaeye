/**
 * BIC-042 — rent agreement created on confirm; mock eSign signs in test.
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

describe('BIC-042 rent agreement e-sign', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensureRentAgreementsSchema } = require('../database/migrate-rent-agreements');
    await ensureRentAgreementsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({
      listing_published: true,
      status: 'active',
      plan: 'silver',
      plan_status: 'comp',
      security_deposit: 5000,
      notice_period_months: 1,
      media_override_reason: 'BIC-042 agreement tests',
      media_override_by: fx().superAdmin.id,
      media_override_at: new Date(),
    });
    await refreshListingProjection(hostel.id);
    await projectHostelAvailability(hostel.id);
  });

  test('confirm creates a signed mock agreement with hostel + rent facts', async () => {
    const email = `agr${Date.now()}@test.vitastay.local`;
    const phone = `98765${String(Date.now()).slice(-5)}`;
    await request(app).post('/api/public/auth/otp').send({ email, phone });
    const reg = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
      email,
      phone,
      first_name: 'Agree',
      last_name: 'Seeker',
      password: 'SeekerPass1',
      email_otp: await latestOtp(email, 'email_verify'),
      phone_otp: await latestOtp(email, 'phone_verify'),
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.accessToken;
    expect((await completeSeekerKyc(token)).status).toBe(200);

    const moveIn = new Date();
    moveIn.setDate(moveIn.getDate() + 3);
    const created = await request(app)
      .post('/api/bookings')
      .set(auth(token))
      .send({
        hostel_id: fx().hostel.id,
        room_type: 'double',
        move_in_date: moveIn.toISOString().slice(0, 10),
      });
    expect(created.status).toBe(201);

    const confirmed = await request(app)
      .post(`/api/bookings/${created.body.data.id}/confirm`)
      .set(auth(ownerToken));
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.rent_agreement).toBeTruthy();
    expect(confirmed.body.data.rent_agreement.status).toBe('signed');
    expect(confirmed.body.data.rent_agreement.signed_pdf_path).toMatch(/agreements/);

    const row = await require('../models').RentAgreement.findOne({
      where: { booking_id: created.body.data.id },
    });
    expect(row.template_html).toMatch(/Monthly rent/i);
    expect(row.template_html).toMatch(/Security deposit/i);
    expect(row.provider).toBe('mock');
  });
});
