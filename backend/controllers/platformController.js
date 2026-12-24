/**
 * BIC-096 pages, BIC-097 QA, BIC-098 duplicate bytes, BIC-099 referral credit,
 * BIC-100 unpublished leads, BIC-108 legal pages, BIC-109 data requests,
 * BIC-114 support, BIC-115 shot list.
 * shortcut: photo match is SHA-256 of the same bytes, not a perceptual hash.
 * shortcut: referral credit is a ledger row, not a bank payout.
 * shortcut: a deletion request is recorded; KYC files are not purged here.
 */
const crypto = require('crypto');
const { Op } = require('sequelize');
const { success, created, error } = require('../utils/response');

const CREDIT = 200;

const PAGES = {
  privacy: {
    title: 'Privacy policy',
    body: [
      'Vita Systems Pvt Ltd ("Vita Stay") runs this website and any Vita Stay app later offered on Google Play, the Apple App Store, or as a Windows or Mac download from this site. This policy says what we collect to run PG bookings and hostel operations. It is the text to paste into Play Console Data safety and Apple App Privacy. It is not a goods-and-services tax opinion.',
      'Account. Name, email, phone, and a password we store only as a hash. A one-time code is used to sign in a guest. If you tick remember-me, the sign-in token stays in this browser until you sign out. Otherwise it stays until you close the tab.',
      'Booking and stay. The PG, room, dates, price, and status of a request. Rent invoices, amounts paid, and a payment reference. Card or UPI details are handled by the payment gateway. We keep the order id, amount, and status, not the full card number.',
      'Identity documents. When a stay or a public listing needs KYC, we store PAN, and Aadhaar or a photo when you upload one. Owner listing checks can include PAN, GSTIN, a UPI id, and a cancelled-cheque image. These files are encrypted or access-limited. We do not sell them. A request to export or delete is recorded and kept open for review. Filing that request does not by itself erase the KYC file. The recorded retention window is 180 days.',
      'Photos and messages. Listing photos, gate-visitor photos, complaint photos, and move-out inspection photos. Support messages. Phone numbers typed into resident chat are stripped before the hostel sees the thread. WhatsApp is sent only if you opt in, and only for rent due and booking confirmed.',
      'Location. The PG address pin is the hostel\'s, not a live track of residents. A staff check-in can include a photo and a point used only to see that the person is at that PG. A commute search saves the office address you type, in this browser.',
      'Face stills at a gate (Vita Eye) are a separate policy at /legal/vita-eye. They are for that PG\'s gate, they are not sold, and they are not a platform-wide face graph.',
      'Notifications. If you allow them, we store a device token so a rent or booking notice can be delivered. No notice is sent for KYC, Aadhaar, or PAN text.',
      'We do not sell personal data. We do not use it for advertising, and we do not let other companies track you across their apps. A PG owner and their staff see the bookings, rent, and KYC for their own hostel. A payment gateway sees the payment it processes.',
      'Google Play, Apple, Microsoft, and a notarisation service receive whatever those companies require to host or check a download. A Play signing key, an Apple distribution certificate, a Windows Authenticode certificate, and Apple notarisation identify Vita Systems as the publisher of the file. They do not read your rent, KYC, photos, or location. Your store account, download history, and store payments follow that store\'s own privacy policy, not this one.',
      'For a store data-safety form, declare: name, email, and phone; payment amounts and references; photos you upload; government ID when KYC is required; an approximate location only for a staff check-in or a commute address you type; a device token only if you allow notifications. Mark the data as not sold and not used for tracking. Do not declare advertising identifiers. We do not collect those.',
      'You can ask for an export or a deletion from your signed-in account, or email support@vitastay.com. The PG owner remains responsible for records they must keep under their own rent agreement.',
    ].join('\n\n'),
  },
  terms: {
    title: 'Terms',
    body: [
      'Vita Systems Pvt Ltd provides Vita Stay, the software for searching PG rooms and for running a hostel. The PG owner is the landlord. A booking or a rent invoice is a contract with that owner, not with Google, Apple, or Microsoft.',
      'Listings, prices, house rules, and cancellation follow the page for that PG. Vita Stay shows the request and the payment status. Paying a booking does not by itself move you into the bed until the owner confirms, where the listing says confirmation is required.',
      'You must use your own phone and email. Do not upload another person\'s identity document, or a photo of a building you do not operate.',
      'If you install Vita Stay from Google Play or the Apple App Store, that store\'s terms cover the download and the store account. They do not replace these terms or the owner\'s rent terms. A Windows or Mac build is official only when it is the file offered on this website and it carries Vita Systems\' signature or notarisation. A copy from anywhere else is not our build.',
      'Signing certificates prove who published the file. They are not a licence for us to collect data beyond this product\'s privacy policy.',
      'We can suspend an account that is used to break a listing, to harass a resident, or to upload false KYC. Rent already paid is settled with the owner under the listing\'s cancellation terms.',
      'Questions: support@vitastay.com.',
    ].join('\n\n'),
  },
  cookies: {
    title: 'Cookie policy',
    body: [
      'Vita Stay uses a small set of cookies and browser storage to keep you signed in and to remember choices on this device. We do not use advertising cookies, and we do not let ad networks set cookies on this site.',
      'vitastay_at is a necessary cookie. It is httpOnly, sent only to this site, and it lasts about 16 minutes. It lets a signed-in person open a private upload such as a KYC file. In production it is sent only over HTTPS. Clearing it signs that file access out. You cannot turn this cookie off and stay signed in to private files.',
      'If you choose remember-me, this browser stores the sign-in token, refresh token, and account name in local storage. If you do not, those values stay in session storage and drop when the tab closes. A saved email is stored only when remember-me is on.',
      'Also on this device, and only if you use the feature: the light or dark theme, the listing language, and the office address you type for a commute search. A demo session, when you start one, stores a flag and demo names in local storage. None of these values are sold.',
      'Google Play, the Apple App Store, and a desktop signing check do not set these cookies. Those companies may set their own cookies on their own websites when you manage a developer account or a store listing. That is their cookie policy.',
      'You can delete site data in the browser settings. The necessary sign-in cookie and the remember-me token will be gone, and you will need to sign in again.',
    ].join('\n\n'),
  },
  cancellation: {
    title: 'Cancellation',
    body: 'A booking refund follows the published refund policy for that listing. Rent already collected is handled by the owner.',
  },
  'hostel-rules': {
    title: 'Hostel rules template',
    body: 'Quiet hours 10pm. Visitors sign out by 9pm. No smoking in rooms. Damage is deducted from the deposit after inspection.',
  },
  'photo-shot-list': {
    title: 'Photo shot list',
    body: 'Outside: gate, street, building. Inside: reception, mess, corridor. Each floor: one corridor photo. Each room: door, bed, bath. 360: one 2:1 panorama of the entrance. Do not upload photos from Google or another PG.',
  },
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

exports.page = guard(async (req, res) => {
  const slug = String(req.params.slug || '').toLowerCase();
  const { CmsPage } = require('../models');
  const row = await CmsPage.findOne({ where: { slug, published: true } });
  const built = PAGES[slug];
  if (!row && !built) fail(404, 'Page not found');
  return success(res, {
    slug,
    title: row ? row.title : built.title,
    body: row ? row.body : built.body,
  });
});

exports.savePage = guard(async (req, res) => {
  const slug = String(req.params.slug || '').toLowerCase();
  const title = String(req.body.title || '').trim().slice(0, 160);
  const body = String(req.body.body || '').trim();
  if (!title || !body) fail(422, 'Title and body are required');
  const { CmsPage } = require('../models');
  const [row] = await CmsPage.findOrCreate({ where: { slug }, defaults: { title, body, published: true } });
  await row.update({ title, body, published: req.body.published !== false });
  return success(res, { slug });
});

exports.listingQa = guard(async (req, res) => {
  const { Hostel } = require('../models');
  const rows = await Hostel.findAll({
    where: {
      [Op.or]: [
        { listing_published: false },
        { media_override_reason: { [Op.ne]: null } },
      ],
    },
    attributes: ['id', 'name', 'code', 'listing_published', 'media_override_reason', 'status'],
    limit: 100,
  });
  const { visibleOverrideReason } = require('../helpers/displayCopy');
  return success(res, rows.map((row) => {
    const json = row.toJSON();
    json.media_override_reason = visibleOverrideReason(json.media_override_reason);
    return json;
  }));
});

exports.onboardingLeads = guard(async (req, res) => {
  const { Hostel } = require('../models');
  const rows = await Hostel.findAll({
    where: { listing_published: false, status: 'active' },
    attributes: ['id', 'name', 'code', 'owner_id'],
    limit: 100,
  });
  return success(res, rows);
});

exports.recordHash = guard(async (req, res) => {
  const sha = String(req.body.sha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha)) fail(422, 'sha256 must be 64 hex characters');
  const { MediaHash } = require('../models');
  const others = await MediaHash.findAll({ where: { sha256: sha, hostel_id: { [Op.ne]: Number(req.body.hostel_id) } } });
  await MediaHash.create({ hostel_id: Number(req.body.hostel_id), sha256: sha });
  return created(res, { duplicate: others.length > 0, matches: others.map((row) => row.hostel_id) });
});

exports.hashBuffer = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

exports.createReferral = guard(async (req, res) => {
  const { ReferralCode } = require('../models');
  const existing = await ReferralCode.findOne({ where: { user_id: req.user.id } });
  if (existing) return success(res, { code: existing.code });
  const code = `VS${req.user.id}${Date.now().toString(36)}`.slice(0, 16).toUpperCase();
  const row = await ReferralCode.create({ user_id: req.user.id, code });
  return created(res, { code: row.code });
});

exports.redeemReferral = guard(async (req, res) => {
  const { ReferralCode, ReferralCredit } = require('../models');
  const code = await ReferralCode.findOne({ where: { code: String(req.body.code || '').toUpperCase() } });
  if (!code) fail(404, 'Code not found');
  if (code.user_id === req.user.id) fail(422, 'You cannot redeem your own code');
  const again = await ReferralCredit.findOne({ where: { user_id: req.user.id, source_user_id: code.user_id } });
  if (again) fail(422, 'That code is already used');
  await ReferralCredit.create({ user_id: req.user.id, source_user_id: code.user_id, amount: CREDIT });
  await ReferralCredit.create({ user_id: code.user_id, source_user_id: req.user.id, amount: CREDIT });
  return created(res, { amount: CREDIT });
});

exports.dataRequest = guard(async (req, res) => {
  const kind = req.body.kind === 'export' ? 'export' : 'delete';
  const { DataRequest } = require('../models');
  const row = await DataRequest.create({ user_id: req.user.id, kind });
  return created(res, { id: row.id, status: 'open', retention_days: 180 });
});

exports.dataRequestQueue = guard(async (req, res) => {
  const { DataRequest } = require('../models');
  const rows = await DataRequest.findAll({ where: { status: 'open' }, limit: 100 });
  return success(res, rows);
});

exports.openTicket = guard(async (req, res) => {
  const subject = String(req.body.subject || '').trim().slice(0, 160);
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!subject || !body) fail(422, 'Subject and body are required');
  const { SupportTicket } = require('../models');
  const row = await SupportTicket.create({ user_id: req.user.id, subject, body });
  return created(res, { id: row.id, status: 'open' });
});

exports.replyTicket = guard(async (req, res) => {
  const { SupportTicket } = require('../models');
  const row = await SupportTicket.findByPk(req.params.id);
  if (!row) fail(404, 'Ticket not found');
  const reply = String(req.body.reply || '').trim().slice(0, 2000);
  if (!reply) fail(422, 'Reply is required');
  await row.update({ reply, status: 'answered' });
  return success(res, { status: 'answered' });
});
