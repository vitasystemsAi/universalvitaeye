/**
 * BIC-040 — seeker KYC encrypted; confirm blocked until submitted; listings never leak Aadhaar.
 */
const fs = require('fs');
const path = require('path');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { completeSeekerKyc } = require('./helpers/seekerKyc');
const { projectHostelAvailability } = require('../services/occupancyService');
const { refreshListingProjection } = require('../services/listingProjection');

const fx = () => global.__erp;
const AADHAAR = '234567890123';

const latestOtp = async (email, type) => {
  const { OtpVerification } = require('../models');
  const row = await OtpVerification.findOne({
    where: { email, type, is_used: false },
    order: [['created_at', 'DESC']],
  });
  return row?.otp;
};

const registerSeeker = async () => {
  const email = `kycseeker${Date.now()}@test.vitastay.local`;
  const phone = `98765${String(Date.now()).slice(-5)}`;
  await request(app).post('/api/public/auth/otp').send({ email, phone });
  const res = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
    email,
    phone,
    first_name: 'Kyc',
    last_name: 'Seeker',
    password: 'SeekerPass1',
    email_otp: await latestOtp(email, 'email_verify'),
    phone_otp: await latestOtp(email, 'phone_verify'),
  });
  expect(res.status).toBe(201);
  return { token: res.body.data.accessToken, user: res.body.data.user };
};

describe('BIC-040 seeker KYC', () => {
  let ownerToken;
  let seeker;

  beforeAll(async () => {
    const { ensureSeekerKycSchema } = require('../database/migrate-seeker-kyc');
    await ensureSeekerKycSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    seeker = await registerSeeker();

    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({
      listing_published: true,
      status: 'active',
      plan: 'silver',
      plan_status: 'comp',
      security_deposit: 5000,
      media_override_reason: 'BIC-040 seeker KYC tests',
      media_override_by: fx().superAdmin.id,
      media_override_at: new Date(),
    });
    await refreshListingProjection(hostel.id);
    await projectHostelAvailability(hostel.id);
  });

  test('submit encrypts Aadhaar and never returns plaintext', async () => {
    const res = await completeSeekerKyc(seeker.token, { id_number: AADHAAR });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('submitted');
    expect(res.body.data.complete).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(AADHAAR);
    expect(res.body.data.id_mask).toMatch(/0123$/);

    const raw = await require('../models').SeekerKyc.unscoped().findByPk(seeker.user.id);
    expect(raw.id_number_cipher).toBeTruthy();
    expect(raw.id_number_cipher).not.toContain(AADHAAR);
  });

  test('confirm is blocked until KYC is submitted, then succeeds', async () => {
    const fresh = await registerSeeker();
    const moveIn = new Date();
    moveIn.setDate(moveIn.getDate() + 2);
    const created = await request(app)
      .post('/api/bookings')
      .set(auth(fresh.token))
      .send({
        hostel_id: fx().hostel.id,
        room_type: 'double',
        move_in_date: moveIn.toISOString().slice(0, 10),
      });
    expect(created.status).toBe(201);
    const bookingId = created.body.data.id;

    const blocked = await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set(auth(ownerToken));
    expect(blocked.status).toBe(422);
    expect(blocked.body.message).toMatch(/KYC/i);

    const kyc = await completeSeekerKyc(fresh.token);
    expect(kyc.status).toBe(200);

    const confirmed = await request(app)
      .post(`/api/bookings/${bookingId}/confirm`)
      .set(auth(ownerToken));
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.status).toBe('confirmed');
  });

  test('public listing JSON never includes Aadhaar or seeker KYC secrets', async () => {
    const res = await request(app).get(`/api/public/listings/${fx().hostel.code}`);
    expect(res.status).toBe(200);
    const blob = JSON.stringify(res.body);
    expect(blob).not.toMatch(/aadhar|id_number_cipher|seeker_kyc/i);
    expect(blob).not.toContain(AADHAAR);
  });

  test('guest cannot read seeker KYC photo path', async () => {
    const row = await require('../models').SeekerKyc.findByPk(seeker.user.id);
    expect(row.photo_path).toBeTruthy();
    const abs = path.join(__dirname, '..', row.photo_path.replace(/^\//, ''));
    if (!fs.existsSync(abs)) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, Buffer.from('x'));
    }
    const res = await request(app).get(row.photo_path);
    expect([401, 403, 404]).toContain(res.status);
  });
});
