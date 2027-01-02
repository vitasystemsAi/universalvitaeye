const express = require('express');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const gate = require('../controllers/gateController');

const router = express.Router();

router.get('/my-standing', authenticate, authorize('tenant'), gate.myStanding);

router.use(authenticate, authorize('super_admin', 'owner', 'supervisor', 'staff'));
router.get('/alerts', gate.alerts);
router.get('/', gate.overview);
router.patch('/settings', authorize('super_admin', 'owner', 'supervisor'), gate.updateSettings);
router.get('/unknown', authorize('super_admin', 'owner', 'supervisor'), gate.unknownFaces);
router.post('/unknown/access', authorize('super_admin', 'owner', 'supervisor'), gate.setUnknownFaces);
router.get('/face-logs', gate.faceLogs);
router.get('/reader-activity', gate.readerActivity);
router.post('/devices', authorize('super_admin', 'owner', 'supervisor'), gate.createDevice);
router.post('/devices/:id/passes', authorize('super_admin', 'owner', 'supervisor'), gate.issue);
router.post('/passes/:id/extend', authorize('super_admin', 'owner', 'supervisor'), gate.extend);
router.delete('/passes/:id/extend', authorize('super_admin', 'owner', 'supervisor'), gate.endExtension);
router.post('/passes/:id/access', authorize('super_admin', 'owner', 'supervisor'), gate.setAccess);
router.delete('/passes/:id', authorize('super_admin', 'owner', 'supervisor'), gate.remove);

module.exports = router;
