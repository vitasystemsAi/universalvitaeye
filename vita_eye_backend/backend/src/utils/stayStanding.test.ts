import { describe, expect, it } from 'vitest';
import { standingChange, type LinkedPerson } from './stayStanding';

const person = (patch: Partial<LinkedPerson> = {}): LinkedPerson => ({
  referenceId: '9876543210',
  status: 'ACTIVE',
  stayStatus: null,
  stayReason: null,
  ...patch,
});

describe('standingChange', () => {
  it('leaves a hand-registered person alone until Vita Stay lists them', () => {
    expect(standingChange(person(), undefined)).toBeNull();
  });

  it('marks a linked tenant inactive when Vita Stay does', () => {
    const change = standingChange(person({ stayStatus: 'ACTIVE' }), {
      mobile: '9876543210',
      status: 'INACTIVE',
      reason: 'Marked inactive in Vita Stay',
    });
    expect(change).toEqual({
      status: 'INACTIVE',
      stayStatus: 'INACTIVE',
      stayReason: 'Marked inactive in Vita Stay',
    });
  });

  it('suspends a linked tenant when Vita Stay restricts gate access', () => {
    const change = standingChange(person({ stayStatus: 'ACTIVE' }), {
      mobile: '9876543210',
      status: 'SUSPENDED',
      reason: 'Gate access restricted in Vita Stay',
    });
    expect(change?.status).toBe('SUSPENDED');
  });

  it('allows them again when Vita Stay makes the tenant active', () => {
    const change = standingChange(
      person({ status: 'INACTIVE', stayStatus: 'INACTIVE', stayReason: 'Marked inactive in Vita Stay' }),
      { mobile: '9876543210', status: 'ACTIVE', reason: null },
    );
    expect(change).toEqual({ status: 'ACTIVE', stayStatus: 'ACTIVE', stayReason: null });
  });

  it('does not re-allow someone an admin restricted before the first Vita Stay sync', () => {
    const change = standingChange(person({ status: 'SUSPENDED' }), {
      mobile: '9876543210',
      status: 'ACTIVE',
      reason: null,
    });
    expect(change).toEqual({ status: null, stayStatus: 'ACTIVE', stayReason: null });
  });

  it('marks a previously linked tenant inactive when they disappear from Vita Stay', () => {
    const change = standingChange(person({ stayStatus: 'ACTIVE' }), undefined);
    expect(change).toEqual({
      status: 'INACTIVE',
      stayStatus: 'INACTIVE',
      stayReason: 'Removed from Vita Stay',
    });
  });
});
