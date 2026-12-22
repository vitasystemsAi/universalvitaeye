const { summarizeRows } = require('../services/rdsAvailability');

describe('RDS branch bed counts', () => {
  test('one vacant bed in a triple room is visible to seekers', () => {
    const summary = summarizeRows([
      { room_type: 'triple', beds_available: '1', beds_reserved: '0', beds_total: '3', monthly_rent_from: '8500', is_ac: 0 },
    ]);
    expect(summary.beds_available).toBe(1);
    expect(summary.beds_total).toBe(3);
    expect(summary.roomTypes[0].full).toBe(false);
    expect(summary.roomTypes[0].vacantBeds).toBe(1);
    expect(summary.monthly_rent_from).toBe(8500);
  });
});
