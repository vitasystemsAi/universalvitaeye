const mock = require('../services/gateways/mock');
const { mapGatewayMethod, remainingOf } = require('../services/rentCollect');
const { getGateway, gatewayName } = require('../services/paymentGateway');

describe('payment gateway adapter', () => {
  it('uses the mock driver under NODE_ENV=test', () => {
    expect(gatewayName()).toBe('mock');
  });

  it('refuses the mock driver outside development and test', () => {
    const prev = {
      NODE_ENV: process.env.NODE_ENV,
      PAYMENT_GATEWAY: process.env.PAYMENT_GATEWAY,
      RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    };
    const restore = () => {
      process.env.NODE_ENV = prev.NODE_ENV;
      process.env.PAYMENT_GATEWAY = prev.PAYMENT_GATEWAY;
      if (prev.RAZORPAY_KEY_ID === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = prev.RAZORPAY_KEY_ID;
      if (prev.RAZORPAY_KEY_SECRET === undefined) delete process.env.RAZORPAY_KEY_SECRET;
      else process.env.RAZORPAY_KEY_SECRET = prev.RAZORPAY_KEY_SECRET;
    };
    try {
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
      process.env.NODE_ENV = 'staging';
      delete process.env.PAYMENT_GATEWAY;
      expect(() => getGateway()).toThrow(/PAYMENT_GATEWAY/);
      process.env.NODE_ENV = 'production';
      process.env.PAYMENT_GATEWAY = 'mock';
      expect(() => getGateway()).toThrow(/PAYMENT_GATEWAY/);
      process.env.NODE_ENV = 'prod';
      expect(() => getGateway()).toThrow(/PAYMENT_GATEWAY/);
    } finally {
      restore();
    }
  });

  it('maps Razorpay methods onto rent_payments enum', () => {
    expect(mapGatewayMethod('upi')).toBe('upi');
    expect(mapGatewayMethod('card')).toBe('card');
    expect(mapGatewayMethod('netbanking')).toBe('online');
  });

  it('computes remaining balance', () => {
    expect(remainingOf({ total_amount: 8000, paid_amount: 2000 })).toBe(6000);
    expect(remainingOf({ total_amount: 8000, paid_amount: 8000 })).toBe(0);
  });

  it('rejects a webhook with a bad signature', () => {
    const raw = '{"event":"payment.captured"}';
    expect(mock.verifyWebhook(raw, 'deadbeef')).toBe(false);
    const good = require('crypto')
      .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET || 'test-webhook-secret')
      .update(raw)
      .digest('hex');
    expect(mock.verifyWebhook(raw, good)).toBe(true);
  });

  it('rejects the old built-in mock secret when none is configured', () => {
    const prev = process.env.PAYMENT_WEBHOOK_SECRET;
    const prevKey = process.env.RAZORPAY_KEY_SECRET;
    delete process.env.PAYMENT_WEBHOOK_SECRET;
    delete process.env.RAZORPAY_KEY_SECRET;
    try {
      const raw = '{"event":"payment.captured"}';
      const forged = require('crypto').createHmac('sha256', 'mock-webhook-secret').update(raw).digest('hex');
      expect(mock.verifyWebhook(raw, forged)).toBe(false);
      expect(mock.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: forged })).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
      else process.env.PAYMENT_WEBHOOK_SECRET = prev;
      if (prevKey === undefined) delete process.env.RAZORPAY_KEY_SECRET;
      else process.env.RAZORPAY_KEY_SECRET = prevKey;
    }
  });
});
