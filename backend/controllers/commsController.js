/**
 * BIC-080–084.
 * shortcut: WhatsApp is an outbox plus a wa.me link until WHATSAPP_TOKEN is wired to a BSP.
 * shortcut: push is stored on the notification row until FCM_SERVER_KEY exists. No KYC in the payload.
 */
const { success, created, error } = require('../utils/response');

const TEMPLATES = {
  rent_due: 'Your rent is due.',
  booking_confirmed: 'Your booking is confirmed.',
};

const fail = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const guard = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

const stripPhones = (text) => String(text || '')
  .replace(/(\+91[\s-]?)?[6-9]\d{9}/g, '[removed]')
  .slice(0, 1000);

const boardOpen = (hostel) => (
  hostel.community_board == null ? hostel.gender_policy !== 'female' : Boolean(hostel.community_board)
);

exports.optIn = guard(async (req, res) => {
  const { User } = require('../models');
  await User.update({ wa_opt_in: req.body.enabled === true }, { where: { id: req.user.id } });
  return success(res, { wa_opt_in: req.body.enabled === true });
});

exports.sendWhatsapp = guard(async (req, res) => {
  const { User, WhatsappMessage } = require('../models');
  const { managesUser } = require('../helpers/recordAccess');
  const template = String(req.body.template || '');
  if (!TEMPLATES[template]) fail(422, 'template must be rent_due or booking_confirmed');
  const user = await User.findByPk(req.body.user_id || req.user.id);
  if (!user || !(await managesUser(req, user))) fail(404, 'User not found');
  if (!user.wa_opt_in) fail(422, 'WhatsApp needs an opt-in');
  const digits = String(user.phone || '').replace(/\D/g, '').slice(-10);
  const text = encodeURIComponent(TEMPLATES[template]);
  const waLink = digits ? `https://wa.me/91${digits}?text=${text}` : null;
  // shortcut: no BSP HTTP call, upgrade when WHATSAPP_TOKEN is a real provider.
  const status = process.env.WHATSAPP_TOKEN ? 'queued' : 'skipped';
  const row = await WhatsappMessage.create({
    user_id: user.id, template, status, wa_link: waLink,
  });
  return created(res, { id: row.id, status, wa_link: waLink });
});

exports.openThread = guard(async (req, res) => {
  const { Hostel, ChatThread, ChatMessage, Notification } = require('../models');
  const hostel = await Hostel.findByPk(req.body.hostel_id);
  if (!hostel) fail(404, 'Hostel not found');
  const thread = await ChatThread.create({ hostel_id: hostel.id, seeker_id: req.user.id });
  const body = stripPhones(req.body.body);
  if (!body.trim()) fail(422, 'Message is empty');
  await ChatMessage.create({ thread_id: thread.id, sender_id: req.user.id, body });
  await Notification.create({
    user_id: hostel.owner_id,
    title: 'Listing chat',
    message: body.slice(0, 180),
    type: 'info',
  });
  return created(res, { id: thread.id });
});

/** A chat is open to the guest who started it and to the people who run that PG. */
const threadFor = async (req) => {
  const thread = await require('../models').ChatThread.findByPk(req.params.id);
  if (!thread) return null;
  if (req.user.role === 'seeker') return Number(thread.seeker_id) === Number(req.user.id) ? thread : null;
  return (await require('../helpers/hostelAccess').guardHostelRecord(req, thread)).ok ? thread : null;
};

exports.threadMessages = guard(async (req, res) => {
  const { ChatMessage } = require('../models');
  const thread = await threadFor(req);
  if (!thread) fail(404, 'Thread not found');
  const rows = await ChatMessage.findAll({ where: { thread_id: thread.id }, order: [['id', 'ASC']] });
  return success(res, { status: thread.status, messages: rows.map((row) => ({ id: row.id, body: row.body, sender_id: row.sender_id })) });
});

exports.replyThread = guard(async (req, res) => {
  const { ChatMessage } = require('../models');
  const thread = await threadFor(req);
  if (!thread) fail(404, 'Thread not found');
  if (thread.status !== 'open') fail(422, 'Thread is closed');
  const body = stripPhones(req.body.body);
  if (!body.trim()) fail(422, 'Message is empty');
  const row = await ChatMessage.create({ thread_id: thread.id, sender_id: req.user.id, body });
  return created(res, { id: row.id, body });
});

exports.closeThread = guard(async (req, res) => {
  const thread = await threadFor(req);
  if (!thread) fail(404, 'Thread not found');
  await thread.update({ status: 'closed' });
  return success(res, { status: 'closed' });
});

exports.savePushToken = guard(async (req, res) => {
  const { DeviceToken } = require('../models');
  const token = String(req.body.token || '').trim().slice(0, 255);
  if (!token) fail(422, 'token is required');
  const [row] = await DeviceToken.findOrCreate({
    where: { token },
    defaults: { user_id: req.user.id, platform: String(req.body.platform || 'web').slice(0, 20) },
  });
  if (row.user_id !== req.user.id) await row.update({ user_id: req.user.id });
  return success(res, { id: row.id });
});

exports.sendPush = guard(async (req, res) => {
  const { DeviceToken, Notification } = require('../models');
  const title = String(req.body.title || '').slice(0, 120);
  const message = String(req.body.body || '').slice(0, 240);
  const blob = `${title} ${message}`.toLowerCase();
  if (!title || /kyc|aadhaar|pan\b/.test(blob)) fail(422, 'Push cannot carry KYC');
  const person = await require('../models').User.findByPk(Number(req.body.user_id) || 0);
  if (!person || !(await require('../helpers/recordAccess').managesUser(req, person))) fail(404, 'User not found');
  const tokens = await DeviceToken.count({ where: { user_id: req.body.user_id } });
  if (!tokens) fail(422, 'No device token for that user');
  const note = await Notification.create({
    user_id: req.body.user_id,
    title,
    message,
    type: 'info',
    channel: 'push',
    data: { kind: String(req.body.kind || 'rent').slice(0, 40) },
  });
  return created(res, { id: note.id, delivered: Boolean(process.env.FCM_SERVER_KEY), channel: 'push' });
});

exports.markNoticeRead = guard(async (req, res) => {
  const { Notice, NoticeRead } = require('../models');
  const notice = await Notice.findByPk(req.params.id);
  if (!notice) fail(404, 'Notice not found');
  await NoticeRead.findOrCreate({ where: { notice_id: notice.id, user_id: req.user.id } });
  return success(res, { read: true });
});

exports.noticeReads = guard(async (req, res) => {
  const { NoticeRead } = require('../models');
  if (!(await require('./noticeController').findNotice(req))) fail(404, 'Notice not found');
  const count = await NoticeRead.count({ where: { notice_id: req.params.id } });
  return success(res, { count });
});

exports.setBoard = guard(async (req, res) => {
  const { Hostel } = require('../models');
  const hostel = await Hostel.findByPk(req.body.hostel_id);
  if (!hostel) fail(404, 'Hostel not found');
  await hostel.update({ community_board: req.body.enabled === true });
  return success(res, { open: boardOpen(hostel) });
});

exports.createPost = guard(async (req, res) => {
  const { Hostel, CommunityPost } = require('../models');
  let hostelId = Number(req.body.hostel_id);
  if (req.user.role === 'tenant') {
    const tenant = (await require('../helpers/deskRecord').locateTenant(req.user.id))?.tenant;
    if (!tenant) fail(404, 'Tenant profile not found');
    hostelId = tenant.hostel_id;
  }
  const hostel = await Hostel.findByPk(hostelId);
  if (!hostel) fail(404, 'Hostel not found');
  if (!boardOpen(hostel)) fail(403, 'Community board is closed for this PG');
  const kind = req.body.kind === 'cab' ? 'cab' : 'lost';
  const body = String(req.body.body || '').trim().slice(0, 500);
  if (!body) fail(422, 'Post is empty');
  const row = await CommunityPost.create({ hostel_id: hostel.id, user_id: req.user.id, kind, body });
  return created(res, { id: row.id });
});

exports.listPosts = guard(async (req, res) => {
  const { CommunityPost } = require('../models');
  // Residents read the board of the PG they live in, whatever PG the request names.
  const hostelId = req.user.role === 'tenant'
    ? (await require('../helpers/deskRecord').locateTenant(req.user.id))?.tenant.hostel_id
    : req.query.hostelId;
  const rows = await CommunityPost.findAll({
    where: { hostel_id: Number(hostelId) || 0, hidden: false },
    order: [['id', 'DESC']],
  });
  return success(res, rows.map((row) => ({
    id: row.id, kind: row.kind, body: row.body, user_id: row.user_id, reported: row.reported,
  })));
});

exports.reportPost = guard(async (req, res) => {
  const { CommunityPost } = require('../models');
  const row = await CommunityPost.findByPk(req.params.id);
  if (!row) fail(404, 'Post not found');
  await row.update({ reported: true });
  return success(res, { reported: true });
});

exports.hidePost = guard(async (req, res) => {
  const { CommunityPost } = require('../models');
  const row = await CommunityPost.findByPk(req.params.id);
  if (!row) fail(404, 'Post not found');
  await row.update({ hidden: true });
  return success(res, { hidden: true });
});
