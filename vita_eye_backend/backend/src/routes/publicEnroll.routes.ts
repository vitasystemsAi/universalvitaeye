import { Router } from 'express';
import multer from 'multer';
import * as c from '../controllers/publicEnroll.controller';
import { publicEnrollInviteLimiter, publicEnrollLimiter, publicEnrollPoseIpLimiter, publicEnrollPoseLimiter } from '../middleware/rateLimit';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
});

const r = Router();

r.get('/:code', publicEnrollLimiter, c.hostel);
r.post('/:code/invite', publicEnrollInviteLimiter, c.openInvite);
r.post('/:code/deletion-request', publicEnrollLimiter, c.requestDeletion);
r.post('/:code/pose-guide', publicEnrollPoseIpLimiter, publicEnrollPoseLimiter, upload.single('image'), c.poseGuide);
r.post('/:code', publicEnrollLimiter, upload.array('images', 5), c.enroll);

export default r;
