const express = require('express');
const router = express.Router();
const platform = require('../controllers/platformController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.get('/pages/:slug', platform.page);

router.use(authenticate);
router.post('/referral', authorize('owner', 'tenant', 'seeker'), platform.createReferral);
router.post('/referral/redeem', authorize('owner', 'tenant', 'seeker'), platform.redeemReferral);
router.post('/data-requests', authorize('owner', 'tenant', 'seeker'), platform.dataRequest);
router.post('/support', authorize('owner', 'tenant', 'seeker', 'staff'), platform.openTicket);

module.exports = router;
