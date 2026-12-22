const express = require('express');
const router = express.Router();
const roommates = require('../controllers/roommateController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');

router.use(authenticate);
router.post('/profile', authorize('tenant', 'seeker'), roommates.saveProfile);
router.get('/matches', authorize('tenant', 'seeker'), roommates.matches);
router.post('/student-only', authorize('owner'), roommates.setStudentOnly);

module.exports = router;
