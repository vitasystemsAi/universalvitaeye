const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const loginPopupController = require('../controllers/loginPopupController');

router.use(authenticate);
router.get('/active', loginPopupController.active);
router.get('/:id/image', loginPopupController.activeImage);

module.exports = router;
