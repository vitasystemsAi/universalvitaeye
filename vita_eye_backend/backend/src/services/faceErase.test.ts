import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ templates: [] as Array<{ previewReference: string | null }>, stuck: false, standings: vi.fn(), audit: vi.fn(), files: vi.fn() }));
vi.mock('../config/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('../models', () => ({
  FaceTemplate: {
    findAll: async () => [...h.templates],
    destroy: async () => { if (!h.stuck) h.templates = []; },
    count: async () => h.templates.length,
  },
  sequelize: { transaction: async (fn: (t: unknown) => unknown) => fn({}) },
}));
vi.mock('./audit.service', () => ({ audit: h.audit }));
vi.mock('./portrait', () => ({ removePortraitFiles: h.files }));
vi.mock('./vitaStayLink', () => ({ fetchStayStandings: h.standings }));

import { eraseFace, eraseFaceIfLeft } from './faceErase.service';

const CODE = '123456789012';
const make = () => ({
  id: 'p1', organizationId: 'org', referenceId: '9000000001', status: 'ACTIVE', enrollmentStatus: 'ENROLLED', consentReference: 'ref', consentRecordedAt: new Date(),
  async update(patch: object) { Object.assign(this, patch); },
}) as never;

beforeEach(() => {
  vi.clearAllMocks();
  h.stuck = false;
  h.templates = [{ previewReference: 'a.bin' }, { previewReference: 'b.bin' }];
  h.standings.mockResolvedValue([{ mobile: '9000000001', status: 'INACTIVE' }]);
});

describe('erasing a face', () => {
  it('removes templates, photo files and consent, and records it', async () => {
    const person = make();
    await eraseFace(person, 'HOSTEL_ERASED');
    expect(h.templates).toEqual([]);
    expect(h.files).toHaveBeenCalledWith(['a.bin', 'b.bin']);
    expect(person).toMatchObject({ status: 'INACTIVE', enrollmentStatus: 'REVOKED', consentReference: null, consentRecordedAt: null });
    expect(h.audit.mock.calls[0][0]).toMatchObject({ metadata: { reason: 'HOSTEL_ERASED', templates: 2 } });
  });

  it('leaves the photo files alone when the templates could not be removed', async () => {
    h.stuck = true;
    await expect(eraseFace(make(), 'LEFT_HOSTEL')).rejects.toThrow(/could not be verified/);
    expect(h.files).not.toHaveBeenCalled();
  });

  it('runs for someone who left', async () => {
    expect(await eraseFaceIfLeft(CODE, make())).toBe(true);
    expect(h.templates).toEqual([]);
  });

  it.each([
    ['still has a current stay or job', [{ mobile: '9000000001', status: 'ACTIVE' }]],
    ['is only suspended', [{ mobile: '9000000001', status: 'SUSPENDED' }]],
    ['is not in the list', []],
  ])('keeps the face when the person %s', async (_case, rows) => {
    h.standings.mockResolvedValue(rows);
    expect(await eraseFaceIfLeft(CODE, make())).toBe(false);
    expect(h.templates).toHaveLength(2);
  });

  it('erases staff who moved to another PG and are no longer listed here', async () => {
    h.standings.mockResolvedValue([]);
    expect(await eraseFaceIfLeft(CODE, make(), { goneIfMissing: true })).toBe(true);
    expect(h.templates).toEqual([]);
  });

  it('keeps the face of staff who left but still live here', async () => {
    h.standings.mockResolvedValue([{ mobile: '9000000001', status: 'ACTIVE' }]);
    expect(await eraseFaceIfLeft(CODE, make(), { goneIfMissing: true })).toBe(false);
    expect(h.templates).toHaveLength(2);
  });

  it('keeps the face when Vita Stay does not answer', async () => {
    h.standings.mockRejectedValue(new Error('timeout'));
    expect(await eraseFaceIfLeft(CODE, make())).toBe(false);
    expect(h.templates).toHaveLength(2);
  });
});
