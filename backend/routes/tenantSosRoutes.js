const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const ctrl = require('../controllers/tenantSosController');

router.use(authenticate);
router.get('/contacts', authorize('tenant'), ctrl.getContacts);
router.post('/tap', authorize('tenant'), ctrl.logTap);

module.exports = router;
