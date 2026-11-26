const express = require('express');
const iclock = require('../controllers/iclockController');

const router = express.Router();

router.use(express.text({ type: () => true, limit: '2mb' }));

const closed = (req, res) => {
  res.status(404).type('text/plain').send('Device not registered');
};

// The key is in the path because the reader appends ?SN= to the URL it was given.
router.get('/k/:deviceKey/cdata', iclock.handshake);
router.post('/k/:deviceKey/cdata', iclock.cdata);
router.get('/k/:deviceKey/getrequest', iclock.getrequest);
router.post('/k/:deviceKey/getrequest', iclock.getrequest);
router.post('/k/:deviceKey/devicecmd', iclock.devicecmd);
router.all(['/cdata', '/getrequest', '/devicecmd'], closed);

module.exports = router;
