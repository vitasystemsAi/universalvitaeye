/**
 * BIC-055 — rent collected minus processed booking refunds.
 * shortcut: CSV only, no bank transfer. TDS percent is typed in (0 if a CA has not named a section). No commission.
 */
const { Op } = require('sequelize');
const dayjs = require('dayjs');

const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

const fail = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const periodOf = (query) => {
  const end = query.to ? dayjs(query.to) : dayjs();
  const start = query.from ? dayjs(query.from) : end.subtract(6, 'day');
  if (!start.isValid() || !end.isValid() || end.isBefore(start, 'day')) {
    fail(422, 'Payout period is invalid');
  }
  return { from: start.format('YYYY-MM-DD'), to: end.format('YYYY-MM-DD') };
};

const tdsPercentOf = (query) => {
  const raw = query.tds_percent == null || query.tds_percent === '' ? 0 : Number(query.tds_percent);
  if (!Number.isFinite(raw) || raw < 0 || raw > 30) fail(422, 'TDS percent must be between 0 and 30');
  return money(raw);
};

const totals = async (hostelId, from, to) => {
  const { RentPayment, BookingRefund } = require('../models');
  const collected = await RentPayment.sum('paid_amount', {
    where: {
      hostel_id: hostelId,
      paid_date: { [Op.between]: [from, to] },
      status: { [Op.in]: ['paid', 'partial'] },
    },
  });
  const refunds = await BookingRefund.sum('amount', {
    where: {
      hostel_id: hostelId,
      status: 'processed',
      created_at: { [Op.between]: [`${from} 00:00:00`, `${to} 23:59:59`] },
    },
  });
  return { collected: money(collected), refunds: money(refunds) };
};

const figures = async (hostel, query) => {
  if (String(hostel.owner_kyc_status) !== 'verified') {
    fail(422, 'Owner bank proof must be verified before a payout');
  }
  const period = periodOf(query);
  const tdsPercent = tdsPercentOf(query);
  const { collected, refunds } = await totals(hostel.id, period.from, period.to);
  const tdsAmount = money((collected * tdsPercent) / 100);
  const net = money(collected - refunds - tdsAmount);
  if (net < 0) fail(422, 'Refunds and TDS exceed rent collected in this period');
  return {
    hostel_id: hostel.id,
    period_start: period.from,
    period_end: period.to,
    collected,
    refunds,
    tds_percent: tdsPercent,
    tds_amount: tdsAmount,
    net_amount: net,
  };
};

const quote = (hostel, query) => figures(hostel, query);

const exportBatch = async (hostel, query) => {
  const { OwnerPayout, Hostel } = require('../models');
  const { decryptText } = require('./ownerKycCrypto');
  const fig = await figures(hostel, query);
  const [row] = await OwnerPayout.findOrCreate({
    where: {
      hostel_id: fig.hostel_id,
      period_start: fig.period_start,
      period_end: fig.period_end,
    },
    defaults: { ...fig, status: 'exported' },
  });
  const secrets = await Hostel.unscoped().findByPk(hostel.id, { attributes: ['owner_upi_cipher'] });
  const upi = decryptText(secrets?.owner_upi_cipher) || '';
  const header = 'hostel_id,period_start,period_end,collected,refunds,tds_percent,tds_amount,net,upi';
  const line = [
    row.hostel_id,
    row.period_start,
    row.period_end,
    row.collected,
    row.refunds,
    row.tds_percent,
    row.tds_amount,
    row.net_amount,
    upi,
  ].join(',');
  return { row, csv: `${header}\n${line}\n` };
};

module.exports = { quote, exportBatch };
