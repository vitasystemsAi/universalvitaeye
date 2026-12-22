/**
 * BIC-046 — gate visitor photo + OTP → checked_in + in_time.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-046 visitor gate OTP', () => {
  let ownerToken;
  let tenantToken;
  let photoPath;

  beforeAll(async () => {
    const { ensureVisitorGateOtpSchema } = require('../database/migrate-visitor-gate-otp');
    await ensureVisitorGateOtpSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    photoPath = path.join(os.tmpdir(), `gate-visitor-${Date.now()}.jpg`);
    fs.writeFileSync(photoPath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  });

  afterAll(() => {
    try { fs.unlinkSync(photoPath); } catch { /* ignore */ }
  });

  test('gate create requires photo and sends OTP; verify checks guest in', async () => {
    const missing = await request(app)
      .post('/api/visitors')
      .set(auth(ownerToken))
      .field('gate_entry', 'true')
      .field('hostel_id', String(fx().hostel.id))
      .field('tenant_id', String(fx().tenant.id))
      .field('visitor_name', 'Gate Guest')
      .field('visitor_phone', '9876543210')
      .field('visitor_id_type', 'aadhar')
      .field('visitor_id_number', 'XXXX1234')
      .field('purpose', 'Family visit');
    expect(missing.status).toBe(422);

    const create = await request(app)
      .post('/api/visitors')
      .set(auth(ownerToken))
      .field('gate_entry', 'true')
      .field('hostel_id', String(fx().hostel.id))
      .field('tenant_id', String(fx().tenant.id))
      .field('visitor_name', 'Gate Guest')
      .field('visitor_phone', '9876543210')
      .field('visitor_id_type', 'aadhar')
      .field('visitor_id_number', 'XXXX1234')
      .field('purpose', 'Family visit')
      .attach('photo', photoPath);
    expect(create.status).toBe(201);
    const payload = create.body.data;
    expect(payload.visitor.gate_entry).toBe(true);
    expect(payload.visitor.status).toBe('pending');
    expect(payload.visitor.in_time).toBeFalsy();
    expect(payload.visitor.debug_otp || payload.debug_otp).toBeTruthy();
    const otp = payload.visitor.debug_otp || payload.debug_otp;
    const visitorId = payload.visitor.id;

    const bad = await request(app)
      .post(`/api/visitors/${visitorId}/verify-otp`)
      .set(auth(tenantToken))
      .send({ otp: '000000' });
    expect(bad.status).toBe(422);

    const ok = await request(app)
      .post(`/api/visitors/${visitorId}/verify-otp`)
      .set(auth(tenantToken))
      .send({ otp });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('checked_in');
    expect(ok.body.data.in_time).toBeTruthy();

    const { Notification } = require('../models');
    const n = await Notification.findOne({
      where: { user_id: fx().tenantUser.id },
      order: [['id', 'DESC']],
    });
    expect(n?.type).toBe('visitor');
  });

  test('tenant self-register still works without gate OTP', async () => {
    const res = await request(app)
      .post('/api/visitors')
      .set(auth(tenantToken))
      .send({
        visitor_name: 'Friend',
        visitor_phone: '9876500111',
        visitor_id_type: 'other',
        visitor_id_number: 'N/A',
        purpose: 'Study',
      });
    expect(res.status).toBe(201);
    expect(res.body.data.gate_entry).toBe(false);
  });
});
