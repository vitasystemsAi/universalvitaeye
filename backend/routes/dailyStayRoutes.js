const express = require('express');
const router = express.Router();
const daily = require('../controllers/dailyStayController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.use(authenticate);
router.put('/hostels/:id', authorize('owner', 'supervisor'), daily.saveSettings);
router.get('/hostels/:id/calendar', authorize('owner', 'supervisor', 'tenant', 'seeker'), daily.calendar);
router.post('/quote', authorize('owner', 'supervisor', 'tenant', 'seeker'), daily.quote);
router.post('/', authorize('owner', 'supervisor', 'tenant', 'seeker'), daily.book);

module.exports = router;
