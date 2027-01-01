/**
 * BIC-050 — UPI Autopay / e-mandate for rent.
 * Mock provider always available; live Razorpay mandates when keys exist.
 * RBI: max amount capped, explicit consent, notify before debit, retry failed.
 */
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { getGateway } = require('./paymentGateway');
const { remainingOf, applyCollection, UNPAID_STATUSES } = require('./rentCollect');

const PRE_NOTIFY_HOURS = 24;
const MAX_RETRIES = 3;

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const serialize = (tenant) => ({
  status: tenant.rent_mandate_status || 'none',
  mandate_id: tenant.rent_mandate_id || null,
  provider: tenant.rent_mandate_provider || null,
  max_amount: tenant.rent_mandate_max_amount != null ? Number(tenant.rent_mandate_max_amount) : null,
  consent_at: tenant.rent_mandate_consent_at || null,
  next_debit_at: tenant.rent_mandate_next_debit_at || null,
  last_debit_at: tenant.rent_mandate_last_debit_at || null,
  fail_count: Number(tenant.rent_mandate_fail_count) || 0,
  active: tenant.rent_mandate_status === 'active',
});

const loadTenantForUser = async (userId) => {
  const { Tenant } = require('../models');
  const tenant = await Tenant.findOne({ where: { user_id: userId }, order: [['id', 'DESC']] });
  if (!tenant) httpError(404, 'Tenant profile not found');
  return tenant;
};

const createMandate = async ({ user, maxAmount }) => {
  const tenant = await loadTenantForUser(user.id);
  if (!['active'].includes(tenant.status)) httpError(422, 'Only active residents can enable Autopay');

  const cap = Number(maxAmount != null ? maxAmount : tenant.monthly_rent || 0);
  if (!(cap >= 500)) httpError(422, 'max_amount must be at least ₹500 (RBI e-mandate style cap)');

  if (tenant.rent_mandate_status === 'active' && tenant.rent_mandate_id) {
    return { ...serialize(tenant), message: 'Autopay already active' };
  }

  const gateway = getGateway();
  const mandateId = gateway.name === 'razorpay' && typeof gateway.createMandate === 'function'
    ? (await gateway.createMandate({
      customerId: `tenant_${tenant.id}`,
      maxAmount: cap,
      notes: { tenant_id: String(tenant.id) },
    })).id
    : `mand_mock_${tenant.id}_${Date.now()}`;

  await tenant.update({
    rent_mandate_id: mandateId,
    rent_mandate_status: 'active',
    rent_mandate_max_amount: cap,
    rent_mandate_provider: gateway.name,
    rent_mandate_consent_at: new Date(),
    rent_mandate_fail_count: 0,
    rent_mandate_next_debit_at: dayjs().add(1, 'month').date(tenant.rent_due_day || 5).format('YYYY-MM-DD'),
  });

  const { Notification } = require('../models');
  await Notification.create({
    user_id: user.id,
    title: 'Rent Autopay enabled',
    message: `UPI Autopay is on (max ₹${cap}/debit). We notify you before each debit. You can revoke anytime.`,
    type: 'rent',
    data: { kind: 'rent_mandate_active', mandate_id: mandateId },
  }).catch(() => null);

  return { ...serialize(tenant), message: 'Autopay enabled', sandbox: gateway.name === 'mock' };
};

const revokeMandate = async ({ user }) => {
  const tenant = await loadTenantForUser(user.id);
  if (!tenant.rent_mandate_id || tenant.rent_mandate_status === 'none') {
    return { ...serialize(tenant), message: 'No active mandate' };
  }
  await tenant.update({
    rent_mandate_status: 'revoked',
    rent_mandate_next_debit_at: null,
  });
  return { ...serialize(tenant), message: 'Autopay revoked' };
};

const notifyUpcomingDebits = async ({ withinHours = PRE_NOTIFY_HOURS } = {}) => {
  const { Tenant, RentPayment, User, Notification, RentMandateDebit } = require('../models');
  const until = dayjs().add(withinHours, 'hour');
  const tenants = await Tenant.findAll({
    where: {
      rent_mandate_status: 'active',
      rent_mandate_id: { [Op.ne]: null },
      status: 'active',
    },
  });

  const unpaid = tenants.length
    ? await RentPayment.findAll({
      where: { tenant_id: { [Op.in]: tenants.map((tenant) => tenant.id) }, status: { [Op.in]: UNPAID_STATUSES } },
      order: [['due_date', 'ASC']],
    })
    : [];
  const firstDue = new Map();
  unpaid.forEach((row) => { if (!firstDue.has(row.tenant_id)) firstDue.set(row.tenant_id, row); });
  const told = unpaid.length
    ? await RentMandateDebit.findAll({
      where: {
        rent_payment_id: { [Op.in]: [...firstDue.values()].map((row) => row.id) },
        status: { [Op.in]: ['notified', 'scheduled', 'success'] },
      },
      attributes: ['rent_payment_id'],
      raw: true,
    })
    : [];
  const toldIds = new Set(told.map((row) => Number(row.rent_payment_id)));
  const users = tenants.length
    ? await User.findAll({ where: { id: tenants.map((tenant) => tenant.user_id).filter(Boolean) }, attributes: ['id'] })
    : [];
  const userIds = new Set(users.map((user) => Number(user.id)));

  let notified = 0;
  for (const tenant of tenants) {
    const invoice = firstDue.get(tenant.id);
    if (!invoice) continue;
    const due = dayjs(invoice.due_date);
    if (due.isAfter(until)) continue;
    const amount = remainingOf(invoice);
    if (amount <= 0) continue;
    const max = Number(tenant.rent_mandate_max_amount) || 0;
    if (max > 0 && amount > max) continue;

    if (toldIds.has(Number(invoice.id))) continue;

    await RentMandateDebit.create({
      tenant_id: tenant.id,
      rent_payment_id: invoice.id,
      mandate_id: tenant.rent_mandate_id,
      amount,
      status: 'notified',
      attempt: 1,
      provider: tenant.rent_mandate_provider,
      notified_at: new Date(),
    });

    if (userIds.has(Number(tenant.user_id))) {
      await Notification.create({
        user_id: tenant.user_id,
        title: 'Rent Autopay tomorrow',
        message: `We will debit ₹${amount.toFixed(0)} for ${invoice.month_year} via your Autopay mandate. Revoke in Rent if needed.`,
        type: 'rent',
        data: { kind: 'rent_mandate_pre_notify', rent_payment_id: invoice.id },
      }).catch(() => null);
    }
    notified += 1;
  }
  return { notified };
};

const processDueDebits = async ({ forceInvoiceId = null } = {}) => {
  const { Tenant, RentPayment, RentMandateDebit } = require('../models');
  const where = forceInvoiceId
    ? { rent_payment_id: forceInvoiceId, status: { [Op.in]: ['notified', 'scheduled', 'failed'] } }
    : {
      status: { [Op.in]: ['notified', 'scheduled', 'failed'] },
      attempt: { [Op.lte]: MAX_RETRIES },
      [Op.or]: [
        { notified_at: { [Op.lte]: dayjs().subtract(PRE_NOTIFY_HOURS, 'hour').toDate() } },
        { status: 'failed' },
      ],
    };

  const rows = await RentMandateDebit.findAll({
    where,
    order: [['id', 'ASC']],
    limit: 50,
  });

  let success = 0;
  let failed = 0;
  for (const row of rows) {
    const tenant = await Tenant.findByPk(row.tenant_id);
    if (!tenant || tenant.rent_mandate_status !== 'active') {
      await row.update({ status: 'skipped', processed_at: new Date(), error_message: 'Mandate inactive' });
      continue;
    }
    const invoice = await RentPayment.findByPk(row.rent_payment_id);
    if (!invoice || !UNPAID_STATUSES.includes(invoice.status)) {
      await row.update({ status: 'skipped', processed_at: new Date(), error_message: 'Invoice already settled' });
      continue;
    }
    const amount = remainingOf(invoice);
    const max = Number(tenant.rent_mandate_max_amount) || 0;
    if (amount <= 0 || (max > 0 && amount > max)) {
      await row.update({ status: 'skipped', processed_at: new Date(), error_message: 'Amount over mandate cap' });
      continue;
    }

    const { sequelize } = require('../models');
    const t = await sequelize.transaction();
    try {
      const paymentId = `pay_autopay_${invoice.id}_${Date.now()}`;
      const collected = await applyCollection({
        paymentId: invoice.id,
        paidAmount: amount,
        method: 'upi',
        reference: paymentId,
        collectedBy: null,
        paidDate: dayjs().format('YYYY-MM-DD'),
        transaction: t,
      });
      await row.update({
        status: 'success',
        amount,
        gateway_payment_id: paymentId,
        processed_at: new Date(),
        error_message: null,
      }, { transaction: t });
      await tenant.update({
        rent_mandate_last_debit_at: new Date(),
        rent_mandate_fail_count: 0,
        rent_mandate_next_debit_at: dayjs().add(1, 'month').date(tenant.rent_due_day || 5).format('YYYY-MM-DD'),
      }, { transaction: t });
      await t.commit();
      require('./gateSync').syncPerson(collected.payment.hostel_id, 'resident', collected.payment.tenant_id).catch(() => {});
      if (collected.payment.status === 'paid' && !collected.duplicate && !collected.alreadyPaid) {
        require('./notifyService').notifyRentReceipt(collected.payment).catch(() => {});
      }
      success += 1;
    } catch (err) {
      try { await t.rollback(); } catch { /* already done */ }
      const attempt = Number(row.attempt) + 1;
      await row.update({
        status: 'failed',
        attempt,
        processed_at: new Date(),
        error_message: String(err.message || 'debit failed').slice(0, 500),
      });
      await tenant.update({
        rent_mandate_fail_count: Number(tenant.rent_mandate_fail_count || 0) + 1,
        rent_mandate_status: attempt > MAX_RETRIES ? 'failed' : tenant.rent_mandate_status,
      });
      failed += 1;
    }
  }
  return { success, failed, processed: rows.length };
};

/** Test/dev helper: notify + debit one invoice for an active mandate. */
const runOnceForInvoice = async ({ tenant, invoice }) => {
  if (tenant.rent_mandate_status !== 'active') httpError(422, 'Mandate not active');
  const { RentMandateDebit } = require('../models');
  const amount = remainingOf(invoice);
  const debit = await RentMandateDebit.create({
    tenant_id: tenant.id,
    rent_payment_id: invoice.id,
    mandate_id: tenant.rent_mandate_id,
    amount,
    status: 'notified',
    attempt: 1,
    provider: tenant.rent_mandate_provider,
    notified_at: dayjs().subtract(PRE_NOTIFY_HOURS + 1, 'hour').toDate(),
  });
  const result = await processDueDebits({ forceInvoiceId: invoice.id });
  await debit.reload();
  return { debit, result };
};

module.exports = {
  serialize,
  createMandate,
  revokeMandate,
  notifyUpcomingDebits,
  processDueDebits,
  runOnceForInvoice,
  PRE_NOTIFY_HOURS,
  MAX_RETRIES,
};
