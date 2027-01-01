const express = require('express');
const router = express.Router();
const tenantController = require('../controllers/tenantController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const upload = require('../middleware/upload');

const tenantUpload = (req, res, next) => {
  req.uploadFolder = 'tenants';
  const fields = [
    { name: 'photo', maxCount: 1 },
    { name: 'id_front', maxCount: 1 },
    { name: 'id_back', maxCount: 1 },
  ];
  for (let i = 0; i < 5; i += 1) {
    fields.push({ name: `id_${i}_front`, maxCount: 1 });
    fields.push({ name: `id_${i}_back`, maxCount: 1 });
  }
  return upload.fields(fields)(req, res, next);
};

router.use(authenticate);

router.get('/', authorize('super_admin', 'owner', 'supervisor'), tenantController.getAll);
router.get('/:id/dues', authorize('super_admin', 'owner', 'supervisor'), tenantController.getDues);
router.get('/:id/access-log', authorize('super_admin', 'owner', 'supervisor'), tenantController.getAccessLog);
router.get('/:id/face-enrollment', authorize('super_admin', 'owner', 'supervisor'), tenantController.faceEnrollment);
router.get('/:id/payments', authorize('super_admin', 'owner', 'supervisor'), tenantController.getPayments);
router.get('/:id/deposit', authorize('owner', 'supervisor', 'tenant'), require('../controllers/depositLedgerController').get);
router.post('/:id/deposit', authorize('owner', 'supervisor'), require('../controllers/depositLedgerController').post);
router.get('/:id', authorize('super_admin', 'owner', 'supervisor', 'tenant'), tenantController.getById);
router.post('/', authorize('owner', 'supervisor'), tenantUpload, tenantController.create);
router.put('/:id', authorize('owner', 'supervisor'), tenantUpload, tenantController.update);
router.post('/:id/check-in', authorize('owner', 'supervisor', 'super_admin'), tenantController.checkIn);
router.post('/:id/move-out', authorize('owner', 'supervisor'), tenantController.moveOut);
router.post('/:id/deactivate', authorize('owner', 'supervisor'), tenantController.deactivate);
router.get('/:id/rejoin', authorize('owner', 'supervisor'), tenantController.getRejoinOptions);
router.post('/:id/rejoin', authorize('owner', 'supervisor'), tenantController.rejoin);
router.post('/:id/extend-stay', authorize('owner', 'supervisor'), tenantController.extendStay);
router.delete('/:id', authorize('owner', 'supervisor'), tenantController.remove);

module.exports = router;
