import { Op } from 'sequelize';
import { describe, expect, it } from 'vitest';
import type { AuthContext } from '../types/auth';
import { cameraInScope, cameraScopeWhere } from './scope';

const org = '11111111-1111-1111-1111-111111111111';

function ctx(partial: Partial<AuthContext>): AuthContext {
  return {
    userId: 'u1',
    organizationId: org,
    name: 'Tester',
    email: 't@example.com',
    role: 'SECURITY_OPERATOR',
    permissions: new Set(),
    features: new Set(),
    siteScope: null,
    sessionId: null,
    impersonatedBy: null,
    ...partial,
  };
}

describe('cameraScopeWhere', () => {
  it('does not filter by site for PREVIEW even when siteScope is set', () => {
    const where = cameraScopeWhere(ctx({ role: 'PREVIEW', siteScope: ['gate'] })) as Record<string, unknown>;
    expect(where.organizationId).toBe(org);
    expect(where.site).toBeUndefined();
  });

  it('includes unassigned cameras for site-scoped operators', () => {
    const where = cameraScopeWhere(ctx({ siteScope: ['HQ'] })) as Record<string | symbol, unknown>;
    expect(where.site).toEqual({ [Op.or]: [{ [Op.in]: ['HQ'] }, { [Op.is]: null }] });
  });
});

describe('cameraInScope', () => {
  it('lets PREVIEW see every camera in the organization', () => {
    const preview = ctx({ role: 'PREVIEW', siteScope: ['gate'] });
    expect(cameraInScope(preview, { organizationId: org, site: 'HQ' })).toBe(true);
    expect(cameraInScope(preview, { organizationId: org, site: null })).toBe(true);
  });

  it('lets site-scoped operators see unassigned cameras', () => {
    const operator = ctx({ siteScope: ['HQ'] });
    expect(cameraInScope(operator, { organizationId: org, site: null })).toBe(true);
    expect(cameraInScope(operator, { organizationId: org, site: 'HQ' })).toBe(true);
    expect(cameraInScope(operator, { organizationId: org, site: 'gate' })).toBe(false);
  });
});
