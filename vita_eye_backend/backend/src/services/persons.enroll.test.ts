import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../types/auth';
import { AppError } from '../utils/errors';

const h = vi.hoisted(() => ({
  embedFace: vi.fn(),
  loadGallery: vi.fn(),
  create: vi.fn(),
  warn: vi.fn(),
  person: { id: 'p1', status: 'ACTIVE', enrollmentStatus: 'PENDING', templates: [], update: vi.fn() } as Record<string, unknown>,
}));

vi.mock('../config/logger', () => ({ logger: { warn: h.warn, info: vi.fn(), error: vi.fn() } }));
vi.mock('../models', () => ({
  AuditLog: { findAll: vi.fn(async () => []) },
  Organization: { findByPk: vi.fn(async () => null) },
  User: {},
  FaceTemplate: { create: h.create, destroy: vi.fn(), count: vi.fn(async () => 0) },
  RegisteredPerson: { findOne: vi.fn(async () => h.person), findByPk: vi.fn(async () => ({ personName: 'Other', referenceId: 'R2', templates: [] })) },
  sequelize: { transaction: async (fn: (t: unknown) => unknown) => fn({}) },
}));
vi.mock('../utils/cipher', () => ({ cipher: { encryptEmbedding: () => Buffer.from('x') } }));
vi.mock('./ai.client', () => ({ embedFace: h.embedFace, policyFrom: () => ({}) }));
vi.mock('./audit.service', () => ({ audit: vi.fn() }));
vi.mock('./gallery.service', () => ({ bumpGalleryVersion: vi.fn(), loadGallery: h.loadGallery, templateAad: () => 'aad' }));
vi.mock('./portrait', () => ({ readPortrait: vi.fn(), removePortraitFiles: vi.fn(), writePortrait: vi.fn(async () => 'ref') }));
vi.mock('./settings.service', () => ({ getSettings: async () => ({ recognition: { knownThreshold: 0.42 } }) }));
vi.mock('./ingestion.service', () => ({ syncPolicyToStreams: vi.fn(async () => undefined) }));
vi.mock('./vitaStayLink', () => ({ fetchStayTenant: vi.fn(), fetchStayTenants: vi.fn() }));
vi.mock('./vitaStaySync.service', () => ({ notifyStayOfEnrollment: vi.fn() }));

import { enroll } from './persons.service';
import { POSE_ORDER } from '../utils/enrollPose';

const ctx = { userId: null, organizationId: 'org', permissions: new Set(), features: new Set(), siteScope: null } as unknown as AuthContext;
const consent = { legalBasis: 'CONSENT', consentReference: 'test', replaceExisting: false, minAccepted: 5 };
const files = POSE_ORDER.map((pose) => ({ buffer: Buffer.from(pose), mimetype: 'image/jpeg', originalname: `${pose}.jpg`, pose }));
const quality = { score: 0.8, faceSize: 200, sharpness: 0.4, brightness: 1, poseYaw: 0, detectionScore: 0.9, issues: [] as string[] };
const unit = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
const face = (embedding: number[], score = 0.8) => ({ embedding, quality: { ...quality, score }, bbox: [0, 0, 1, 1], modelName: 'm', modelVersion: 'v' });
const submit = () => enroll(ctx, 'p1', files, consent, null).then(() => null, (e: AppError) => e);

beforeEach(() => {
  vi.clearAllMocks();
  h.loadGallery.mockResolvedValue({ templates: [] });
  h.embedFace.mockResolvedValue(face(unit(0)));
});

describe('five-angle enrollment', () => {
  it('stores all five and sends each pose to the quality check', async () => {
    expect(await submit()).toBeNull();
    expect(h.embedFace.mock.calls.map((c) => c[3])).toEqual([...POSE_ORDER]);
    expect(h.create).toHaveBeenCalledTimes(5);
  });

  it('reports only the failed angle, stores nothing, and logs its measurements', async () => {
    h.embedFace.mockImplementation(async (buffer: Buffer) => {
      if (buffer.toString() === 'left') throw new AppError(400, 'FACE_QUALITY_REJECTED', 'Hold still', { reasons: ['BLURRY'], quality: { ...quality, sharpness: 0.01, issues: ['BLURRY'] } });
      return face(unit(0));
    });
    const err = await submit();
    expect(err?.code).toBe('FACE_QUALITY_REJECTED');
    expect(err?.message).toContain('turn left');
    const { results } = err?.details as { results: Array<Record<string, unknown>> };
    expect(results.map((r) => r.accepted)).toEqual([true, false, true, true, true]);
    expect(results[1]).toMatchObject({ index: 1, pose: 'left', reasons: ['BLURRY'], message: 'Hold still', quality: { sharpness: 0.01 } });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.warn).toHaveBeenCalledTimes(1);
    expect(h.warn.mock.calls[0][0]).toMatchObject({ pose: 'left', issues: ['BLURRY'], sharpness: 0.01, faceSize: 200 });
  });

  it('still refuses photos of two different people', async () => {
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(buffer.toString() === 'down' ? unit(90) : unit(0)));
    expect((await submit())?.code).toBe('INCONSISTENT_IDENTITY');
    expect(h.create).not.toHaveBeenCalled();
  });

  it('compares against the straight photo even when a side photo scores higher', async () => {
    // Left and right are each 33 degrees from straight and 66 apart: 0.41 clears the pair floor, not the anchor limit.
    const at: Record<string, number> = { left: -33, right: 33 };
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(unit(at[buffer.toString()] ?? 0), buffer.toString() === 'left' ? 0.99 : 0.8));
    expect(await submit()).toBeNull();
  });

  it('still refuses a face registered to someone else', async () => {
    h.loadGallery.mockResolvedValue({ templates: [{ templateId: 't2', personId: 'p2', embedding: unit(5), qualityScore: 0.9 }] });
    expect((await submit())?.code).toBe('DUPLICATE_IDENTITY');
    expect(h.create).not.toHaveBeenCalled();
  });
});
