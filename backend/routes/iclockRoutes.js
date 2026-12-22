const express = require('express');
const iclock = require('../controllers/iclockController');

const router = express.Router();

// This firmware calls /iclock/cdata.aspx and, if a path was saved as the address,
// /iclock/k/<key>/cdata/iclock/getrequest.aspx. Keep the real ADMS action.
router.use((req, _res, next) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  let path = req.path.replace(/\.aspx$/i, '');
  const nested = path.toLowerCase().lastIndexOf('/iclock/');
  if (nested >= 0) path = path.slice(nested + '/iclock'.length);
  if (path !== req.path) req.url = path + query;
  next();
});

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
