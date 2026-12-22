import { Router } from 'express';
import multer from 'multer';
import * as c from '../controllers/publicEnroll.controller';
import { publicEnrollLimiter, sensitiveLimiter } from '../middleware/rateLimit';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
});

const r = Router();

// Session paths must come before /:code so "session" is not treated as a link code.
r.get('/session/:token', publicEnrollLimiter, c.session);
r.post('/session/:token/confirm', publicEnrollLimiter, c.confirm);
r.post('/session/:token/pose-guide', publicEnrollLimiter, upload.single('image'), c.poseGuide);
r.post('/session/:token/enroll', sensitiveLimiter, upload.array('images', 5), c.enroll);

r.get('/:code', publicEnrollLimiter, c.hostel);
r.post('/:code/lookup', publicEnrollLimiter, c.lookup);

export default r;
