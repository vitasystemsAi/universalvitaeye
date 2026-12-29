const express = require('express');
const router = express.Router();
const ops = require('../controllers/livingOpsController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.use(authenticate);

router.post('/meal-skip', authorize('tenant'), ops.skipMeal);
router.post('/notice', authorize('tenant'), ops.requestNotice);
router.get('/notice/mine', authorize('tenant'), ops.myNotice);
router.get('/scan/:token', authorize('owner', 'supervisor', 'tenant', 'staff'), ops.scanRoom);

router.use(authorize('owner', 'supervisor'));
router.post('/checklists', ops.saveChecklist);
router.get('/checklists/missed', ops.missedRooms);
router.post('/attendance/selfie', ops.selfieAttendance);
router.post('/roster', ops.saveRoster);
router.post('/handover', ops.saveHandover);
router.post('/menu', ops.saveMenu);
router.post('/extra-plate', ops.extraPlate);
router.post('/meters', ops.saveMeter);
router.post('/meters/:id/confirm', ops.confirmMeter);
router.post('/water', ops.saveWater);
router.post('/laundry', ops.giveLaundry);
router.post('/laundry/:id/return', ops.returnLaundry);
router.get('/rooms/:id/qr', ops.roomQr);
router.post('/inspections', ops.saveInspection);
router.get('/notices', ops.listNotices);
router.post('/notice/:id/approve', ops.approveNotice);
router.post('/notice/:id/reject', ops.rejectNotice);

module.exports = router;
