const crypto = require('crypto');
const express = require('express');
const controller = require('../controllers/integrationController');
const { error } = require('../utils/response');

const router = express.Router();

const requireLinkKey = (req, res, next) => {
  const expected = process.env.VITA_LINK_SECRET || '';
  const got = req.get('x-vita-link-key') || '';
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  if (!expected || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return error(res, 'Unauthorized', 401);
  }
  return next();
};

router.use(requireLinkKey);
router.get('/hostels/:hostelId', controller.hostelById);
router.get('/:code', controller.hostel);
router.get('/:code/tenants', controller.tenants);
router.get('/:code/standings', controller.standings);
router.get('/:code/tenants/:tenantId', controller.tenant);

module.exports = router;
