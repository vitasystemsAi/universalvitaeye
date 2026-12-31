import { Router } from 'express';
import multer from 'multer';
import * as c from '../controllers/publicEnroll.controller';
import { publicEnrollLimiter, publicEnrollOtpLimiter, publicEnrollPoseIpLimiter, publicEnrollPoseLimiter } from '../middleware/rateLimit';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
});

const r = Router();

r.get('/:code', publicEnrollLimiter, c.hostel);
r.post('/:code/otp', publicEnrollOtpLimiter, c.sendOtp);
r.post('/:code/verify', publicEnrollOtpLimiter, c.verifyOtp);
r.post('/:code/deletion-request', publicEnrollLimiter, c.requestDeletion);
r.post('/:code/pose-guide', publicEnrollPoseIpLimiter, publicEnrollPoseLimiter, upload.single('image'), c.poseGuide);
r.post('/:code', publicEnrollLimiter, upload.array('images', 5), c.enroll);

export default r;
