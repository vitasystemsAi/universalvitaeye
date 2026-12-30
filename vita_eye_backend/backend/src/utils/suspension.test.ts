import { describe, expect, it } from 'vitest';
import { photoHidden, suspensionKind, suspensionResolution } from './suspension';

describe('suspension', () => {
  it('tells unpaid rent apart from other holds', () => {
    expect(suspensionKind(suspensionResolution('Rent due 2026-12-05 is unpaid after the 3-day grace'))).toBe('RENT_DUE');
    expect(suspensionKind(suspensionResolution('Rent unpaid after grace period'))).toBe('RENT_DUE');
    expect(suspensionKind(suspensionResolution('Manually restricted at the desk'))).toBe('OTHER');
    expect(suspensionKind(suspensionResolution(null))).toBe('OTHER');
    expect(suspensionKind('AUTO_KNOWN')).toBeNull();
  });

  it('shows a photo only for a suspended person or someone not recognised', () => {
    expect(photoHidden({ eventType: 'KNOWN', resolution: 'AUTO_KNOWN' })).toBe(true);
    expect(photoHidden({ eventType: 'KNOWN', resolution: null })).toBe(true);
    expect(photoHidden({ eventType: 'KNOWN', resolution: 'SUSPENDED_RENT_DUE' })).toBe(false);
    expect(photoHidden({ eventType: 'UNCERTAIN', resolution: null })).toBe(false);
  });
});
