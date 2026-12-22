const { readerOffline, commandStuck, OFFLINE_AFTER_MS, STUCK_AFTER_MS } = require('../services/gateDesk');
const { rentNoticeKind } = require('../services/notifyService');

describe('gate desk signals', () => {
  const now = new Date('2026-12-14T10:00:00+05:30').getTime();

  test('a reader that has not called in for 3 minutes is offline', () => {
    expect(readerOffline(null, now)).toBe(true);
    expect(readerOffline(new Date(now - OFFLINE_AFTER_MS - 1000).toISOString(), now)).toBe(true);
    expect(readerOffline(new Date(now - 30 * 1000).toISOString(), now)).toBe(false);
  });

  test('failed commands and pending commands older than 10 minutes are stuck', () => {
    expect(commandStuck({ state: 'failed', updated_at: new Date(now).toISOString() }, now)).toBe(true);
    expect(commandStuck({ state: 'pending', updated_at: new Date(now - STUCK_AFTER_MS - 1000).toISOString() }, now)).toBe(true);
    expect(commandStuck({ state: 'pending', updated_at: new Date(now - 20 * 1000).toISOString() }, now)).toBe(false);
    expect(commandStuck({ state: 'acked', updated_at: new Date(now - STUCK_AFTER_MS - 1000).toISOString() }, now)).toBe(false);
  });

  test('grace days use the gate warning and earlier days stay a rent reminder', () => {
    expect(rentNoticeKind(-1)).toBe('rent_due');
    expect(rentNoticeKind(0)).toBe('gate_grace');
    expect(rentNoticeKind(3)).toBe('gate_grace');
    expect(rentNoticeKind(4)).toBe('rent_due');
  });
});
