const express = require('express');
const router = express.Router();
const hostelController = require('../controllers/hostelController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const upload = require('../middleware/upload');
const { validate } = require('../utils/response');
const { hostelValidation } = require('../middleware/validators');

router.use(authenticate);

router.get('/', authorize('super_admin', 'owner', 'supervisor'), hostelController.getAll);
router.get('/:id/blueprint', authorize('super_admin', 'owner', 'supervisor'), hostelController.blueprint);
router.get('/:id/beds/:bedId', authorize('super_admin', 'owner', 'supervisor'), hostelController.bedOccupant);
router.post('/:id/beds/:bedId/book', authorize('super_admin', 'owner', 'supervisor'), hostelController.bookBed);
router.post('/:id/beds/:bedId/transfer', authorize('super_admin', 'owner', 'supervisor'), hostelController.transferBed);
router.post('/:id/beds/:bedId/shift', authorize('super_admin', 'owner', 'supervisor'), hostelController.shiftBed);
router.get('/:id', authorize('super_admin', 'owner', 'supervisor'), hostelController.getById);
const hostelUploads = (req, res, next) => {
  req.uploadFolder = 'hostels';
  upload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'images', maxCount: 10 },
  ])(req, res, next);
};

router.post('/', authorize('super_admin', 'owner'), hostelUploads, hostelValidation, validate, hostelController.create);
router.put('/:id', authorize('super_admin', 'owner', 'supervisor'), hostelUploads, hostelController.update);
router.delete('/:id', authorize('super_admin', 'owner'), hostelController.remove);

module.exports = router;
