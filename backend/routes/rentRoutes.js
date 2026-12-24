const express = require('express');
const router = express.Router();
const rentController = require('../controllers/rentController');
const rentPayController = require('../controllers/rentPayController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { validate } = require('../utils/response');
const { rentPaymentValidation } = require('../middleware/validators');

router.use(authenticate);

const rentAutopayController = require('../controllers/rentAutopayController');
router.get('/autopay', authorize('tenant'), rentAutopayController.status);
router.post('/autopay', authorize('tenant'), rentAutopayController.enable);
router.delete('/autopay', authorize('tenant'), rentAutopayController.revoke);

router.get('/pending', authorize('super_admin', 'owner', 'supervisor'), rentController.getPending);
router.get('/history', authorize('super_admin', 'owner', 'supervisor'), rentController.getHistory);
router.get('/due-tracker', authorize('super_admin', 'owner', 'supervisor'), rentController.getDueTracker);
router.post('/export/excel', authorize('owner', 'supervisor'), rentController.exportExcel);
router.get('/', authorize('super_admin', 'owner', 'supervisor', 'tenant'), rentController.getAll);
router.get('/:id', authorize('super_admin', 'owner', 'supervisor', 'tenant'), rentController.getById);
router.post('/charges', authorize('owner', 'supervisor'), rentController.recordCharge);
router.post('/collect-stay', authorize('owner', 'supervisor'), rentController.collectStay);
router.post('/', authorize('owner', 'supervisor'), rentPaymentValidation, validate, rentController.create);
router.post('/:id/collect', authorize('owner', 'supervisor'), rentController.collectPayment);
router.put('/:id/lines', authorize('owner', 'supervisor'), rentController.setLines);
router.post('/:id/waive-late-fee', authorize('owner', 'supervisor'), rentController.waiveLateFee);
router.post('/:id/pay/confirm', authorize('tenant'), rentPayController.confirm);
router.post('/:id/pay', authorize('tenant'), rentPayController.createOrder);
router.post('/:id/coupon', authorize('tenant'), rentController.applyCoupon);
router.get('/:id/due-date', authorize('owner', 'supervisor'), rentController.getDueDateInfo);
router.patch('/:id/due-date', authorize('owner', 'supervisor'), rentController.updateDueDate);

module.exports = router;
