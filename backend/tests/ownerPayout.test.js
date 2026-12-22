/**
 * BIC-055 — payout CSV is rent collected minus refunds and a typed TDS percent.
 */
const dayjs = require('dayjs');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');

const fx = () => global.__erp;

describe('BIC-055 owner payout CSV', () => {
  let ownerToken;
  let tenantToken;
  const today = dayjs().format('YYYY-MM-DD');

  beforeAll(async () => {
    const { ensureOwnerPayoutSchema } = require('../database/migrate-owner-payout');
    await ensureOwnerPayoutSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
    tenantToken = await login(fx().tenantUser.email, PASSWORD);
  });

  afterAll(async () => {
    await require('../models').Hostel.update(
      { owner_kyc_status: 'verified' },
      { where: { id: fx().hostel.id } }
    );
  });

  test('unverified bank proof cannot be exported, then CSV is collected minus refunds and TDS', async () => {
    const { Hostel, RentPayment, Booking, BookingRefund, OwnerPayout } = require('../models');
    const { generateReceiptNumber, generateInvoiceNumber } = require('../helpers/token');
    await Hostel.update({ owner_kyc_status: 'none' }, { where: { id: fx().hostel.id } });
    const blocked = await request(app)
      .get(`/api/payouts/hostels/${fx().hostel.id}`)
      .query({ from: today, to: today })
      .set(auth(ownerToken));
    expect(blocked.status).toBe(422);

    await Hostel.update({ owner_kyc_status: 'verified' }, { where: { id: fx().hostel.id } });
    await RentPayment.create({
      tenant_id: fx().tenant.id,
      hostel_id: fx().hostel.id,
      amount: 1000,
      total_amount: 1000,
      paid_amount: 1000,
      due_date: today,
      paid_date: today,
      status: 'paid',
      receipt_number: generateReceiptNumber(),
      invoice_number: generateInvoiceNumber(),
      month_year: '2099-05',
    });
    const booking = await Booking.create({
      code: `PAYOUT-${Date.now()}`,
      seeker_user_id: fx().tenantUser.id,
      hostel_id: fx().hostel.id,
      move_in_date: today,
      status: 'cancelled',
      payment_status: 'refunded',
    });
    await BookingRefund.create({
      booking_id: booking.id,
      hostel_id: fx().hostel.id,
      provider: 'manual',
      amount: 200,
      retained_amount: 0,
      paid_amount: 200,
      reason: 'seeker_cancel',
      kind: 'partial',
      policy_version: 'v1',
      status: 'processed',
    });

    const denied = await request(app)
      .post(`/api/payouts/hostels/${fx().hostel.id}/export`)
      .set(auth(tenantToken))
      .send({ from: today, to: today, tds_percent: 10 });
    expect(denied.status).toBe(403);

    const csv = await request(app)
      .post(`/api/payouts/hostels/${fx().hostel.id}/export`)
      .set(auth(ownerToken))
      .send({ from: today, to: today, tds_percent: 10 });
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('1000');
    expect(csv.text).toContain('200');
    expect(csv.text).toContain('700');

    const again = await request(app)
      .post(`/api/payouts/hostels/${fx().hostel.id}/export`)
      .set(auth(ownerToken))
      .send({ from: today, to: today, tds_percent: 10 });
    expect(again.status).toBe(200);
    const count = await OwnerPayout.count({
      where: { hostel_id: fx().hostel.id, period_start: today, period_end: today },
    });
    expect(count).toBe(1);
  });
});
