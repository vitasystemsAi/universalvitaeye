/**
 * BKG-001 — guest/seeker register + login. Role seeker only. No tenants row.
 */
const { request, app, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { normalizeIndianMobile } = require('../helpers/phone');

const fx = () => global.__erp;
const emailOf = (n) => `seeker${n}@test.vitastay.local`;

const latestOtp = async (email, type) => {
  const { OtpVerification } = require('../models');
  const row = await OtpVerification.findOne({
    where: { email, type, is_used: false },
    order: [['created_at', 'DESC']],
  });
  return row?.otp;
};

describe('phone helper', () => {
  test('normalises +91 and leading 0 to 10 digits', () => {
    expect(normalizeIndianMobile('+91 98765 43210')).toBe('9876543210');
    expect(normalizeIndianMobile('09876543210')).toBe('9876543210');
    expect(normalizeIndianMobile('12345')).toBeNull();
  });
});

describe('sign-up code delivery', () => {
  const config = require('../config');
  const nodemailer = require('nodemailer');
  const smtp = { ...config.smtp };
  const nodeEnv = config.nodeEnv;
  let sendMail;

  beforeEach(() => {
    jest.resetModules();
    sendMail = jest.fn();
  });

  afterEach(() => {
    Object.assign(config.smtp, smtp);
    config.nodeEnv = nodeEnv;
    jest.restoreAllMocks();
  });

  const ask = (n) => {
    const { requestRegisterOtp } = require('../services/publicAuth');
    return requestRegisterOtp({ email: `codes${n}@example.test`, phone: `987652000${n}` });
  };
  const setUp = () => {
    jest.doMock('../config', () => config);
    jest.doMock('nodemailer', () => ({ ...nodemailer, createTransport: () => ({ sendMail }) }));
    config.smtp.host = 'smtp.test';
  };

  test('emails the code to the person signing up', async () => {
    setUp();
    sendMail.mockResolvedValue({ messageId: 'm1' });
    const result = await ask(1);
    expect(result.email_sent).toBe(true);
    expect(result.dev_codes).toBeUndefined();
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('codes1@example.test');
    expect(mail.html).toContain(await latestOtp('codes1@example.test', 'email_verify'));
  });

  test('a mail error does not stop sign-up, and production says so when nothing was sent', async () => {
    setUp();
    sendMail.mockRejectedValue(new Error('smtp down'));
    const result = await ask(2);
    expect(result.delivered).toBe(false);
    expect(result.dev_codes.email).toMatch(/^\d{6}$/);

    config.nodeEnv = 'production';
    await expect(ask(3)).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('BKG-001 public seeker auth', () => {
  const email = emailOf(1);
  const phone = '9876511111';
  const password = 'SeekerPass1';
  let seekerToken;

  test('register without the terms tick is rejected', async () => {
    const res = await request(app).post('/api/public/auth/register').send({
      email: 'noterms@test.vitastay.local',
      phone: '9876500001',
      first_name: 'No',
      last_name: 'Terms',
      password,
      email_otp: '000000',
      phone_otp: '000000',
    });
    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/terms/i);
  });

  test('OTP then register creates seeker and no tenant row', async () => {
    const otpRes = await request(app).post('/api/public/auth/otp').send({
      email,
      phone: '+91 98765 11111',
      role: 'owner',
    });
    expect(otpRes.status).toBe(200);

    const emailOtp = await latestOtp(email, 'email_verify');
    const phoneOtp = await latestOtp(email, 'phone_verify');
    expect(emailOtp).toMatch(/^\d{6}$/);
    expect(phoneOtp).toMatch(/^\d{6}$/);

    const res = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
      email,
      phone,
      first_name: 'Asha',
      last_name: 'Seeker',
      password,
      email_otp: emailOtp,
      phone_otp: phoneOtp,
      role: 'owner',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('seeker');
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.user.phone).toBe(phone);
    expect(res.body.data.user.email_verified).toBe(true);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.headers['set-cookie']?.join(';') || '').toMatch(/vitastay_at=/);
    expect(res.body.data.user).not.toHaveProperty('password');
    expect(res.body.data.user).not.toHaveProperty('password_plain');

    const { User, Tenant } = require('../models');
    const user = await User.findOne({ where: { email } });
    expect(user.role).toBe('seeker');
    expect(await Tenant.count({ where: { user_id: user.id } })).toBe(0);
  });

  test('operator email cannot request seeker OTP', async () => {
    const res = await request(app).post('/api/public/auth/otp').send({
      email: fx().owner.email,
      phone: '9876511112',
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/operator/i);
  });

  test('duplicate seeker email is 409', async () => {
    const res = await request(app).post('/api/public/auth/otp').send({
      email,
      phone: '9876511113',
    });
    expect(res.status).toBe(409);
  });

  test('bad OTP is 400', async () => {
    const other = emailOf(2);
    await request(app).post('/api/public/auth/otp').send({ email: other, phone: '9876511114' });
    const emailOtp = await latestOtp(other, 'email_verify');
    const res = await request(app).post('/api/public/auth/register').send({
      accepted_terms: true,
      email: other,
      phone: '9876511114',
      first_name: 'Bad',
      last_name: 'Code',
      password,
      email_otp: emailOtp,
      phone_otp: '000000',
    });
    expect(res.status).toBe(400);
  });

  test('seeker can public-login; operator login is 403', async () => {
    const guest = await request(app).post('/api/public/auth/login').send({ email, password });
    expect(guest.status).toBe(200);
    expect(guest.body.data.user.role).toBe('seeker');
    seekerToken = guest.body.data.accessToken;

    const asOperator = await request(app).post('/api/auth/login').send({ email, password });
    expect(asOperator.status).toBe(403);
    expect(asOperator.body.message).toMatch(/guest sign-in/i);
  });

  test('owner cannot use public login', async () => {
    const res = await request(app).post('/api/public/auth/login').send({
      email: fx().owner.email,
      password: PASSWORD,
    });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/operator sign-in/i);
  });

  test('seeker cannot open ERP hostels', async () => {
    expect(seekerToken).toBeTruthy();
    const res = await request(app).get('/api/hostels').set(auth(seekerToken));
    expect(res.status).toBe(403);
  });
});
