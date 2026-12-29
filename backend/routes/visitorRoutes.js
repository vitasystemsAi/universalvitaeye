const express = require('express');
const router = express.Router();
const visitorController = require('../controllers/visitorController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const upload = require('../middleware/upload');

router.use(authenticate);

router.get('/', authorize('owner', 'supervisor', 'tenant', 'staff'), visitorController.getAll);
router.get('/residents', authorize('owner', 'supervisor', 'staff'), visitorController.listResidents);
router.get('/:id', authorize('owner', 'supervisor', 'tenant', 'staff'), visitorController.getById);
router.post('/', authorize('owner', 'supervisor', 'tenant', 'staff'), (req, res, next) => { req.uploadFolder = 'visitors'; next(); }, upload.single('photo'), visitorController.create);
router.put('/:id', authorize('owner', 'supervisor'), visitorController.update);
router.post('/:id/approve', authorize('owner', 'supervisor'), visitorController.approve);
router.post('/:id/reject', authorize('owner', 'supervisor'), visitorController.reject);
router.post('/:id/checkin', authorize('owner', 'supervisor', 'staff'), visitorController.checkIn);
router.post('/:id/verify-otp', authorize('owner', 'supervisor', 'tenant', 'staff'), visitorController.verifyOtp);
router.post('/:id/resend-otp', authorize('owner', 'supervisor', 'staff'), visitorController.resendOtp);
router.post('/:id/checkout', authorize('owner', 'supervisor', 'staff'), visitorController.checkOut);
router.delete('/:id', authorize('owner', 'supervisor'), visitorController.remove);

module.exports = router;
