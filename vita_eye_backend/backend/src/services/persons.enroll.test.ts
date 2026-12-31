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
  AuditLog: { findAll: vi.fn(async () => []), findOne: vi.fn(async () => null) },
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
const consent = { legalBasis: 'CONSENT', consentReference: 'test', replaceExisting: false, requireAngles: true };
const files = POSE_ORDER.map((pose) => ({ buffer: Buffer.from(pose), mimetype: 'image/jpeg', originalname: `${pose}.jpg`, pose }));
const quality = { score: 0.8, faceSize: 200, sharpness: 0.4, brightness: 1, poseYaw: 0, detectionScore: 0.9, issues: [] as string[] };
const unit = (deg: number) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
const face = (embedding: number[], score = 0.8) => ({ embedding, quality: { ...quality, score }, bbox: [0, 0, 1, 1], modelName: 'm', modelVersion: 'v' });
const submit = (sent = files) => enroll(ctx, 'p1', sent, consent, null).then(() => null, (e: AppError) => e);

const rejecting = (...poses: string[]) => async (buffer: Buffer) => {
  if (poses.includes(buffer.toString())) throw new AppError(400, 'FACE_QUALITY_REJECTED', 'Hold still', { reasons: ['BLURRY'], quality: { ...quality, sharpness: 0.01, issues: ['BLURRY'] } });
  return face(unit(0));
};

beforeEach(() => {
  vi.clearAllMocks();
  h.person.templates = [];
  h.loadGallery.mockResolvedValue({ templates: [] });
  h.embedFace.mockResolvedValue(face(unit(0)));
});

describe('five-angle enrollment', () => {
  it('stores all five and sends each pose to the quality check', async () => {
    expect(await submit()).toBeNull();
    expect(h.embedFace.mock.calls.map((c) => c[3])).toEqual([...POSE_ORDER]);
    expect(h.create).toHaveBeenCalledTimes(5);
  });

  it('saves straight, left and right when chin up and chin down fail', async () => {
    h.embedFace.mockImplementation(rejecting('up', 'down'));
    const { results } = await enroll(ctx, 'p1', files, consent, null);
    expect(results.map((r) => r.accepted)).toEqual([true, true, true, false, false]);
    expect(h.create).toHaveBeenCalledTimes(3);
  });

  it('accepts the three required angles sent on their own', async () => {
    expect(await submit(files.slice(0, 3))).toBeNull();
    expect(h.create).toHaveBeenCalledTimes(3);
  });

  it.each(['straight', 'left', 'right'])('refuses four good photos when %s is missing', async (pose) => {
    const err = await submit(files.filter((f) => f.pose !== pose));
    expect(err?.code).toBe('FACE_QUALITY_REJECTED');
    expect(h.create).not.toHaveBeenCalled();
  });

  it('lets one photo be added only to a person who already has a full set', async () => {
    h.person.templates = [{ id: 't1' }, { id: 't2' }];
    expect((await submit(files.slice(3, 4)))?.code).toBe('FACE_QUALITY_REJECTED');
    h.person.templates = [{ id: 't1' }, { id: 't2' }, { id: 't3' }];
    expect(await submit(files.slice(3, 4))).toBeNull();
    expect(h.create).toHaveBeenCalledTimes(1);
  });

  it('names a failed required angle, stores nothing, and logs the measurements', async () => {
    h.embedFace.mockImplementation(rejecting('left', 'up', 'down'));
    const err = await submit();
    expect(err?.code).toBe('FACE_QUALITY_REJECTED');
    expect(err?.message).toContain('Still needed: turn left.');
    const { results } = err?.details as { results: Array<Record<string, unknown>> };
    expect(results.map((r) => r.accepted)).toEqual([true, false, true, false, false]);
    expect(results[1]).toMatchObject({ index: 1, pose: 'left', reasons: ['BLURRY'], message: 'Hold still', quality: { sharpness: 0.01 } });
    expect(h.create).not.toHaveBeenCalled();
    expect(h.warn).toHaveBeenCalledTimes(3);
    expect(h.warn.mock.calls[0][0]).toMatchObject({ pose: 'left', issues: ['BLURRY'], sharpness: 0.01, faceSize: 200 });
  });

  it('still refuses photos of two different people', async () => {
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(buffer.toString() === 'right' ? unit(90) : unit(0)));
    const err = await submit();
    expect(err?.code).toBe('INCONSISTENT_IDENTITY');
    expect(err?.message).toContain('turn right');
    const { results } = err?.details as { results: Array<Record<string, unknown>> };
    expect(results[2]).toMatchObject({ accepted: false, reasons: ['IDENTITY_MISMATCH'] });
    expect(h.create).not.toHaveBeenCalled();
  });

  it('accepts opposite angles that match the straight photo but not each other', async () => {
    const at: Record<string, number> = { left: -65, right: 65, up: -60, down: 60 };
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(unit(at[buffer.toString()] ?? 0)));
    expect(await submit()).toBeNull();
    expect(h.create).toHaveBeenCalledTimes(5);
  });

  it('leaves out an optional angle that does not match, and never stores it', async () => {
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(buffer.toString() === 'down' ? unit(90) : unit(0)));
    const { results } = await enroll(ctx, 'p1', files, consent, null);
    expect(results.map((r) => r.accepted)).toEqual([true, true, true, true, false]);
    expect(h.create).toHaveBeenCalledTimes(4);
  });

  it('still refuses an unguided photo of someone else', async () => {
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(buffer.toString() === 'other' ? unit(90) : unit(0)));
    const other = { ...files[0], buffer: Buffer.from('other'), pose: undefined } as unknown as (typeof files)[number];
    expect((await submit([...files.slice(0, 3), other]))?.code).toBe('INCONSISTENT_IDENTITY');
    expect(h.create).not.toHaveBeenCalled();
  });

  it('compares against the straight photo even when a side photo scores higher', async () => {
    // Left and right are each 33 degrees from straight and 66 apart: 0.41 clears the pair floor, not the anchor limit.
    const at: Record<string, number> = { left: -33, right: 33 };
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(unit(at[buffer.toString()] ?? 0), buffer.toString() === 'left' ? 0.99 : 0.8));
    expect(await submit()).toBeNull();
  });

  it('adding side photos to a full set compares against the photo between the others', async () => {
    h.person.templates = [{ id: 't1' }, { id: 't2' }, { id: 't3' }];
    // Left is clearest, but 66 degrees from right. Chin up sits between them.
    const at: Record<string, number> = { left: -33, right: 33, up: 0 };
    h.embedFace.mockImplementation(async (buffer: Buffer) => face(unit(at[buffer.toString()]), buffer.toString() === 'left' ? 0.99 : 0.8));
    expect(await submit(files.slice(1, 4))).toBeNull();
  });

  it('still refuses a face registered to someone else', async () => {
    h.loadGallery.mockResolvedValue({ templates: [{ templateId: 't2', personId: 'p2', embedding: unit(5), qualityScore: 0.9 }] });
    expect((await submit())?.code).toBe('DUPLICATE_IDENTITY');
    expect(h.create).not.toHaveBeenCalled();
  });
});
