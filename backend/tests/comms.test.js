/**
 * BIC-080 WhatsApp opt-in, BIC-081 listing chat, BIC-082 push token,
 * BIC-083 targeted notices, BIC-084 community board.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-080 to BIC-084 comms', () => {
  let ownerToken;
  let tenantToken;
  let seekerToken;

  beforeAll(async () => {
    const { ensureCommsSchema } = require('../database/migrate-comms');
    await ensureCommsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    const email = `chat${Date.now()}@test.vitastay.local`;
    const phone = `98${String(Date.now()).slice(-8)}`;
    await request(app).post('/api/public/auth/otp').send({ email, phone });
    const { OtpVerification } = require('../models');
    const emailOtp = await OtpVerification.findOne({
      where: { email, type: 'email_verify', is_used: false }, order: [['created_at', 'DESC']],
    });
    const phoneOtp = await OtpVerification.findOne({
      where: { email, type: 'phone_verify', is_used: false }, order: [['created_at', 'DESC']],
    });
    const reg = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
      email, phone, first_name: 'Seek', last_name: 'Er', password: 'SeekerPass1',
      email_otp: emailOtp.otp, phone_otp: phoneOtp.otp,
    });
    seekerToken = reg.body.data.accessToken;
    await fx().tenantUser.update({ phone: '9876543210', wa_opt_in: false });
    await fx().tenant.update({ room_id: fx().doubleRoom.id });
  });

  test('BIC-080 WhatsApp stays off until the tenant opts in', async () => {
    delete process.env.WHATSAPP_TOKEN;
    const blocked = await request(app).post('/api/comms/whatsapp').set(auth(ownerToken))
      .send({ user_id: fx().tenantUser.id, template: 'rent_due' });
    expect(blocked.status).toBe(422);
    await request(app).post('/api/comms/whatsapp/opt-in').set(auth(tenantToken)).send({ enabled: true });
    const sent = await request(app).post('/api/comms/whatsapp').set(auth(ownerToken))
      .send({ user_id: fx().tenantUser.id, template: 'booking_confirmed' });
    expect(sent.status).toBe(201);
    expect(sent.body.data.status).toBe('skipped');
    expect(sent.body.data.wa_link).toContain('https://wa.me/919876543210');
  });

  test('BIC-081 chat strips a phone number and closes', async () => {
    const opened = await request(app).post('/api/comms/threads').set(auth(seekerToken)).send({
      hostel_id: fx().hostel.id, body: 'Call me 9876543210 about food',
    });
    expect(opened.status).toBe(201);
    const thread = await request(app).get(`/api/comms/threads/${opened.body.data.id}`).set(auth(ownerToken));
    expect(thread.body.data.messages[0].body).toBe('Call me [removed] about food');
    const note = await require('../models').Notification.findOne({
      where: { user_id: fx().owner.id, title: 'Listing chat' },
    });
    expect(note).toBeTruthy();
    await request(app).post(`/api/comms/threads/${opened.body.data.id}/close`).set(auth(ownerToken));
    const after = await request(app).post(`/api/comms/threads/${opened.body.data.id}/messages`).set(auth(seekerToken))
      .send({ body: 'hello' });
    expect(after.status).toBe(422);
  });

  test('BIC-082 a push is stored and refuses KYC text', async () => {
    delete process.env.FCM_SERVER_KEY;
    const token = await request(app).post('/api/comms/push/tokens').set(auth(tenantToken))
      .send({ token: 'web-token-1', platform: 'web' });
    expect(token.status).toBe(200);
    const kyc = await request(app).post('/api/comms/push').set(auth(ownerToken))
      .send({ user_id: fx().tenantUser.id, title: 'KYC', body: 'send aadhaar' });
    expect(kyc.status).toBe(422);
    const push = await request(app).post('/api/comms/push').set(auth(ownerToken))
      .send({ user_id: fx().tenantUser.id, title: 'Rent due', body: 'Pay this week', kind: 'rent' });
    expect(push.status).toBe(201);
    expect(push.body.data.delivered).toBe(false);
    expect(push.body.data.channel).toBe('push');
  });

  test('BIC-083 a floor notice stays off the other floor and a read is counted', async () => {
    const wide = await request(app).post('/api/notices').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, title: 'All', content: 'Holiday', type: 'general',
    });
    const otherFloor = await request(app).post('/api/notices').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, title: 'Floor 9', content: 'Paint', target_floor: 9,
    });
    const emergency = await request(app).post('/api/notices').set(auth(ownerToken)).send({
      hostel_id: fx().hostel.id, title: 'Water', content: 'Off', is_emergency: true, target_floor: 9,
    });
    const list = await request(app).get('/api/notices').set(auth(tenantToken));
    const titles = list.body.data.map((row) => row.title);
    expect(titles).toContain('All');
    expect(titles).toContain('Water');
    expect(titles).not.toContain('Floor 9');
    const read = await request(app).post(`/api/notices/${wide.body.data.id}/read`).set(auth(tenantToken));
    expect(read.status).toBe(200);
    const reads = await request(app).get(`/api/notices/${wide.body.data.id}/reads`).set(auth(ownerToken));
    expect(reads.body.data.count).toBe(1);
    expect(otherFloor.status).toBe(201);
    expect(emergency.status).toBe(201);
  });

  test('BIC-084 ladies PG board stays closed until the owner opens it', async () => {
    await fx().hostel.update({ gender_policy: 'female', community_board: null });
    const closed = await request(app).post('/api/comms/posts').set(auth(tenantToken))
      .send({ kind: 'lost', body: 'Blue bottle' });
    expect(closed.status).toBe(403);
    await request(app).post('/api/comms/board').set(auth(ownerToken))
      .send({ hostel_id: fx().hostel.id, enabled: true });
    const post = await request(app).post('/api/comms/posts').set(auth(tenantToken))
      .send({ kind: 'cab', body: 'Airport 6am' });
    expect(post.status).toBe(201);
    await request(app).post(`/api/comms/posts/${post.body.data.id}/report`).set(auth(tenantToken));
    await request(app).post(`/api/comms/posts/${post.body.data.id}/hide`).set(auth(ownerToken));
    const list = await request(app).get('/api/comms/posts').set(auth(ownerToken))
      .query({ hostelId: fx().hostel.id });
    expect(list.body.data).toHaveLength(0);
    await fx().hostel.update({ gender_policy: 'unisex', community_board: null });
  });
});
