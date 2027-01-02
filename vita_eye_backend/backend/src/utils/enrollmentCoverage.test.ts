import { describe, expect, it } from 'vitest';
import type { StayStanding } from '../services/vitaStayLink';
import { missingFaces } from './enrollmentCoverage';

const stay = (name: string, mobile: string | null, more: Partial<StayStanding> = {}): StayStanding => ({ stayTenantId: 1, name, mobile, roomNumber: '101', status: 'ACTIVE', ...more });
const reg = (id: string, referenceId: string, enrollmentStatus = 'ENROLLED', status = 'ACTIVE') => ({ id, referenceId, enrollmentStatus, status });

describe('missingFaces', () => {
  it('counts people here and lists only those the cameras cannot recognise', () => {
    const out = missingFaces(
      [stay('In', '+91 9000000001'), stay('New', '9000000002'), stay('Started', '9000000003'), stay('Failed', '9000000004'), stay('Off', '9000000005')],
      [reg('p1', '9000000001'), reg('p3', '9000000003', 'PENDING'), reg('p4', '9000000004', 'FAILED'), reg('p5', '9000000005', 'ENROLLED', 'INACTIVE')],
    );
    expect(out).toMatchObject({ total: 5, recognised: 1 });
    expect(Object.fromEntries(out.missing.map((m) => [m.name, [m.reason, m.personId]]))).toEqual({
      New: ['NOT_REGISTERED', null],
      Started: ['NO_FACE', 'p3'],
      Failed: ['FAILED', 'p4'],
      Off: ['SWITCHED_OFF', 'p5'],
    });
  });

  it('leaves out people who moved out', () => {
    expect(missingFaces([stay('Gone', '9000000001', { status: 'INACTIVE' })], [])).toEqual({ total: 0, recognised: 0, missing: [] });
  });

  it('counts suspended people: recognised with a face, listed without one', () => {
    const out = missingFaces(
      [stay('Held', '9000000001', { status: 'SUSPENDED' }), stay('Held no face', '9000000002', { status: 'SUSPENDED' })],
      [reg('p1', '9000000001', 'ENROLLED', 'SUSPENDED')],
    );
    expect(out).toMatchObject({ total: 2, recognised: 1 });
    expect(out.missing).toMatchObject([{ name: 'Held no face', suspended: true }]);
  });

  it('says why somebody cannot be registered yet', () => {
    const [row] = missingFaces([stay('No phone', null)], []).missing;
    expect(row).toMatchObject({ reason: 'NOT_REGISTERED', ready: false, mobile: null });
    expect(row.blockedReason).toContain('mobile');
  });

  it('sorts rooms the way people count them, staff last', () => {
    const out = missingFaces([stay('Cook', '9000000009', { personType: 'staff', roomNumber: '' }), stay('B', '9000000001', { roomNumber: '1001' }), stay('A', '9000000002', { roomNumber: '201' })], []);
    expect(out.missing.map((m) => m.name)).toEqual(['A', 'B', 'Cook']);
  });
});
