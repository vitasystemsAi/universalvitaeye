const { tenantStanding, standingsByMobile } = require('../services/eyeStanding');

describe('eyeStanding', () => {
  it('maps inactive and moved-out tenants to INACTIVE', () => {
    expect(tenantStanding('inactive')).toEqual({ status: 'INACTIVE', reason: 'Marked inactive in Vita Stay' });
    expect(tenantStanding('moved_out')).toEqual({ status: 'INACTIVE', reason: 'Moved out in Vita Stay' });
  });

  it('maps a gate hold to SUSPENDED', () => {
    expect(tenantStanding('active', [{ access: 'hold', hold_reason: 'Fee overdue' }])).toEqual({
      status: 'SUSPENDED',
      reason: 'Fee overdue',
    });
  });

  it('keeps an active tenant ACTIVE when the gate is open', () => {
    expect(tenantStanding('active', [{ access: 'open' }])).toEqual({ status: 'ACTIVE', reason: null });
    expect(tenantStanding('pending')).toEqual({ status: 'ACTIVE', reason: null });
  });

  it('prefers the stronger standing when the same mobile appears twice', () => {
    const rows = standingsByMobile([
      { stayTenantId: 1, name: 'Old', mobile: '9876543210', status: 'INACTIVE', reason: 'Moved out' },
      { stayTenantId: 2, name: 'New', mobile: '9876543210', status: 'ACTIVE', reason: null },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].stayTenantId).toBe(2);
    expect(rows[0].status).toBe('ACTIVE');
  });
});
