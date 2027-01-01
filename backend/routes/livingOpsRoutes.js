const express = require('express');
const router = express.Router();
const ops = require('../controllers/livingOpsController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { ownHostelOnly, ownRecord } = require('../helpers/recordAccess');

router.use(authenticate);

router.post('/meal-skip', authorize('tenant'), ops.skipMeal);
router.post('/notice', authorize('tenant'), ops.requestNotice);
router.get('/notice/mine', authorize('tenant'), ops.myNotice);
router.get('/scan/:token', authorize('owner', 'supervisor', 'tenant', 'staff'), ops.scanRoom);

router.use(authorize('owner', 'supervisor'));
// The room, tenant and staff member a job names must belong to one of the caller's PGs.
router.use(ownHostelOnly);
router.use(ownRecord('Room', (req) => req.body?.room_id, 'Room'));
router.use(ownRecord('Tenant', (req) => req.body?.tenant_id, 'Tenant'));
router.use(ownRecord('Staff', (req) => req.body?.staff_id, 'Staff'));
router.post('/checklists', ops.saveChecklist);
router.get('/checklists/missed', ops.missedRooms);
router.post('/attendance/selfie', ops.selfieAttendance);
router.post('/roster', ops.saveRoster);
router.post('/handover', ops.saveHandover);
router.post('/menu', ops.saveMenu);
router.post('/extra-plate', ops.extraPlate);
router.post('/meters', ops.saveMeter);
router.post('/meters/:id/confirm', ownRecord('MeterReading', (req) => req.params.id, 'Reading'), ops.confirmMeter);
router.post('/water', ops.saveWater);
router.post('/laundry', ops.giveLaundry);
router.post('/laundry/:id/return', ownRecord('LaundryBundle', (req) => req.params.id, 'Bundle'), ops.returnLaundry);
router.get('/rooms/:id/qr', ownRecord('Room', (req) => req.params.id, 'Room'), ops.roomQr);
router.post('/inspections', ops.saveInspection);
router.get('/notices', ops.listNotices);
router.post('/notice/:id/approve', ops.approveNotice);
router.post('/notice/:id/reject', ops.rejectNotice);

module.exports = router;
