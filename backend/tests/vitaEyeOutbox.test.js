const { signPayload } = require('../services/vitaEyeOutbox');

describe('vitaEyeOutbox', () => {
  it('signs the timestamp and raw body with HMAC-SHA256', () => {
    const signature = signPayload('link-secret', '1700000000000', '{"type":"tenant.updated"}');
    expect(signature).toMatch(/^[a-f0-9]{64}$/);
    expect(signPayload('link-secret', '1700000000000', '{"type":"tenant.updated"}')).toBe(signature);
    expect(signPayload('other-secret', '1700000000000', '{"type":"tenant.updated"}')).not.toBe(signature);
  });
});
