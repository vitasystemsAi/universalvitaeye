const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settingsController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { ownHostelOnly } = require('../helpers/recordAccess');

router.use(authenticate);

router.get('/notifications', settingsController.getNotifications);
router.post('/notifications/test-reminder', authorize('owner', 'super_admin'), settingsController.sendTestReminder);
router.patch('/notifications/:id/read', settingsController.markNotificationRead);
router.patch('/notifications/read-all', settingsController.markAllRead);

router.get('/', authorize('owner', 'super_admin'), ownHostelOnly, settingsController.getSettings);
router.put('/', authorize('owner', 'super_admin'), settingsController.updateSettings);
router.get('/supervisors', authorize('owner', 'super_admin'), settingsController.listSupervisors);
router.post('/supervisors', authorize('owner', 'super_admin'), settingsController.createSupervisor);
router.patch('/supervisors/:id', authorize('owner', 'super_admin'), settingsController.updateSupervisorHostels);
router.patch('/users/:id/lock', authorize('owner'), settingsController.lockUser);
router.post('/users/:id/reset-password', authorize('owner'), settingsController.resetUserPassword);

module.exports = router;
