import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { env } from '../config/env';
import { DEFAULT_SETTINGS } from '../config/defaultSettings';
import { timingSafeEqualStr } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { applyStayEvent, verifyStaySignature } from '../services/vitaStayEvents';
import { embedFace, policyFrom } from '../services/ai.client';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

const requireLinkKey = (req: Request, _res: Response, next: NextFunction) => {
  if (!env.VITA_LINK_SECRET) {
    return next(new AppError(503, 'LINK_NOT_CONFIGURED', 'Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.'));
  }
  const got = req.get('x-vita-link-key') || req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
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
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

export default r;
