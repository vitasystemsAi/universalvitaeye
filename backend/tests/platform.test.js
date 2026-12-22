/**
 * BIC-095 brand host, BIC-096/108/115 pages, BIC-097 QA, BIC-098 hashes,
 * BIC-099 referral, BIC-100 leads, BIC-109 data request, BIC-112 health, BIC-114 support.
 */
const crypto = require('crypto');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const { hashPassword } = require('../helpers/password');

const fx = () => global.__erp;

describe('BIC-095 to BIC-114 platform', () => {
  let ownerToken;
  let tenantToken;
  let saToken;

  beforeAll(async () => {
    const { ensurePlatformSchema } = require('../database/migrate-platform');
    await ensurePlatformSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
    saToken = await login(fx().superAdmin.email, PASSWORD);
  });

  test('BIC-095 a brand host hides the other owner', async () => {
    const { User, Hostel } = require('../models');
    const { refreshListingProjection } = require('../services/listingProjection');
    await fx().hostel.update({ brand_host: 'raj.vitastay.test', listing_published: true, status: 'active' });
    await refreshListingProjection(fx().hostel.id);
    const password = await hashPassword(PASSWORD);
    const other = await User.create({
      email: `brand${Date.now()}@test.vitastay.local`,
      password, role: 'owner', first_name: 'Other', last_name: 'Owner', is_active: true, email_verified: true,
    });
    const quiet = await Hostel.create({
      owner_id: other.id,
      name: 'Quiet PG',
      code: `Q${Date.now().toString(36)}`.slice(0, 12).toUpperCase(),
      address: '9 Quiet Road',
      city: 'Bangalore',
      state: 'Karnataka',
      pincode: '560003',
      status: 'active',
      plan: 'silver',
      plan_status: 'comp',
      brand_host: 'quiet.vitastay.test',
      listing_published: true,
    });
    await refreshListingProjection(quiet.id);
    const mine = await request(app).get('/api/public/listings').set('x-brand-host', 'raj.vitastay.test');
    const codes = mine.body.data.items.map((row) => row.code);
    expect(mine.status).toBe(200);
    expect(codes).toContain('NTEST01');
    expect(codes).not.toContain(quiet.code);
    const theirs = await request(app).get('/api/public/listings').set('x-brand-host', 'quiet.vitastay.test');
    const quietCodes = theirs.body.data.items.map((row) => row.code);
    expect(quietCodes).toContain(quiet.code);
    expect(quietCodes).not.toContain('NTEST01');
  });

  test('BIC-096 BIC-108 BIC-115 built-in pages are public and an edit wins', async () => {
    const privacy = await request(app).get('/api/platform/pages/privacy');
    expect(privacy.status).toBe(200);
    expect(privacy.body.data.title).toBe('Privacy policy');
    expect(privacy.body.data.body).toContain('not sold');
    expect(privacy.body.data.body).toContain('Authenticode');
    const cookies = await request(app).get('/api/platform/pages/cookies');
    expect(cookies.status).toBe(200);
    expect(cookies.body.data.body).toContain('vitastay_at');
    const terms = await request(app).get('/api/platform/pages/terms');
    expect(terms.body.data.body).toContain('not with Google, Apple, or Microsoft');
    const shot = await request(app).get('/api/platform/pages/photo-shot-list');
    expect(shot.body.data.body).toContain('Do not upload photos from Google');
    const rules = await request(app).get('/api/platform/pages/hostel-rules');
    expect(rules.body.data.body).toContain('Quiet hours');
    const saved = await request(app).put('/api/super-admin/pages/privacy').set(auth(saToken))
      .send({ title: 'Privacy v2', body: 'Updated privacy text.' });
    expect(saved.status).toBe(200);
    const again = await request(app).get('/api/platform/pages/privacy');
    expect(again.body.data.body).toBe('Updated privacy text.');
  });

  test('BIC-097 and BIC-100 unpublished active hostels are leads and QA rows', async () => {
    await fx().hostel.update({ listing_published: false, media_override_reason: 'cover was dark', status: 'active' });
    const leads = await request(app).get('/api/super-admin/onboarding-leads').set(auth(saToken));
    expect(leads.body.data.map((row) => row.id)).toContain(fx().hostel.id);
    const qa = await request(app).get('/api/super-admin/listing-qa').set(auth(saToken));
    const row = qa.body.data.find((item) => item.id === fx().hostel.id);
    expect(row.media_override_reason).toBe('cover was dark');
  });

  test('BIC-098 the same photo hash on a second PG is flagged and kept', async () => {
    const sha = crypto.createHash('sha256').update('same-photo-bytes').digest('hex');
    const first = await request(app).post('/api/super-admin/media-hashes').set(auth(saToken))
      .send({ hostel_id: fx().hostel.id, sha256: sha });
    expect(first.body.data.duplicate).toBe(false);
    const second = await request(app).post('/api/super-admin/media-hashes').set(auth(saToken))
      .send({ hostel_id: fx().pendingHostel.id, sha256: sha });
    expect(second.status).toBe(201);
    expect(second.body.data.duplicate).toBe(true);
    expect(second.body.data.matches).toContain(fx().hostel.id);
  });

  test('BIC-099 a referral pays both sides once and blocks self use', async () => {
    const made = await request(app).post('/api/platform/referral').set(auth(ownerToken));
    expect(made.status).toBe(201);
    const self = await request(app).post('/api/platform/referral/redeem').set(auth(ownerToken))
      .send({ code: made.body.data.code });
    expect(self.status).toBe(422);
    const used = await request(app).post('/api/platform/referral/redeem').set(auth(tenantToken))
      .send({ code: made.body.data.code });
    expect(used.status).toBe(201);
    expect(used.body.data.amount).toBe(200);
    const twice = await request(app).post('/api/platform/referral/redeem').set(auth(tenantToken))
      .send({ code: made.body.data.code });
    expect(twice.status).toBe(422);
  });

  test('BIC-109 a deletion request stays open for review', async () => {
    const ask = await request(app).post('/api/platform/data-requests').set(auth(tenantToken)).send({ kind: 'delete' });
    expect(ask.body.data.status).toBe('open');
    expect(ask.body.data.retention_days).toBe(180);
    const queue = await request(app).get('/api/super-admin/data-requests').set(auth(saToken));
    expect(queue.body.data.map((row) => row.id)).toContain(ask.body.data.id);
  });

  test('BIC-112 health reports the database', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('ok');
    expect(res.body.sentry).toBe(false);
  });

  test('BIC-114 support can be answered', async () => {
    const ticket = await request(app).post('/api/platform/support').set(auth(ownerToken))
      .send({ subject: 'Listing missing', body: 'Photos are up but search is empty' });
    const reply = await request(app).post(`/api/super-admin/support/${ticket.body.data.id}/reply`).set(auth(saToken))
      .send({ reply: 'Publish the listing from the hostel page.' });
    expect(reply.body.data.status).toBe('answered');
  });
});
