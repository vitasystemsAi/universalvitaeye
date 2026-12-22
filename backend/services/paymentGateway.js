/**
 * DEC-08: one Indian gateway for MVP — Razorpay hosted checkout (UPI + cards).
 * Mock driver is for tests and local demo without merchant keys. Production forbids mock.
 */
const razorpay = require('./gateways/razorpay');
const mock = require('./gateways/mock');
const { parseGatewayEvent } = require('./gateways/parseEvent');

const CAPTURE_EVENTS = ['payment.captured', 'order.paid'];
const FAIL_EVENTS = ['payment.failed', 'order.cancelled', 'payment.cancelled'];

const configuredName = () => String(process.env.PAYMENT_GATEWAY || '').trim().toLowerCase();

const nodeEnv = () => process.env.NODE_ENV || 'development';

const getGateway = () => {
  const name = configuredName();
  const env = nodeEnv();
  if (name === 'razorpay') return razorpay;
  if (name !== 'mock' && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) return razorpay;
  // Mock marks a booking paid with no charge. Only an explicit local/test flag may do that.
  if (name === 'mock' && (env === 'development' || env === 'test')) return mock;
  if (!name && env === 'test') return mock;
  const err = new Error('PAYMENT_GATEWAY must be razorpay, or mock when NODE_ENV is development or test');
  err.statusCode = 503;
  throw err;
};

const gatewayName = () => getGateway().name;

module.exports = {
  getGateway,
  gatewayName,
  CAPTURE_EVENTS,
  FAIL_EVENTS,
  parseGatewayEvent,
};
