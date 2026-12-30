const express = require('express');
const router = express.Router();
const staffController = require('../controllers/staffController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.use(authenticate);
router.use(authorize('owner', 'supervisor'));
router.param('id', staffController.guardStaff);

router.get('/attendance', staffController.getAttendance);
router.post('/attendance', staffController.markAttendance);
router.post('/leave', staffController.requestLeave);
router.get('/', staffController.getAll);
router.get('/:id', staffController.getById);
router.post('/', staffController.create);
router.post('/:id/login', staffController.manageLogin);
router.get('/:id/face-enrollment', staffController.faceEnrollment);
router.post('/:id/face', staffController.enrollFace);
router.put('/:id', staffController.update);
router.delete('/:id', staffController.remove);

module.exports = router;
