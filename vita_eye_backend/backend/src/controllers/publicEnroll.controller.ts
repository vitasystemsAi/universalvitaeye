import type { Request, Response } from 'express';
import { z } from 'zod';
import { guidePose } from '../services/ai.client';
import * as publicEnroll from '../services/publicEnroll.service';
import { AppError, parse } from '../utils/errors';
import { clientIp, ok } from '../utils/http';
import { POSE_ORDER, posesField } from '../utils/enrollPose';
import { poseTargetSchema } from '../validators/persons.validators';

const codeParam = z.object({ code: z.string().regex(/^\d{12}$/) });
const tokenField = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Scan your enrollment QR again');
const inviteSchema = z.object({ invite: z.string().regex(/^\d{10}\.\d{10}\.[A-Za-z0-9_-]{43}$/, 'This enrollment link is not valid') });
const deletionSchema = z.object({ token: tokenField });
const enrollBodySchema = z.object({
  token: tokenField,
  consentConfirmed: z.enum(['true']).transform(() => true as const),
  adultConfirmed: z.enum(['true']).transform(() => true as const),
  poses: posesField,
});

export async function hostel(req: Request, res: Response) {
  const { code } = parse(codeParam, req.params);
  ok(res, await publicEnroll.publicEnrollInfo(code));
}

export async function openInvite(req: Request, res: Response) {
  const { code } = parse(codeParam, req.params);
  const { invite } = parse(inviteSchema, req.body);
  ok(res, await publicEnroll.openPublicInvite(code, invite));
}

export async function requestDeletion(req: Request, res: Response) {
  const { code } = parse(codeParam, req.params);
  const { token } = parse(deletionSchema, req.body);
  ok(res, await publicEnroll.requestPublicDeletion(code, token, clientIp(req)));
}

export async function poseGuide(req: Request, res: Response) {
  const { code } = parse(codeParam, req.params);
  const file = req.file;
  if (!file) throw AppError.badRequest('Image is required');
  const { target, sourceWidth } = parse(poseTargetSchema, req.body);
  const policy = await publicEnroll.publicEnrollPolicy(code);
  ok(res, await guidePose(file.buffer, file.mimetype || 'image/jpeg', target, { policy, sourceWidth }));
}

export async function enroll(req: Request, res: Response) {
  const { code } = parse(codeParam, req.params);
  const { token, poses } = parse(enrollBodySchema, req.body);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  ok(
    res,
    await publicEnroll.submitPublicEnroll(
      code,
      token,
      // A page opened before this release sends no poses; it captured them in the guided order.
      files.map((f, i) => ({ buffer: f.buffer, mimetype: f.mimetype, originalname: f.originalname, pose: poses ? poses[i] : POSE_ORDER[i] })),
      clientIp(req),
    ),
  );
}
