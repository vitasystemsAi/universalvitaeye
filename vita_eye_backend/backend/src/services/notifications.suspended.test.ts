import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  n: {} as any,
  created: [] as any[],
  cooldowns: new Set<string>(),
  queued: vi.fn(async () => undefined),
  emit: vi.fn(),
}));
vi.mock('../config/env', () => ({ env: { PUBLIC_APP_URL: 'http://eye.test' } }));
vi.mock('../config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../config/redis', () => ({ redis: { set: async (k: string) => (h.cooldowns.has(k) ? null : (h.cooldowns.add(k), 'OK')) } }));
vi.mock('../models', () => ({
  Camera: {}, Role: {}, DetectionEvent: { count: async () => 1 },
  Notification: { create: async (row: any) => { const saved = { id: `n${h.created.length}`, ...row }; h.created.push(saved); return saved; } },
  RegisteredPerson: { findByPk: async (id: string) => ({ id, personName: `Person ${id}`, department: 'Room 12' }) },
  User: { findAll: async () => [{ id: 'all' }, { id: 'here', siteScope: ['PG'] }, { id: 'elsewhere', siteScope: ['Other'] }] },
  UserDevice: { findAll: async () => [{ userId: 'all' }] },
}));
vi.mock('./tenancy.service', () => ({ resolveTenant: async () => null }));
vi.mock('../jobs/queues', () => ({ enqueueNotification: h.queued }));
vi.mock('../sockets/emitter', () => ({ emitToUser: h.emit }));
vi.mock('./audit.service', () => ({ audit: vi.fn() }));
vi.mock('./email.service', () => ({ emailConfigured: () => true }));
vi.mock('./push.service', () => ({ pushUnavailableReason: () => null }));
vi.mock('./settings.service', () => ({ getSettings: async () => ({ notifications: h.n }), updateSettings: vi.fn() }));

import { notifyForEvent } from './notifications.service';

const camera = { id: 'cam', cameraName: 'Gate', location: 'Entrance', site: 'PG' } as any;
const seen = (registeredPersonId = '1', over = {}) => notifyForEvent({
  id: `e${registeredPersonId}`, organizationId: 'org', eventType: 'KNOWN', resolution: 'SUSPENDED_RENT_DUE', registeredPersonId, eventTimestamp: new Date(), ...over,
} as any, camera);

beforeEach(() => {
  vi.clearAllMocks();
  h.created = [];
  h.cooldowns.clear();
  h.n = { unknownAlerts: true, uncertainAlerts: false, suspendedAlerts: true, channels: { inApp: true, email: true, push: true }, recipientRoles: ['SUPER_ADMIN'], alertCooldownSec: 60 };
});

describe('suspended person alert', () => {
  it('goes to the web and the app, never email, for people of that site', async () => {
    await seen();
    expect(h.created.map((r) => `${r.userId}:${r.channel}`)).toEqual(['all:IN_APP', 'all:PUSH', 'here:IN_APP', 'here:PUSH']);
    expect(h.created[0]).toMatchObject({ eventId: 'e1', title: 'Suspended person seen — Gate' });
    expect(h.created[0].message).toMatch(/^Person 1 \(Room 12\) is suspended for unpaid rent and was seen at Entrance \(PG\)/);
    expect(h.emit).toHaveBeenCalledTimes(2);
    expect(h.queued).toHaveBeenCalledTimes(1);
  });

  it('does not repeat for the same person, but still alerts for another', async () => {
    await seen('1');
    await seen('1');
    await seen('2');
    expect(h.created.filter((r) => r.userId === 'all' && r.channel === 'IN_APP').map((r) => r.eventId)).toEqual(['e1', 'e2']);
  });

  it('stays quiet when switched off, and for people who are not suspended', async () => {
    await seen('1', { resolution: 'AUTO_KNOWN' });
    h.n.suspendedAlerts = false;
    await seen('2');
    expect(h.created).toEqual([]);
  });

  it('is marked as suspended and sent ahead of unrecognized people', async () => {
    await seen('', { id: 'u', eventType: 'UNKNOWN', resolution: null, registeredPersonId: null });
    await seen('1');
    expect(h.emit.mock.calls.filter((c) => c[0] === 'all').map((c) => c[2].kind)).toEqual(['UNRECOGNIZED', 'SUSPENDED']);
    const urgent = Object.fromEntries((h.queued.mock.calls as any[]).map(([id, flag]) => [h.created.find((r) => r.id === id).eventId, flag]));
    expect(urgent).toEqual({ u: false, e1: true });
  });

  it('leaves unrecognized alerts as they were', async () => {
    await seen('', { id: 'u', eventType: 'UNKNOWN', resolution: null, registeredPersonId: null });
    expect(h.created.filter((r) => r.userId === 'all').map((r) => r.channel)).toEqual(['IN_APP', 'EMAIL', 'PUSH']);
    expect(h.created[0].title).toBe('Unrecognized person confirmed — Gate');
  });
});
