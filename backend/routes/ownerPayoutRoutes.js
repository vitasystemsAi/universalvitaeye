const express = require('express');
const router = express.Router();
const payout = require('../controllers/ownerPayoutController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.use(authenticate);
router.get('/hostels/:id', authorize('owner', 'super_admin'), payout.preview);
router.get('/hostels/:id/batches', authorize('owner', 'super_admin'), payout.list);
router.post('/hostels/:id/export', authorize('owner', 'super_admin'), payout.exportCsv);

module.exports = router;
