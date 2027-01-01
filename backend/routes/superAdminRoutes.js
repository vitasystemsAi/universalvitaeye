const express = require('express');
const router = express.Router();
const superAdminController = require('../controllers/superAdminController');
const listingPublishController = require('../controllers/listingPublishController');
const ownerKycController = require('../controllers/ownerKycController');
const listingVerifiedController = require('../controllers/listingVerifiedController');
const ownerPlanController = require('../controllers/ownerPlanController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.use(authenticate);
router.use(authorize('super_admin'));

router.get('/meta', superAdminController.getMeta);
router.get('/dashboard', superAdminController.getDashboard);

router.get('/hostels', superAdminController.getHostels);
router.post('/hostels', superAdminController.registerHostel);
router.put('/hostels/:id', superAdminController.updateHostel);
router.patch('/hostels/:id/hold', superAdminController.setHostelHold);
router.post('/hostels/:id/listing/unpublish', listingPublishController.moderateUnpublish);
router.post('/hostels/:id/owner-kyc/verify', ownerKycController.verify);
router.post('/hostels/:id/owner-kyc/reject', ownerKycController.reject);
router.get('/hostels/:id/verified', listingVerifiedController.criteria);
router.post('/hostels/:id/verified', listingVerifiedController.grant);
router.delete('/hostels/:id/verified', listingVerifiedController.revoke);
const safetyClaimsController = require('../controllers/safetyClaimsController');
router.post('/hostels/:id/safety-claims/verify', safetyClaimsController.verify);
router.post('/hostels/:id/safety-claims/reject', safetyClaimsController.reject);
router.patch('/hostels/:id/features', superAdminController.updateFeatures);
router.get('/plans', ownerPlanController.catalog);
router.put('/plans/:code', ownerPlanController.updateCatalog);
router.get('/subscriptions', ownerPlanController.subscriptions);
router.post('/hostels/:id/plan', ownerPlanController.assign);
router.post('/hostels/:id/approve', superAdminController.approveHostel);
router.post('/hostels/:id/reject', superAdminController.rejectHostel);

router.get('/users', superAdminController.getUsers);
router.get('/users-by-hostel', superAdminController.getUsersByHostel);
router.post('/owners', superAdminController.createOwner);
router.post('/users/:id/reset-password', superAdminController.resetUserPassword);
router.patch('/users/:id/lock', superAdminController.lockUser);

router.get('/listing-reports', require('../controllers/listingReportController').queue);
router.post('/listing-reports/:id/resolve', require('../controllers/listingReportController').resolve);
router.post('/reviews/:id/hide', require('../controllers/listingReviewController').hide);

router.get('/vita-eye', superAdminController.vitaEyeQueue);
router.get('/listing-qa', require('../controllers/platformController').listingQa);
router.get('/onboarding-leads', require('../controllers/platformController').onboardingLeads);
router.post('/media-hashes', require('../controllers/platformController').recordHash);
router.put('/pages/:slug', require('../controllers/platformController').savePage);
router.get('/data-requests', require('../controllers/platformController').dataRequestQueue);
router.post('/support/:id/reply', require('../controllers/platformController').replyTicket);

router.get('/export', superAdminController.exportPgData);

const loginPopupController = require('../controllers/loginPopupController');
router.get('/login-popups', loginPopupController.list);
router.post('/login-popups', loginPopupController.create);
router.get('/login-popups/:id', loginPopupController.get);
router.put('/login-popups/:id', loginPopupController.update);
router.patch('/login-popups/:id/active', loginPopupController.setActive);
router.delete('/login-popups/:id', loginPopupController.remove);

const appLogsController = require('../controllers/appLogsController');
router.get('/logs', appLogsController.list);
router.patch('/logs/:id/resolve', appLogsController.resolve);
router.delete('/logs/cleanup', appLogsController.cleanup);

module.exports = router;
