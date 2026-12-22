const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const ctrl = require('../controllers/listingReviewController');

router.use(authenticate);
router.post('/', authorize('seeker', 'tenant'), ctrl.create);
router.post('/:id/reply', authorize('owner', 'super_admin'), ctrl.reply);

module.exports = router;
