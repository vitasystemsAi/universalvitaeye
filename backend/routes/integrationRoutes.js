const express = require('express');
const controller = require('../controllers/integrationController');
const { vitaEyeLinkLimiter } = require('../middleware/rateLimiter');
const { createAuditLog } = require('../helpers/audit');
const logger = require('../config/logger');
const { linkConfigured, keyMatches } = require('../services/eyeLinkAuth');
const { noteSuccessfulSync } = require('../services/vitaEyeClient');

const router = express.Router();

const sanitizePath = (req) => String(req.originalUrl || req.url || '').split('?')[0];

const auditLink = (req, res, next) => {
  res.on('finish', () => {
    const path = sanitizePath(req);
    const entry = {
      method: req.method,
      path,
      status: res.statusCode,
      ip: req.ip || null,
      hostelCode: req.params?.code || null,
      hostelId: req.params?.hostelId || null,
    };
    logger.info('vita-eye link request', entry);
    if (res.statusCode === 200 || res.statusCode === 304) {
      noteSuccessfulSync({
        id: req.params?.hostelId || null,
        eye_link_code: req.params?.code || null,
      });
    }
    if (res.statusCode === 304) return;
    createAuditLog({
      userId: null,
      action: 'VITA_EYE_LINK',
      entityType: 'integration',
      entityId: Number(req.params?.hostelId) || null,
      newValues: entry,
      req,
    });
  });
  next();
};

const requireLinkKey = (req, res, next) => {
  if (!linkConfigured()) {
    return controller.linkError(res, 'Vita Eye link is not configured', 503, 'link_not_configured');
  }
  const got = req.get('x-vita-link-key') || '';
  if (!keyMatches(got)) {
    return controller.linkError(res, 'Unauthorized', 401, 'unauthorized');
  }
  return next();
};

router.use(vitaEyeLinkLimiter);
router.use(auditLink);
router.use(requireLinkKey);
router.get('/hostels/:hostelId', controller.hostelById);
router.get('/:code', controller.hostel);
router.get('/:code/tenants', controller.tenants);
router.get('/:code/standings', controller.standings);
router.get('/:code/tenants/:tenantId', controller.tenant);
router.get('/:code/staff/:staffId', controller.staffMember);
router.post('/:code/enrollments', controller.recordEnrollment);
router.post('/:code/enrollments/erase', controller.eraseEnrollment);
router.post('/:code/enroll-otp', controller.sendEnrollOtp);

module.exports = router;
