/**
 * BIC-047 — safety claims: owner declare → SA verify → public filter/badge.
 */
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const fx = () => global.__erp;

describe('BIC-047 women-safety claims', () => {
  let ownerToken;
  let saToken;

  beforeAll(async () => {
    const { ensureSafetyClaimsSchema } = require('../database/migrate-safety-claims');
    await ensureSafetyClaimsSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    saToken = await login(fx().superAdmin.email, PASSWORD);

    const hostel = await require('../models').Hostel.findByPk(fx().hostel.id);
    await hostel.update({
      listing_published: true,
      status: 'active',
      plan: 'silver',
      plan_status: 'comp',
      gender_policy: 'female',
      media_override_reason: 'BIC-047',
      media_override_by: fx().superAdmin.id,
      media_override_at: new Date(),
      claim_female_warden: false,
      claim_biometric_entry: false,
      claim_ladies_floors: false,
      safety_claims_status: 'none',
    });
  });

  test('owner claim stays pending; public badges empty until SA verifies', async () => {
    const save = await request(app)
      .put(`/api/hostels/${fx().hostel.id}/safety-claims`)
      .set(auth(ownerToken))
      .send({ female_warden: true, biometric_entry: true, ladies_floors: true });
    expect(save.status).toBe(200);
    expect(save.body.data.status).toBe('pending');
    expect(save.body.data.public.badges.female_warden).toBe(false);

    const { ListingProjection } = require('../models');
    const pendingRow = await ListingProjection.findOne({ where: { hostel_id: fx().hostel.id } });
    expect(pendingRow?.female_warden).toBe(false);

    const before = await request(app)
      .get('/api/public/listings')
      .query({ female_warden: '1', city: 'Bangalore' });
    expect(before.status).toBe(200);
    const beforeRows = before.body.data?.items || before.body.data || [];
    const beforeHit = beforeRows.find((row) => Number(row.hostel_id || row.id) === Number(fx().hostel.id)
      || row.code === fx().hostel.code);
    expect(beforeHit?.safety_verified).toBeFalsy();

    const verify = await request(app)
      .post(`/api/super-admin/hostels/${fx().hostel.id}/safety-claims/verify`)
      .set(auth(saToken));
    expect(verify.status).toBe(200);
    expect(verify.body.data.status).toBe('verified');
    expect(verify.body.data.public.badges.female_warden).toBe(true);

    await require('../services/listingProjection').refreshListingProjection(fx().hostel.id);
    const verifiedRow = await ListingProjection.findOne({ where: { hostel_id: fx().hostel.id } });
    expect(verifiedRow?.female_warden).toBe(true);
    expect(verifiedRow?.safety_verified).toBe(true);

    const after = await request(app)
      .get('/api/public/listings')
      .query({ female_warden: '1', city: 'Bangalore' });
    expect(after.status).toBe(200);
    const rows = after.body.data?.items || after.body.data || [];
    const hit = rows.find((row) => Number(row.hostel_id || row.id) === Number(fx().hostel.id)
      || row.code === fx().hostel.code);
    expect(hit).toBeTruthy();
    expect(hit.female_warden).toBe(true);
  });

  test('SA can reject false claims', async () => {
    await request(app)
      .put(`/api/hostels/${fx().hostel.id}/safety-claims`)
      .set(auth(ownerToken))
      .send({ female_warden: true, biometric_entry: false, ladies_floors: false });

    const rejected = await request(app)
      .post(`/api/super-admin/hostels/${fx().hostel.id}/safety-claims/reject`)
      .set(auth(saToken))
      .send({ reason: 'Could not confirm female warden on site visit' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.status).toBe('rejected');
    expect(rejected.body.data.public.badges.female_warden).toBe(false);
  });
});
