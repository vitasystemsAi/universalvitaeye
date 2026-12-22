const express = require('express');
const router = express.Router();
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const upload = require('../middleware/upload');
const seekerKycController = require('../controllers/seekerKycController');

router.use(authenticate);

const seekerKycUpload = (req, res, next) => {
  req.uploadFolder = 'seeker-kyc';
  upload.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'id_doc', maxCount: 1 },
  ])(req, res, next);
};

router.get('/', authorize('seeker', 'tenant'), seekerKycController.getMine);
router.post('/', authorize('seeker', 'tenant'), seekerKycUpload, seekerKycController.submitMine);

module.exports = router;
