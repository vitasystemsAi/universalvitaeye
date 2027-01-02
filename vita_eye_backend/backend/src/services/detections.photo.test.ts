import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ event: null as any, rows: [] as any[], removed: [] as string[], emit: vi.fn(), where: null as any }));

vi.mock('../config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../config/redis', () => ({ redis: {} }));
vi.mock('../models', () => ({
  Camera: {}, EventNote: {}, User: {}, RegisteredPerson: {},
  EventEvidence: {
    scope: () => ({ findAll: async () => [...h.rows] }),
    destroy: async ({ where }: any) => {
      const ids = Object.getOwnPropertySymbols(where.id).flatMap((s) => where.id[s]);
      h.rows = h.rows.filter((r) => !ids.includes(r.id));
    },
  },
  DetectionEvent: {
    findOne: async ({ where }: any) => { h.where = where; return h.event; },
    findByPk: async () => ({ ...h.event, evidence: h.rows }),
  },
  sequelize: { transaction: async (fn: any) => fn({}) },
}));
vi.mock('../sockets/emitter', () => ({ emitToOrg: h.emit }));
vi.mock('./tenancy.service', () => ({ resolveTenant: vi.fn() }));
vi.mock('./audit.service', () => ({ audit: vi.fn() }));
vi.mock('./evidence.service', () => ({
  writeEvidenceFile: async () => ({ cleanup: async () => undefined }),
  createEvidenceRow: async (_f: any, _id: any, _d: any, _t: any, type: string) => { h.rows.push({ id: `new-${type}`, evidenceType: type, expiresAt: null }); },
  deleteEvidenceFile: async (ref: string) => { h.removed.push(ref); },
}));
vi.mock('./notifications.service', () => ({ notifyForEvent: vi.fn(), countUnrecognizedToday: vi.fn() }));
vi.mock('./scope', () => ({}));
vi.mock('./settings.service', () => ({ getSettings: async () => ({ events: { captureEvidence: true }, retention: { evidenceDays: 30 } }) }));
vi.mock('./storageUsage.service', () => ({}));
vi.mock('./suspensionReason', () => ({}));

import { improveEventPhotos } from './detections.service';

const jpeg = Buffer.from([0xff, 0xd8, 0xff]).toString('base64');
const improve = (face = jpeg) => improveEventPhotos('org', { id: 'cam' } as any, [{ trackId: 't', evidenceJpegB64: jpeg, evidenceFaceJpegB64: face }]);

describe('a clearer photo for an event already sent', () => {
  beforeEach(() => {
    h.event = { id: 'e1', eventType: 'UNKNOWN', resolution: null, legalHold: false, acknowledgedBy: null, resolvedBy: null };
    h.rows = [{ id: 'old-face', evidenceType: 'FACE', storageReference: 'a' }, { id: 'old-scene', evidenceType: 'SNAPSHOT', storageReference: 'b' }];
    h.removed = [];
    h.emit.mockClear();
  });

  it('replaces both photos, removes the old files and tells open pages', async () => {
    expect(await improve()).toBe(1);
    expect(h.where).toMatchObject({ organizationId: 'org', cameraId: 'cam', trackId: 't' });
    expect(h.rows.map((r) => r.id)).toEqual(['new-FACE', 'new-SNAPSHOT']);
    expect(h.removed).toEqual(['a', 'b']);
    expect(h.emit).toHaveBeenCalledWith('org', 'event:photo', expect.objectContaining({ id: 'e1', faceEvidenceId: 'new-FACE' }));
  });

  it.each([
    ['reviewed', { acknowledgedBy: 'u' }],
    ['on legal hold', { legalHold: true }],
    ['of a registered person', { eventType: 'KNOWN' }],
  ])('leaves an event that is %s alone', async (_name, change) => {
    Object.assign(h.event, change);
    expect(await improve()).toBe(0);
    expect(h.rows[0].id).toBe('old-face');
  });

  it('keeps the first photos when the new one is damaged or none was stored', async () => {
    expect(await improve('bm90')).toBe(0);
    h.rows = [];
    expect(await improve()).toBe(0);
    expect(h.emit).not.toHaveBeenCalled();
  });
});
