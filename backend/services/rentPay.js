/**
 * Tenant self-pay: create a gateway order for the remaining invoice balance,
 * then capture into the same applyCollection path staff collect uses.
 */
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { sequelize, RentPayment, PaymentOrder, PaymentEvent, Tenant, User, Hostel } = require('../models');
const logger = require('../config/logger');
const { getGateway } = require('./paymentGateway');
const { remainingOf, round2, mapGatewayMethod, applyCollection, UNPAID_STATUSES } = require('./rentCollect');

const ORDER_REUSE_MS = 25 * 60 * 1000;

const loadInvoice = async (id, transaction) => RentPayment.findByPk(id, {
  include: [
    { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] }] },
    { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
  ],
  transaction,
  lock: transaction ? transaction.LOCK.UPDATE : undefined,
});

const reuseOpenOrder = async (invoice, amount, provider) => {
  const open = await PaymentOrder.findOne({
    where: {
      rent_payment_id: invoice.id,
      provider,
      status: 'created',
      amount,
      created_at: { [Op.gte]: new Date(Date.now() - ORDER_REUSE_MS) },
    },
    order: [['id', 'DESC']],
  });
  return open;
};

const createPayOrder = async (invoice, tenantUser, requestedAmount) => {
  const remaining = remainingOf(invoice);
  if (remaining <= 0.009 || !UNPAID_STATUSES.includes(invoice.status)) {
    return { already_paid: true, payment: invoice };
  }

  let amount = remaining;
  if (requestedAmount != null && requestedAmount !== '') {
    amount = Math.round(Number(requestedAmount) * 100) / 100;
    if (!(amount >= 1)) {
      const err = new Error('Amount must be at least ₹1');
      err.statusCode = 422;
      throw err;
    }
    if (amount - remaining > 0.009) {
      const err = new Error('Amount exceeds the balance due');
      err.statusCode = 422;
      throw err;
    }
    const paidParts = await PaymentOrder.count({
      where: { rent_payment_id: invoice.id, status: 'paid' },
    });
    // Two installments max: the second payment has to clear whatever is left.
    if (paidParts >= 1 && remaining - amount > 0.009) {
      const err = new Error('The second payment must clear the remaining balance');
      err.statusCode = 422;
      throw err;
    }
  }

  const gateway = getGateway();
  const existing = await reuseOpenOrder(invoice, amount, gateway.name);
  if (existing) {
    return formatOrder(existing, invoice, gateway, tenantUser);
  }

  const created = await gateway.createOrder({
    amountRupees: amount,
    receipt: invoice.invoice_number || `rent-${invoice.id}`,
    notes: {
      rent_payment_id: String(invoice.id),
      tenant_id: String(invoice.tenant_id),
      invoice: invoice.invoice_number || '',
    },
  });

  const order = await PaymentOrder.create({
    rent_payment_id: invoice.id,
    tenant_id: invoice.tenant_id,
    hostel_id: invoice.hostel_id,
    order_type: 'rent',
    provider: gateway.name,
    gateway_order_id: created.id,
    amount: amount,
    currency: created.currency || 'INR',
    status: 'created',
  });

  return formatOrder(order, invoice, gateway, tenantUser);
};

const formatOrder = (order, invoice, gateway, tenantUser) => {
  const amountPaise = Math.round(Number(order.amount) * 100);
  const user = tenantUser || invoice.tenant?.user || {};
  return {
    already_paid: false,
    gateway: gateway.name,
    sandbox: gateway.name === 'mock',
    key_id: gateway.publicKey(),
    order_id: order.gateway_order_id,
    amount: Number(order.amount),
    amount_paise: amountPaise,
    currency: order.currency || 'INR',
    name: invoice.hostel?.name || 'Vita Stay',
    description: `Rent ${invoice.month_year} · ${invoice.invoice_number || `#${invoice.id}`}`,
    invoice: {
      id: invoice.id,
      invoice_number: invoice.invoice_number,
      receipt_number: invoice.receipt_number,
      month_year: invoice.month_year,
      status: invoice.status,
      total_amount: Number(invoice.total_amount),
      paid_amount: Number(invoice.paid_amount),
      balance: remainingOf(invoice),
    },
    prefill: {
      name: `${user.first_name || ''} ${user.last_name || ''}`.trim(),
      email: user.email || '',
      contact: user.phone || '',
    },
  };
};

const recordEvent = async ({ provider, eventId, eventType, rentPaymentId, payload, transaction }) => {
  if (!eventId) return { duplicate: false };
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  try {
    await PaymentEvent.create({
      provider,
      provider_event_id: String(eventId),
      event_type: eventType || null,
      rent_payment_id: rentPaymentId || null,
      payload: raw,
    }, { transaction });
    logger.info('payment webhook stored', {
      provider,
      provider_event_id: String(eventId),
      event_type: eventType || null,
    });
    return { duplicate: false };
  } catch (err) {
    const code = err.original?.code || err.parent?.code;
    const errno = Number(err.original?.errno || err.parent?.errno);
    const duplicate = err.name === 'SequelizeUniqueConstraintError'
      || code === 'ER_DUP_ENTRY'
      || errno === 1062
      || /Duplicate entry/i.test(err.message || '');
    if (duplicate) {
      logger.info('payment webhook duplicate', {
        provider,
        provider_event_id: String(eventId),
        event_type: eventType || null,
      });
      return { duplicate: true };
    }
    throw err;
  }
};

const captureOrder = async ({
  gatewayOrderId,
  gatewayPaymentId,
  method,
  eventId,
  eventType,
  payload,
  collectedBy,
}) => {
  const t = await sequelize.transaction();
  try {
    const order = await PaymentOrder.findOne({
      where: { gateway_order_id: gatewayOrderId },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!order) {
      await t.rollback();
      const err = new Error('Gateway order not found');
      err.statusCode = 404;
      throw err;
    }

    const recorded = await recordEvent({
      provider: order.provider,
      eventId: eventId || gatewayPaymentId,
      eventType,
      rentPaymentId: order.rent_payment_id,
      payload,
      transaction: t,
    });

    if (order.status === 'paid') {
      const payment = await RentPayment.findByPk(order.rent_payment_id, { transaction: t });
      const pendingRefund = Number(order.refund_amount) > 0.009 && !order.gateway_refund_id;
      await t.commit();
      if (pendingRefund) {
        await refundGatewayPayment(order, {
          amountRupees: Number(order.refund_amount),
          receipt: `rent-excess-${order.id}`,
          notes: { reason: 'above invoice balance' },
        });
      }
      return { payment, order, duplicate: true };
    }

    const invoice = await RentPayment.findByPk(order.rent_payment_id, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!invoice) {
      await t.rollback();
      const err = new Error('Payment not found');
      err.statusCode = 404;
      throw err;
    }

    const captured = round2(order.amount);
    const remaining = remainingOf(invoice);
    const keep = remaining > 0.009 ? round2(Math.min(captured, remaining)) : 0;
    const result = keep > 0
      ? await applyCollection({
        paymentId: order.rent_payment_id,
        paidAmount: keep,
        method: mapGatewayMethod(method),
        reference: gatewayPaymentId,
        collectedBy,
        paidDate: dayjs().format('YYYY-MM-DD'),
        transaction: t,
      })
      : { payment: invoice, duplicate: false, alreadyPaid: true };

    const paymentId = gatewayPaymentId || order.gateway_payment_id;
    await order.update({
      status: 'paid',
      gateway_payment_id: paymentId,
      payment_method: mapGatewayMethod(method),
    }, { transaction: t });

    const excess = result.duplicate ? 0 : round2(captured - keep);
    await order.update({ refund_amount: excess }, { transaction: t });
    await t.commit();
    require('./gateSync').syncPerson(result.payment.hostel_id, 'resident', result.payment.tenant_id).catch(() => {});
    if (result.payment.status === 'paid' && !result.duplicate && !result.alreadyPaid) {
      require('./notifyService').notifyRentReceipt(result.payment).catch(() => {});
    }
    if (excess > 0.009) {
      await refundGatewayPayment(order, {
        amountRupees: excess,
        receipt: `rent-excess-${order.id}`,
        notes: { reason: 'above invoice balance' },
      });
    }
    return {
      payment: result.payment,
      order,
      duplicate: result.duplicate || recorded.duplicate,
      alreadyPaid: result.alreadyPaid,
      refunded: excess,
    };
  } catch (err) {
    if (!t.finished) await t.rollback();
    throw err;
  }
};

const refundGatewayPayment = async (order, { amountRupees, receipt, notes }) => {
  if (order.gateway_refund_id) return order.gateway_refund_id;
  if (!(Number(amountRupees) > 0.009)) return null;
  if (!order.gateway_payment_id) {
    const err = new Error(`Cannot refund ${order.gateway_order_id}: the capture has no payment id`);
    err.statusCode = 502;
    throw err;
  }
  const result = await getGateway().refund({
    paymentId: order.gateway_payment_id,
    amountRupees,
    receipt,
    notes,
  });
  const refundId = result.id || receipt;
  await order.update({ gateway_refund_id: refundId });
  return refundId;
};

const failOrder = async ({
  gatewayOrderId,
  gatewayPaymentId,
  eventId,
  eventType,
  payload,
}) => {
  const t = await sequelize.transaction();
  try {
    const order = await PaymentOrder.findOne({
      where: { gateway_order_id: gatewayOrderId },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!order) {
      await t.rollback();
      const err = new Error('Gateway order not found');
      err.statusCode = 404;
      throw err;
    }

    const recorded = await recordEvent({
      provider: order.provider,
      eventId: eventId || gatewayPaymentId,
      eventType,
      rentPaymentId: order.rent_payment_id,
      payload,
      transaction: t,
    });

    if (order.status === 'paid') {
      await t.commit();
      return { order, duplicate: recorded.duplicate, ignored: true };
    }
    if (order.status === 'created') {
      await order.update({
        status: 'failed',
        gateway_payment_id: gatewayPaymentId || order.gateway_payment_id,
      }, { transaction: t });
    }
    await t.commit();
    return { order, duplicate: recorded.duplicate };
  } catch (err) {
    try { await t.rollback(); } catch { /* already rolled back */ }
    throw err;
  }
};

module.exports = {
  loadInvoice,
  createPayOrder,
  captureOrder,
  failOrder,
  recordEvent,
  refundGatewayPayment,
};
