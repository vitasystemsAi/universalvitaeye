import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { env } from '../config/env';
import { DEFAULT_SETTINGS } from '../config/defaultSettings';
import { timingSafeEqualStr } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { applyStayEvent, verifyStaySignature } from '../services/vitaStayEvents';
import { embedFace, policyFrom } from '../services/ai.client';
import { applyStayStandings, eraseLinkedHostel, listStayEnrollments, pullAndApplyStandings, rotateLinkedCode } from '../services/vitaStaySync.service';
import { LINK_CODE } from '../services/vitaStayLinkCode';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

const requireLinkKey = (req: Request, _res: Response, next: NextFunction) => {
  if (!env.VITA_LINK_SECRET) {
    return next(new AppError(503, 'LINK_NOT_CONFIGURED', 'Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.'));
  }
  const got = String(req.get('x-vita-link-key') || req.get('authorization')?.replace(/^Bearer\s+/i, '') || '').trim();
  if (!got || !timingSafeEqualStr(got, env.VITA_LINK_SECRET)) {
    return next(new AppError(401, 'UNAUTHENTICATED', 'Vita Stay link key rejected'));
  }
  return next();
};

r.get('/health', requireLinkKey, (_req, res) => {
  return res.json({
    success: true,
    data: { status: 'ok', service: 'vita-eye-link' },
  });
});

r.post('/embed', requireLinkKey, upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file?.buffer) {
      return next(new AppError(422, 'FACE_QUALITY_REJECTED', 'Upload a still (JPEG, PNG, or WebP)', { reasons: ['BAD_STILL'] }));
    }
    const result = await embedFace(req.file.buffer, req.file.mimetype || 'image/jpeg', policyFrom(DEFAULT_SETTINGS));
    return res.json({
      success: true,
      data: {
        embedding: result.embedding,
        quality: result.quality,
        modelName: result.modelName,
        modelVersion: result.modelVersion,
        provider: 'vita-eye',
      },
    });
  } catch (err) {
    const appErr = err as AppError;
    if (appErr?.status === 400 || appErr?.code === 'FACE_QUALITY_REJECTED' || appErr?.code === 'NO_FACE') {
      return next(new AppError(422, appErr.code || 'FACE_QUALITY_REJECTED', appErr.message || 'Face rejected', appErr.details));
    }
    return next(err);
  }
});

r.post('/events', async (req, res, next) => {
  try {
    const rawBody = typeof (req as { rawBody?: string }).rawBody === 'string'
      ? (req as { rawBody?: string }).rawBody as string
      : JSON.stringify(req.body || {});
    verifyStaySignature(rawBody, req.get('x-vita-timestamp') || '', req.get('x-vita-signature') || '');
    const result = await applyStayEvent(req.body || {});
    if (!result.matched && (result.reason === 'person_not_enrolled' || result.reason === 'hostel_not_linked')) {
      return res.status(409).json({
        success: false,
        error: { code: 'EVENT_UNMATCHED', message: result.reason },
        data: result,
      });
    }
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

r.post('/link-code', requireLinkKey, async (req, res, next) => {
  try {
    const code = String(req.body?.code || '');
    const previous = req.body?.previous ? String(req.body.previous) : null;
    const hostelId = Number(req.body?.hostelId);
    if (!LINK_CODE.test(code) || (previous && !LINK_CODE.test(previous))) {
      return next(AppError.validation([{ path: 'code', message: 'Enter the 12-digit Vita Stay hostel code' }]));
    }
    const result = await rotateLinkedCode({
      hostelId: Number.isInteger(hostelId) && hostelId > 0 ? hostelId : undefined,
      previous,
      code,
    });
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

r.get('/enrollments', requireLinkKey, async (req, res, next) => {
  try {
    const hostelId = Number(req.query.hostelId);
    const code = req.query.code ? String(req.query.code) : null;
    const rows = await listStayEnrollments(
      Number.isInteger(hostelId) && hostelId > 0 ? hostelId : null,
      code && LINK_CODE.test(code) ? code : null,
    );
    return res.json({ success: true, data: { enrollments: rows } });
  } catch (err) {
    return next(err);
  }
});

r.post('/standings', requireLinkKey, async (req, res, next) => {
  try {
    const code = String(req.body?.code || req.query.code || '');
    if (!LINK_CODE.test(code)) {
      return next(AppError.validation([{ path: 'code', message: 'Enter the 12-digit Vita Stay hostel code' }]));
    }
    const standings = Array.isArray(req.body?.standings) ? req.body.standings : null;
    const result = standings
      ? await (async () => {
        const { Organization } = await import('../models/Organization');
        const org = await Organization.findOne({ where: { vitaStayLinkCode: code } });
        if (!org) throw new AppError(404, 'NOT_FOUND', 'This hostel is not linked to Vita Eye');
        return applyStayStandings(org.id, standings);
      })()
      : await pullAndApplyStandings(code);
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

r.post('/erase', requireLinkKey, async (req, res, next) => {
  try {
    const hostelId = Number(req.body?.hostelId);
    const code = req.body?.code ? String(req.body.code) : null;
    const result = await eraseLinkedHostel(
      Number.isInteger(hostelId) && hostelId > 0 ? hostelId : null,
      code && LINK_CODE.test(code) ? code : null,
    );
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

export default r;
