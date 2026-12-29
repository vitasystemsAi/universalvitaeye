const express = require('express');
const router = express.Router();
const maintenanceController = require('../controllers/maintenanceController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const upload = require('../middleware/upload');

router.use(authenticate);

router.get('/', authorize('owner', 'supervisor', 'staff'), maintenanceController.getAll);
router.get('/tickets', authorize('owner', 'supervisor', 'staff'), maintenanceController.listTickets);
router.get('/assignees', authorize('owner', 'supervisor'), maintenanceController.listAssignees);
router.get('/plans', authorize('owner', 'supervisor'), maintenanceController.listPlans);
router.post('/plans', authorize('owner', 'supervisor'), maintenanceController.createPlan);
router.delete('/plans/:id', authorize('owner', 'supervisor'), maintenanceController.removePlan);
router.post('/:id/status', authorize('owner', 'supervisor', 'staff'), maintenanceController.updateStatus);
router.post('/:id/assign', authorize('owner', 'supervisor'), maintenanceController.assign);
router.post('/:id/parts', authorize('owner', 'supervisor'), maintenanceController.usePart);
router.post('/:id/quote', authorize('owner', 'supervisor'), maintenanceController.quoteWork);
router.post('/:id/approve', authorize('owner'), maintenanceController.approveWork);
router.post('/:id/complete', authorize('owner', 'supervisor'), maintenanceController.completeWork);
router.get('/:id', authorize('owner', 'supervisor', 'staff'), maintenanceController.getById);
router.post('/', authorize('owner', 'supervisor'), (req, res, next) => { req.uploadFolder = 'maintenance'; next(); }, upload.array('images', 5), maintenanceController.create);
router.put('/:id', authorize('owner', 'supervisor'), maintenanceController.update);
router.delete('/:id', authorize('owner', 'supervisor'), maintenanceController.remove);

module.exports = router;
