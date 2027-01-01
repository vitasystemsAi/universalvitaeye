import type { Request, Response } from 'express';
import { z } from 'zod';
import { authOf } from '../middleware/auth';
import { platformAdminOf } from '../middleware/platformAuth';
import * as popups from '../services/loginPopups.service';
import { parse } from '../utils/errors';
import { clientIp, created, ok } from '../utils/http';
import { loginPopupSchema, popupIdParam } from '../validators/loginPopup.validators';

const actor = (req: Request) => ({ admin: platformAdminOf(req), ip: clientIp(req) });
const idOf = (req: Request) => parse(popupIdParam, req.params).id;

export async function active(req: Request, res: Response) {
  ok(res, await popups.activePopups(authOf(req).organizationId));
}

export async function activeImage(req: Request, res: Response) {
  ok(res, await popups.activePopupImage(idOf(req), authOf(req).organizationId));
}

export async function list(_req: Request, res: Response) {
  ok(res, await popups.listPopups());
}

export async function get(req: Request, res: Response) {
  ok(res, await popups.getPopup(idOf(req)));
}

export async function create(req: Request, res: Response) {
  created(res, await popups.createPopup(parse(loginPopupSchema, req.body), actor(req)));
}

export async function update(req: Request, res: Response) {
  ok(res, await popups.updatePopup(idOf(req), parse(loginPopupSchema, req.body), actor(req)));
}

export async function setActive(req: Request, res: Response) {
  const { isActive } = parse(z.object({ isActive: z.boolean() }), req.body);
  ok(res, await popups.setPopupActive(idOf(req), isActive, actor(req)));
}

export async function remove(req: Request, res: Response) {
  ok(res, await popups.deletePopup(idOf(req), actor(req)));
}
