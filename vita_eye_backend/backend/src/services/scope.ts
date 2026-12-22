import { Op, type WhereOptions } from 'sequelize';
import type { Camera } from '../models';
import { AppError } from '../utils/errors';
import type { AuthContext } from '../types/auth';

/**
 * Site-scoped users may only see cameras in their sites.
 * Cameras with no site are treated as organization-wide and stay visible.
 * PREVIEW kiosks always see every camera in the organization (they cannot open
 * Camera Management to fix mismatched site tags).
 */
export function cameraScopeWhere(ctx: AuthContext): WhereOptions<Camera> {
  const where: Record<string | symbol, unknown> = { organizationId: ctx.organizationId };
  if (ctx.role !== 'PREVIEW' && ctx.siteScope) {
    where.site = { [Op.or]: [{ [Op.in]: ctx.siteScope }, { [Op.is]: null }] };
  }
  return where as WhereOptions<Camera>;
}

export function cameraInScope(ctx: AuthContext, camera: Pick<Camera, 'organizationId' | 'site'> | null): boolean {
  if (!camera || camera.organizationId !== ctx.organizationId) return false;
  if (ctx.role === 'PREVIEW' || !ctx.siteScope) return true;
  return camera.site === null || ctx.siteScope.includes(camera.site);
}

export function assertCameraInScope(ctx: AuthContext, camera: Pick<Camera, 'organizationId' | 'site'> | null) {
  if (!cameraInScope(ctx, camera)) throw AppError.notFound('Camera');
}
