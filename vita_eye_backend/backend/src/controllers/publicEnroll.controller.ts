import type { Request, Response } from 'express';
import * as publicEnroll from '../services/publicEnroll.service';
import { AppError, parse } from '../utils/errors';
import { clientIp, ok } from '../utils/http';
import { poseTargetSchema } from '../validators/persons.validators';
import {
  confirmIdentitySchema,
  enrollCodeParam,
  lookupMobileSchema,
  selfConsentSchema,
  sessionTokenParam,
} from '../validators/publicEnroll.validators';

export async function hostel(req: Request, res: Response) {
  const { code } = parse(enrollCodeParam, req.params);
  ok(res, await publicEnroll.hostelForCode(code));
}

export async function lookup(req: Request, res: Response) {
  const { code } = parse(enrollCodeParam, req.params);
  const { mobile } = parse(lookupMobileSchema, req.body);
  ok(res, await publicEnroll.lookupByMobile(code, mobile, clientIp(req)));
}

export async function confirm(req: Request, res: Response) {
  const { token } = parse(sessionTokenParam, req.params);
  const { confirmedName } = parse(confirmIdentitySchema, req.body);
  ok(res, await publicEnroll.confirmIdentity(token, confirmedName, clientIp(req)));
}

export async function poseGuide(req: Request, res: Response) {
  const { token } = parse(sessionTokenParam, req.params);
  const file = req.file;
  if (!file) throw AppError.badRequest('Image is required');
  const { target } = parse(poseTargetSchema, req.body);
  ok(res, await publicEnroll.poseGuide(token, file.buffer, file.mimetype || 'image/jpeg', target));
}

export async function enroll(req: Request, res: Response) {
  const { token } = parse(sessionTokenParam, req.params);
  const consent = parse(selfConsentSchema, req.body);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  ok(
    res,
    await publicEnroll.enrollFaces(
      token,
      files.map((f) => ({ buffer: f.buffer, mimetype: f.mimetype, originalname: f.originalname })),
      consent,
      clientIp(req),
    ),
  );
}

export async function session(req: Request, res: Response) {
  const { token } = parse(sessionTokenParam, req.params);
  ok(res, await publicEnroll.sessionStatus(token));
}
