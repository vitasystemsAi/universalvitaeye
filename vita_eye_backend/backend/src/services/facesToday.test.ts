import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ events: [] as any[], store: new Map<string, string>(), mget: null as null | (() => Promise<any>), queries: [] as any[] }));

vi.mock('../config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../config/redis', () => ({
  redis: {
    set: async (k: string, v: string) => { h.store.set(k, v); return 'OK'; },
    mget: (keys: string[]) => (h.mget ? h.mget() : Promise.resolve(keys.map((k) => h.store.get(k) ?? null))),
  },
}));
vi.mock('../models', () => ({
  Camera: { findAll: async (q: any) => { h.queries.push(q); return [{ id: 'gate', cameraName: 'Gate' }, { id: 'lift', cameraName: 'Lift' }].filter((c) => !q.where.id || q.where.id === c.id); } },
  RegisteredPerson: {}, EventEvidence: {},
  DetectionEvent: {
    findAll: async (q: any) => {
      const ids = q.where.id ? q.where.id[Object.getOwnPropertySymbols(q.where.id)[0]] : null;
      const cams = q.where.cameraId ? q.where.cameraId[Object.getOwnPropertySymbols(q.where.cameraId)[0]] : null;
      return h.events.filter((e) => (ids ? ids.includes(e.id) : cams.includes(e.cameraId)));
    },
  },
}));
vi.mock('./detections.service', () => ({ presentEventSummary: (e: any) => ({ id: e.id }), redactPerson: (_: any, e: any) => e }));

import { rememberFaceKey } from './faceKeys';
import { facesToday } from './facesToday.service';

const ctx = { organizationId: 'o', siteScope: ['HQ'], permissions: new Set() } as any;
const event = (id: string, minute: number, cameraId = 'gate', reviewStatus = 'NEW') => ({ id, cameraId, reviewStatus, eventTimestamp: new Date(minute * 60_000) });
const ask = (more = {}) => facesToday(ctx, { from: new Date(0), type: ['UNKNOWN'], limit: 24, ...more });

describe('facesToday', () => {
  beforeEach(() => {
    h.store.clear();
    h.mget = null;
    h.queries = [];
    h.events = [event('a', 1), event('b', 5, 'lift'), event('c', 3), event('d', 2, 'gate', 'RESOLVED')];
    rememberFaceKey('a', 'person-1');
    rememberFaceKey('b', 'person-1');
  });

  it('shows one person once, with every sighting across cameras', async () => {
    const out = await ask();
    expect(out.items.map((i) => [i.id, i.sightings])).toEqual([['b', 2], ['c', 1]]);
    expect(out.items[0].recentSightings.map((s) => s.cameraName)).toEqual(['Lift', 'Gate']);
    expect(out.items[0].firstSeenAt).toEqual(new Date(60_000));
    expect(out.totals).toEqual({ people: 3, sightings: 4, waiting: 2, checking: 0, resolved: 1 });
  });

  it('totals cover everybody even when the list is cut short', async () => {
    const out = await ask({ limit: 1 });
    expect(out.items).toHaveLength(1);
    expect(out.totals.waiting).toBe(2);
  });

  it('keeps to the cameras the account may see and the one chosen', async () => {
    const out = await ask({ cameraId: 'lift' });
    expect(h.queries[0].where.site).toBeDefined();
    expect(out.items.map((i) => i.id)).toEqual(['b']);
  });

  it('still shows every sighting when Redis does not answer', async () => {
    h.mget = () => new Promise(() => undefined);
    const out = await ask();
    expect(out.items.map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });
});
