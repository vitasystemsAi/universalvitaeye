import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string; userId: string; tokenHash: string; userAgent: string | null; expiresAt: Date;
  revokedAt: Date | null; impersonatedBy: string | null; createdAt: Date;
}
const h = vi.hoisted(() => ({ rows: [] as Row[], audit: vi.fn() }));

vi.mock('../config/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock('./audit.service', () => ({ audit: h.audit }));
vi.mock('./rbac.service', () => ({ roleById: vi.fn() }));
vi.mock('./email.service', () => ({ emailConfigured: () => false, escapeHtml: String, sendEmail: vi.fn() }));
vi.mock('./clientCredentials.service', () => ({ forgetClientPassword: vi.fn() }));
vi.mock('./tenancy.service', () => ({ organizationForEmail: vi.fn(), runInTenant: (_o: unknown, fn: () => unknown) => fn() }));
vi.mock('../models', () => {
  const same = (a: unknown, b: unknown) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);
  const find = (where: Record<string, unknown>) =>
    h.rows.filter((r) => Object.entries(where).every(([k, v]) => same((r as unknown as Record<string, unknown>)[k], v)));
  const user = { id: 'u1', organizationId: 'org', status: 'ACTIVE', organization: { status: 'ACTIVE' } };
  return {
    Organization: {}, PasswordResetRequest: {}, PasswordResetToken: {},
    User: { findByPk: vi.fn(async () => user) },
    RefreshToken: {
      findOne: async ({ where }: { where: Record<string, unknown> }) => find(where)[0] ?? null,
      count: async ({ where }: { where: Record<string, unknown> }) => find(where).length,
      update: async (patch: Partial<Row>, { where }: { where: Record<string, unknown> }) => {
        const hit = find(where);
        hit.forEach((r) => Object.assign(r, patch));
        return [hit.length];
      },
      create: async (v: Partial<Row>) => {
        const row = { id: `s${h.rows.length + 1}`, revokedAt: null, createdAt: new Date(), ...v } as Row;
        h.rows.push(row);
        return row;
      },
    },
    sequelize: { transaction: async (fn: (t: unknown) => unknown) => fn({}) },
  };
});

import { issueSession, refresh } from './auth.service';

const BROWSER = { ip: null, userAgent: 'Mozilla/5.0 Chrome/143.0 Safari/537.36' };
const APP = { ip: null, userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) Chrome/143.0 Mobile Safari/537.36 VitaEyeApp' };
const user = { id: 'u1', organizationId: 'org' } as never;
const DAY = 86400_000;
const reuseCount = () => h.audit.mock.calls.filter(([a]) => a.action === 'REFRESH_TOKEN_REUSE').length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
  h.rows.length = 0;
  h.audit.mockClear();
});

describe('refresh', () => {
  it('still revokes every session when a rotated token is replayed', async () => {
    const a = await issueSession(user, BROWSER);
    const b = await issueSession(user, BROWSER);
    vi.advanceTimersByTime(1000);
    await refresh(a.refreshToken, BROWSER);
    vi.advanceTimersByTime(1000);
    await expect(refresh(a.refreshToken, BROWSER)).rejects.toThrow('Session revoked');
    expect(reuseCount()).toBe(1);
    await expect(refresh(b.refreshToken, BROWSER)).rejects.toThrow();
  });

  it('does not sign out a new login when another device returns with an already revoked token', async () => {
    const a = await issueSession(user, BROWSER);
    const other = await issueSession(user, BROWSER);
    vi.advanceTimersByTime(1000);
    await refresh(a.refreshToken, BROWSER);
    vi.advanceTimersByTime(1000);
    await expect(refresh(a.refreshToken, BROWSER)).rejects.toThrow();
    vi.advanceTimersByTime(1000);
    const fresh = await issueSession(user, BROWSER);
    vi.advanceTimersByTime(1000);
    await expect(refresh(other.refreshToken, BROWSER)).rejects.toThrow('Session revoked');
    expect(reuseCount()).toBe(1);
    await expect(refresh(fresh.refreshToken, BROWSER)).resolves.toHaveProperty('refreshToken');
  });

  it('slides the app session but keeps the original end date for browsers', async () => {
    const app = await issueSession(user, APP);
    const web = await issueSession(user, BROWSER);
    vi.advanceTimersByTime(5 * DAY);
    const app2 = await refresh(app.refreshToken, APP);
    const web2 = await refresh(web.refreshToken, BROWSER);
    expect(app2.refreshExpiresAt.getTime()).toBe(Date.now() + 30 * DAY);
    expect(web2.refreshExpiresAt).toEqual(web.refreshExpiresAt);
  });

  it('does not extend a browser session that claims to be the app, or a "view as" session', async () => {
    const web = await issueSession(user, BROWSER);
    const viewAs = await issueSession(user, APP, 'admin@example.com');
    vi.advanceTimersByTime(DAY);
    expect((await refresh(web.refreshToken, APP)).refreshExpiresAt).toEqual(web.refreshExpiresAt);
    expect((await refresh(viewAs.refreshToken, APP)).refreshExpiresAt).toEqual(viewAs.refreshExpiresAt);
  });
});
