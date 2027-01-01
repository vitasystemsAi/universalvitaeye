/** Popup messages the super admin shows to people after they sign in: input rules and lookups. */
const { Op } = require('sequelize');

const ROLES = ['owner', 'supervisor', 'staff', 'tenant', 'seeker'];
const CHOICES = {
  effect: ['confetti', 'fireworks', 'lanterns', 'petals', 'colours', 'balloons', 'snow', 'sparkle', 'none'],
  entrance: ['pop', 'zoom', 'drop', 'rise', 'flip'],
  textEffect: ['bounce', 'reveal', 'shimmer', 'glow', 'none'],
  imageEffect: ['float', 'zoom', 'shine', 'none'],
  layout: ['card', 'poster'],
};
const COLORS = ['from', 'to', 'accent'];
const MAX_IMAGE_CHARS = 700000;
/** More than this in a row after one sign-in would only get in the way. */
const MAX_PER_LOGIN = 3;

const SIGNATURES = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.subarray(0, 4).toString('hex') === '89504e47',
  gif: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  webp: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

const fail = (message, statusCode = 422) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
};

/** Only real pictures, and never SVG, because these are shown to every client. */
const isPopupImage = (value) => {
  const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(value));
  return Boolean(match && SIGNATURES[match[1]](Buffer.from(match[2].slice(0, 32), 'base64')));
};

/** A page inside the app ("/rent") or a secure website. */
const isPopupLink = (value) => {
  if (/^\/(?![/\\])\S*$/.test(value)) return true;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/** xss-clean turns "<" into "&lt;" on the way in. The popup prints plain text, so put it back. */
const text = (value, max, label) => {
  const clean = String(value ?? '').replace(/&lt;/g, '<').trim();
  if (clean.length > max) fail(`${label} can be ${max} characters at most`);
  return clean;
};

const moment = (value, label) => {
  if (value == null || value === '') return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail(`${label} is not a valid date`);
  return date;
};

const readDesign = (input) => {
  const design = {};
  COLORS.forEach((key) => {
    if (!/^#[0-9a-f]{6}$/i.test(input?.[key])) fail('Choose all three colours');
    design[key] = input[key];
  });
  Object.entries(CHOICES).forEach(([key, allowed]) => {
    if (!allowed.includes(input[key])) fail(`Choose a valid ${key}`);
    design[key] = input[key];
  });
  if (!/^[a-z_]{1,24}$/.test(input.art)) fail('Choose a template');
  design.art = input.art;
  return design;
};

/** Turns a request body into table columns. Throws a 422 that names what to fix. */
const readPopup = (body = {}) => {
  const title = text(body.title, 120, 'The title');
  if (!title) fail('Write a title');
  if (!/^[a-z_]{1,32}$/.test(body.template)) fail('Choose a template');

  const roles = [...new Set(Array.isArray(body.roles) ? body.roles : [])];
  if (!roles.length) fail('Choose who sees the message');
  if (roles.some((role) => !ROLES.includes(role))) fail('Choose a valid group of people');
  let hostelIds = null;
  if (body.hostelIds != null) {
    hostelIds = [...new Set((Array.isArray(body.hostelIds) ? body.hostelIds : []).map(Number))];
    if (!hostelIds.length || hostelIds.some((id) => !Number.isInteger(id) || id < 1)) fail('Choose at least one PG');
  }

  const buttonUrl = text(body.buttonUrl, 500, 'The link');
  if (buttonUrl && !isPopupLink(buttonUrl)) fail('Start the link with https:// or with / for a page in this app');
  if (!['once', 'every_login'].includes(body.frequency)) fail('Choose how often it shows');
  const timesPerDay = body.timesPerDay ?? null;
  if (timesPerDay !== null && !(Number.isInteger(timesPerDay) && timesPerDay >= 1 && timesPerDay <= 20)) fail('Use 1 to 20 times a day');
  const startsAt = moment(body.startsAt, 'The start');
  const endsAt = moment(body.endsAt, 'The end');
  if (startsAt && endsAt && endsAt <= startsAt) fail('The end must be after the start');

  const values = {
    title,
    message: text(body.message, 1000, 'The message') || null,
    template: body.template,
    design: readDesign(body.design),
    button_label: text(body.buttonLabel, 40, 'The button text') || null,
    button_url: buttonUrl || null,
    roles,
    hostel_ids: hostelIds,
    frequency: body.frequency,
    times_per_day: timesPerDay,
    is_active: body.isActive === true,
    starts_at: startsAt,
    ends_at: endsAt,
  };
  // Left out = keep the stored picture. null = remove it.
  if (body.image === null) values.image = null;
  else if (body.image !== undefined) {
    if (String(body.image).length > MAX_IMAGE_CHARS) fail('That picture is too large');
    if (!isPopupImage(body.image)) fail('Use a JPG, PNG, WebP or GIF picture');
    values.image = body.image;
  }
  return values;
};

/** MariaDB hands JSON columns back as text. */
const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);

const forClient = (row) => ({
  id: row.id,
  title: row.title,
  message: row.message || '',
  template: row.template,
  design: json(row.design),
  buttonLabel: row.button_label || '',
  buttonUrl: row.button_url,
  frequency: row.frequency,
  timesPerDay: row.times_per_day ?? null,
  version: row.version,
  hasImage: Boolean(Number(row.get('has_image'))),
});

const forAdmin = (row) => ({
  ...forClient(row),
  roles: json(row.roles),
  hostelIds: json(row.hostel_ids),
  isActive: Boolean(row.is_active),
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  createdAt: row.created_at,
});

const showingNow = (now = new Date()) => ({
  is_active: true,
  [Op.and]: [
    { [Op.or]: [{ starts_at: null }, { starts_at: { [Op.lte]: now } }] },
    { [Op.or]: [{ ends_at: null }, { ends_at: { [Op.gt]: now } }] },
  ],
});

/** `hostelIds` is a function because most messages go to every PG and never need the lookup. */
const reaching = async (rows, role, hostelIds) => {
  let mine;
  const found = [];
  for (const row of rows) {
    if (!json(row.roles).includes(role)) continue;
    const only = json(row.hostel_ids);
    if (only) {
      mine = mine || (await hostelIds()).map(Number);
      if (!only.some((id) => mine.includes(Number(id)))) continue;
    }
    found.push(row);
  }
  return found;
};

module.exports = {
  MAX_PER_LOGIN, fail, forAdmin, forClient, isPopupImage, isPopupLink, reaching, readPopup, showingNow,
};
