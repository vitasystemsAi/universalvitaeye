/**
 * BIC-037 opt-in roommate match inside one hostel.
 * shortcut: score is exact prefs, not a learned ranking.
 */
const { success, error } = require('../utils/response');

const SHIFTS = new Set(['day', 'night', 'any']);
const FOODS = new Set(['veg', 'egg', 'nonveg', 'any']);
const GUESTS = new Set(['rare', 'sometimes', 'often']);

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

const same = (a, b) => a === 'any' || b === 'any' || a === b;

const scorePair = (mine, theirs) => {
  let score = 0;
  if (same(mine.shift, theirs.shift)) score += 1;
  if (same(mine.food, theirs.food)) score += 1;
  if (mine.guests === theirs.guests) score += 1;
  if (Math.abs(Number(mine.cleanliness) - Number(theirs.cleanliness)) <= 1) score += 1;
  return score;
};

const hostelFor = async (req) => {
  const { Hostel } = require('../models');
  if (req.user.role === 'tenant') {
    const tenant = (await require('../helpers/deskRecord').locateTenant(req.user.id))?.tenant;
    if (!tenant) fail(404, 'Tenant profile not found');
    return Hostel.findByPk(tenant.hostel_id);
  }
  const hostel = await Hostel.findByPk(req.body.hostel_id || req.query.hostelId);
  if (!hostel) fail(422, 'hostel_id is required');
  return hostel;
};

exports.saveProfile = guard(async (req, res) => {
  const hostel = await hostelFor(req);
  const shift = SHIFTS.has(req.body.shift) ? req.body.shift : 'any';
  const food = FOODS.has(req.body.food) ? req.body.food : 'any';
  const guests = GUESTS.has(req.body.guests) ? req.body.guests : 'sometimes';
  const cleanliness = Math.min(5, Math.max(1, Number(req.body.cleanliness) || 3));
  const { RoommateProfile } = require('../models');
  const [row] = await RoommateProfile.findOrCreate({
    where: { user_id: req.user.id },
    defaults: { hostel_id: hostel.id },
  });
  await row.update({
    hostel_id: hostel.id,
    shift,
    food,
    guests,
    cleanliness,
    student: req.body.student === true,
    opt_in: req.body.opt_in === true,
  });
  return success(res, { opt_in: row.opt_in });
});

exports.matches = guard(async (req, res) => {
  const { RoommateProfile, User, Hostel } = require('../models');
  const mine = await RoommateProfile.findOne({ where: { user_id: req.user.id } });
  if (!mine || !mine.opt_in) fail(422, 'Opt in before matching');
  const hostel = await Hostel.findByPk(mine.hostel_id);
  const rows = await RoommateProfile.findAll({
    where: { hostel_id: mine.hostel_id, opt_in: true },
  });
  const people = [];
  const users = rows.length
    ? await User.findAll({ where: { id: rows.map((row) => row.user_id) }, attributes: ['id', 'first_name'] })
    : [];
  const userById = new Map(users.map((user) => [Number(user.id), user]));
  for (const row of rows) {
    if (row.user_id === req.user.id) continue;
    if (hostel?.student_only && (!mine.student || !row.student)) continue;
    const user = userById.get(Number(row.user_id));
    people.push({
      first_name: user?.first_name || 'Resident',
      shift: row.shift,
      food: row.food,
      cleanliness: row.cleanliness,
      guests: row.guests,
      score: scorePair(mine, row),
    });
  }
  people.sort((a, b) => b.score - a.score);
  return success(res, people);
});

exports.setStudentOnly = guard(async (req, res) => {
  const { Hostel } = require('../models');
  const hostel = await Hostel.findByPk(req.body.hostel_id);
  if (!hostel) fail(404, 'Hostel not found');
  if (req.user.role === 'owner' && Number(hostel.owner_id) !== Number(req.user.id)) fail(403, 'Forbidden');
  await hostel.update({ student_only: req.body.student_only === true });
  return success(res, { student_only: hostel.student_only });
});
