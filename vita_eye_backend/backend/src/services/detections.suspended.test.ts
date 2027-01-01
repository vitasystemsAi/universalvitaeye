import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  status: 'SUSPENDED',
  alerts: true,
  reason: 'Rent due 2026-12-05 is unpaid after the 3-day grace' as string | null,
  rows: [] as any[],
  evidence: [] as any[],
  emit: vi.fn(),
}));

vi.mock('../config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../config/redis', () => ({ redis: { set: async () => 'OK', del: async () => 1 } }));
vi.mock('../models', () => ({
  Camera: {}, EventNote: {}, User: {}, EventEvidence: {},
  Organization: { findByPk: async () => null },
  RegisteredPerson: {
    findOne: async ({ where }: any) => {
      const allowed = Object.getOwnPropertySymbols(where.status).flatMap((s) => where.status[s]);
      return allowed.includes(h.status) ? { id: where.id, status: h.status } : null;
    },
  },
  DetectionEvent: {
    create: async (row: any) => { const e = { id: 'e1', ...row }; h.rows.push(e); return e; },
    findByPk: async () => ({ ...h.rows.at(-1), evidence: h.evidence }),
  },
  sequelize: { transaction: async (fn: any) => fn({}) },
}));
vi.mock('../sockets/emitter', () => ({ emitToOrg: h.emit }));
vi.mock('./audit.service', () => ({ audit: vi.fn() }));
vi.mock('./evidence.service', () => ({
  writeEvidenceFile: async () => ({ cleanup: async () => undefined }),
  createEvidenceRow: async (_f: any, _id: any, _d: any, _t: any, type: string) => { h.evidence.push({ id: type, evidenceType: type, expiresAt: null }); },
}));
vi.mock('./notifications.service', () => ({ notifyForEvent: vi.fn(), countUnrecognizedToday: vi.fn() }));
vi.mock('./scope', () => ({}));
vi.mock('./settings.service', () => ({
  getSettings: async () => ({ events: { captureEvidence: true, recordKnownEvents: false, knownCooldownSec: 300 }, notifications: { suspendedAlerts: h.alerts }, retention: { evidenceDays: 30 } }),
}));
vi.mock('./storageUsage.service', () => ({}));
vi.mock('./suspensionReason', () => ({ suspensionReason: async () => h.reason }));

import { recordEvents } from './detections.service';

const jpeg = Buffer.from([0xff, 0xd8, 0xff]).toString('base64');
const seen = () => recordEvents('org', { id: 'cam' } as any, [{
  trackId: 't', eventType: 'KNOWN', personId: 'p1', confidence: 0.6, quality: 0.7, framesObserved: 3,
  timestamp: new Date().toISOString(), modelVersion: 'm', evidenceJpegB64: jpeg, evidenceFaceJpegB64: jpeg,
}]);

describe('a suspended person on camera', () => {
  beforeEach(() => { h.rows = []; h.evidence = []; h.emit.mockClear(); h.status = 'SUSPENDED'; });

  it('is recorded with name, reason and photo even when known events are off', async () => {
    await seen();
    expect(h.rows[0]).toMatchObject({ eventType: 'KNOWN', registeredPersonId: 'p1', resolution: 'SUSPENDED_RENT_DUE' });
    expect(h.emit).toHaveBeenCalledWith('org', 'event:new', expect.objectContaining({ suspension: 'RENT_DUE', faceEvidenceId: 'FACE', sceneEvidenceId: 'SNAPSHOT' }));
  });

  it('tells open pages whether to alert, and is recorded either way', async () => {
    await seen();
    expect(h.emit.mock.calls[0][2].suspendedAlert).toBe(true);
    h.alerts = false;
    await seen();
    h.alerts = true;
    expect(h.emit.mock.calls[1][2].suspendedAlert).toBe(false);
    expect(h.rows).toHaveLength(2);
  });

  it('is no longer recorded or photographed once active again', async () => {
    h.status = 'ACTIVE';
    expect(await seen()).toEqual([]);
    expect(h.evidence).toEqual([]);
  });
});
