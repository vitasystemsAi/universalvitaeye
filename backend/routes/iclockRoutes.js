const express = require('express');
const iclock = require('../controllers/iclockController');

const router = express.Router();

router.use(express.text({ type: () => true, limit: '2mb' }));

// eSSL ADMS always calls these paths and adds ?SN=. A registered serial is enough.
router.get('/cdata', iclock.handshake);
router.post('/cdata', iclock.cdata);
router.get('/getrequest', iclock.getrequest);
router.post('/getrequest', iclock.getrequest);
router.post('/devicecmd', iclock.devicecmd);
router.get('/k/:deviceKey/cdata', iclock.handshake);
router.post('/k/:deviceKey/cdata', iclock.cdata);
router.get('/k/:deviceKey/getrequest', iclock.getrequest);
router.post('/k/:deviceKey/getrequest', iclock.getrequest);
router.post('/k/:deviceKey/devicecmd', iclock.devicecmd);

module.exports = router;
