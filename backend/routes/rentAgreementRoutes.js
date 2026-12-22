const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const ctrl = require('../controllers/rentAgreementController');

router.use(authenticate);
router.get('/mine', authorize('seeker', 'tenant'), ctrl.listMine);
router.get('/code/:code', authorize('seeker', 'tenant', 'owner', 'supervisor', 'super_admin'), ctrl.getByCode);
router.get('/hostel/:hostelId', authorize('owner', 'supervisor', 'super_admin'), ctrl.listForHostel);

module.exports = router;
