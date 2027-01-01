const express = require('express');
const router = express.Router();
const comms = require('../controllers/commsController');
const authenticate = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { ownHostelOnly, ownRecord } = require('../helpers/recordAccess');

const ownPost = ownRecord('CommunityPost', (req) => req.params.id, 'Post');

router.use(authenticate);

router.post('/whatsapp/opt-in', comms.optIn);
router.post('/whatsapp', authorize('owner', 'supervisor'), comms.sendWhatsapp);

router.post('/threads', authorize('seeker'), comms.openThread);
router.get('/threads/:id', authorize('seeker', 'owner', 'supervisor'), comms.threadMessages);
router.post('/threads/:id/messages', authorize('seeker', 'owner', 'supervisor'), comms.replyThread);
router.post('/threads/:id/close', authorize('owner', 'supervisor'), comms.closeThread);

router.post('/push/tokens', comms.savePushToken);
router.post('/push', authorize('owner', 'supervisor'), comms.sendPush);

router.post('/board', authorize('owner'), comms.setBoard);
router.post('/posts', authorize('tenant', 'owner', 'staff'), comms.createPost);
router.get('/posts', authorize('tenant', 'owner', 'staff', 'supervisor'), ownHostelOnly, comms.listPosts);
router.post('/posts/:id/report', authorize('tenant', 'owner', 'staff'), ownPost, comms.reportPost);
router.post('/posts/:id/hide', authorize('owner', 'supervisor'), ownPost, comms.hidePost);

module.exports = router;
