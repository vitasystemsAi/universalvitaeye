const { groupScansByDay } = require('../services/gateDays');

test('punches on one day collapse to first in, last out, and the span', () => {
  const report = groupScansByDay([
    { scanned_at: '2026-10-15T14:29:00', result: 'opened', device_name: 'Main gate', device_serial: 'QT1' },
    { scanned_at: '2026-10-15T02:05:36', result: 'opened', device_name: 'Main gate', device_serial: 'QT1' },
    { scanned_at: '2026-10-14T08:00:00', result: 'held', device_serial: 'QT1' },
  ]);
  expect(report.totals.punches).toBe(3);
  expect(report.totals.active_days).toBe(2);
  expect(report.days[0].date).toBe('2026-10-15');
  expect(report.days[0].punches).toBe(2);
  expect(report.days[0].first_in).toBe('02:05:36 am');
  expect(report.days[0].last_out).toBe('02:29:00 pm');
  expect(report.days[0].span).toBe('12h 23m active');
  expect(report.days[0].events).toHaveLength(2);
  expect(report.days[1].serial).toBe('QT1');
});
