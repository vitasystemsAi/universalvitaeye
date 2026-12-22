/**
 * Housekeeping, attendance selfie, roster, mess, meters, water, laundry, room QR,
 * move inspection, notice period.
 * shortcut: checklist photos are stored paths, not verified images.
 * shortcut: no face match on the selfie; geo uses a 200m circle around the hostel pin.
 * shortcut: room QR is a signed token, not a printable PDF sheet.
 * shortcut: notice approval does not vacate the bed.
 */
const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { success, created, error } = require('../utils/response');
const rentLines = require('../services/rentLines');
const depositLedger = require('../services/depositLedger');

const PHOTO_TAGS = ['walls', 'mattress', 'bathroom'];
const RADIUS_M = 200;

const fail = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const qrSecret = () => process.env.JWT_SECRET || 'vitastay-dev';

const roomToken = (roomId) => {
  const body = Buffer.from(String(roomId)).toString('base64url');
  const sig = crypto.createHmac('sha256', qrSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
};

const roomIdFromToken = (token) => {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expect = crypto.createHmac('sha256', qrSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const id = Number(Buffer.from(body, 'base64url').toString());
  return Number.isInteger(id) && id > 0 ? id : null;
};

const metersBetween = (aLat, aLng, bLat, bLng) => {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

const addChargeLine = async (payment, category, label, amount) => {
  const existing = await rentLines.listFor(payment.id);
  const lines = existing.length ? existing : rentLines.defaultLinesForRent(payment.amount);
  lines.push({ category, label, amount: round2(amount), sort_order: lines.length });
  return rentLines.setLines(payment, lines);
};

const openInvoice = async (tenantId) => {
  const { RentPayment } = require('../models');
  return RentPayment.findOne({
    where: { tenant_id: tenantId, status: { [Op.in]: ['pending', 'partial', 'overdue'] } },
    order: [['id', 'DESC']],
  });
};

const guard = (fn) => async (req, res, next) => {
  try { await fn(req, res); }
  catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.saveChecklist = guard(async (req, res) => {
  const { Room, ChecklistRun } = require('../models');
  const room = await Room.findByPk(req.body.room_id);
  if (!room) fail(404, 'Room not found');
  const items = {
    bed: !!req.body.items?.bed,
    dustbin: !!req.body.items?.dustbin,
    bathroom: !!req.body.items?.bathroom,
  };
  const photo = String(req.body.photo_path || '').trim();
  const complete = items.bed && items.dustbin && items.bathroom && photo;
  const row = await ChecklistRun.create({
    hostel_id: room.hostel_id,
    room_id: room.id,
    kind: req.body.kind === 'weekly' ? 'weekly' : 'daily',
    run_date: req.body.run_date || dayjs().format('YYYY-MM-DD'),
    items,
    photo_path: photo || null,
    done_by: req.user.id,
  });
  await room.update({ cleaning_status: complete ? 'clean' : 'dirty' });
  return created(res, { id: row.id, cleaning_status: complete ? 'clean' : 'dirty' });
});

exports.missedRooms = guard(async (req, res) => {
  const { Room, ChecklistRun } = require('../models');
  const hostelId = Number(req.query.hostelId);
  const runDate = req.query.date || dayjs().format('YYYY-MM-DD');
  if (!hostelId) fail(422, 'hostelId is required');
  const rooms = await Room.findAll({ where: { hostel_id: hostelId } });
  const done = await ChecklistRun.findAll({ where: { hostel_id: hostelId, run_date: runDate } });
  const seen = new Set(done.map((row) => row.room_id));
  const missed = rooms.filter((room) => !seen.has(room.id)).map((room) => ({
    id: room.id,
    room_number: room.room_number,
  }));
  return success(res, { date: runDate, missed });
});

exports.selfieAttendance = guard(async (req, res) => {
  const { Staff, StaffAttendance, Hostel } = require('../models');
  const staff = await Staff.findByPk(req.body.staff_id);
  if (!staff) fail(404, 'Staff not found');
  const photo = String(req.body.photo_path || '').trim();
  if (!photo) fail(422, 'A selfie path is required');
  const hostel = await Hostel.findByPk(staff.hostel_id);
  const lat = req.body.latitude == null ? null : Number(req.body.latitude);
  const lng = req.body.longitude == null ? null : Number(req.body.longitude);
  let geo = 'unknown';
  if (hostel?.latitude != null && hostel?.longitude != null && lat != null && lng != null) {
    const dist = metersBetween(Number(hostel.latitude), Number(hostel.longitude), lat, lng);
    geo = dist <= RADIUS_M ? 'ok' : 'outside';
  }
  const date = req.body.date || dayjs().format('YYYY-MM-DD');
  const [row] = await StaffAttendance.findOrCreate({
    where: { staff_id: staff.id, date },
    defaults: { status: 'present', marked_by: req.user.id },
  });
  await row.update({ photo_path: photo, latitude: lat, longitude: lng, geo_flag: geo, marked_by: req.user.id });
  return success(res, { id: row.id, geo_flag: geo });
});

exports.saveRoster = guard(async (req, res) => {
  const { DutyRoster } = require('../models');
  const shift = req.body.shift === 'night' ? 'night' : 'morning';
  const row = await DutyRoster.create({
    hostel_id: Number(req.body.hostel_id),
    staff_id: Number(req.body.staff_id),
    shift,
    on_date: req.body.on_date,
    note: req.body.note ? String(req.body.note).slice(0, 500) : null,
  });
  return created(res, row);
});

exports.saveHandover = guard(async (req, res) => {
  const { HandoverNote, DutyRoster, Staff, Notification } = require('../models');
  const shift = req.body.shift === 'night' ? 'night' : 'morning';
  const note = String(req.body.note || '').trim().slice(0, 500);
  if (!note) fail(422, 'A handover note is required');
  const hostelId = Number(req.body.hostel_id);
  const row = await HandoverNote.create({
    hostel_id: hostelId, shift, note, created_by: req.user.id,
  });
  const nextShift = shift === 'morning' ? 'night' : 'morning';
  const today = dayjs().format('YYYY-MM-DD');
  const roster = await DutyRoster.findAll({ where: { hostel_id: hostelId, on_date: today, shift: nextShift } });
  for (const duty of roster) {
    const staff = await Staff.findByPk(duty.staff_id);
    if (!staff) continue;
    await Notification.create({
      user_id: staff.user_id,
      title: 'Shift handover',
      message: note,
      type: 'info',
    });
  }
  return created(res, { id: row.id, notified: roster.length });
});

exports.saveMenu = guard(async (req, res) => {
  const { MessMenu } = require('../models');
  const row = await MessMenu.create({
    hostel_id: Number(req.body.hostel_id),
    week_start: req.body.week_start,
    day_of_week: Number(req.body.day_of_week),
    meal: req.body.meal,
    title: String(req.body.title || '').slice(0, 160),
  });
  return created(res, row);
});

exports.skipMeal = guard(async (req, res) => {
  const { Tenant, MealSkip } = require('../models');
  const tenant = await Tenant.findOne({ where: { user_id: req.user.id } });
  if (!tenant) fail(404, 'Tenant profile not found');
  const skipDate = String(req.body.skip_date || '');
  const today = dayjs().format('YYYY-MM-DD');
  if (skipDate < today || (skipDate === today && dayjs().hour() >= 9)) {
    fail(422, 'Skip a meal before 9am on that day');
  }
  const meal = req.body.meal;
  const existing = await MealSkip.findOne({ where: { tenant_id: tenant.id, skip_date: skipDate, meal } });
  if (existing) fail(422, 'That meal is already skipped');
  const row = await MealSkip.create({
    tenant_id: tenant.id, hostel_id: tenant.hostel_id, skip_date: skipDate, meal,
  });
  return created(res, { id: row.id });
});

exports.extraPlate = guard(async (req, res) => {
  const amount = round2(req.body.amount);
  if (!(amount > 0)) fail(422, 'amount must be greater than 0');
  const payment = await openInvoice(Number(req.body.tenant_id));
  if (!payment) fail(422, 'No open invoice for that tenant');
  await addChargeLine(payment, 'food', 'Extra plate', amount);
  await payment.reload();
  return success(res, { invoice_id: payment.id, total_amount: Number(payment.total_amount) });
});

exports.saveMeter = guard(async (req, res) => {
  const { MeterReading } = require('../models');
  const previous = round2(req.body.previous_units);
  const current = round2(req.body.current_units);
  const rate = round2(req.body.rate);
  if (current < previous) fail(422, 'Current reading cannot be below the previous one');
  const amount = round2((current - previous) * rate);
  const row = await MeterReading.create({
    hostel_id: Number(req.body.hostel_id),
    room_id: req.body.room_id || null,
    reading_date: req.body.reading_date || dayjs().format('YYYY-MM-DD'),
    previous_units: previous,
    current_units: current,
    rate,
    amount,
    confirmed: false,
  });
  return created(res, { id: row.id, amount });
});

exports.confirmMeter = guard(async (req, res) => {
  const { MeterReading, Tenant } = require('../models');
  const row = await MeterReading.findByPk(req.params.id);
  if (!row) fail(404, 'Reading not found');
  if (row.confirmed) fail(422, 'Reading is already on the bills');
  const tenants = await Tenant.findAll({ where: { hostel_id: row.hostel_id, status: 'active' } });
  if (!tenants.length) fail(422, 'No active tenants to split');
  const share = round2(Number(row.amount) / tenants.length);
  let billed = 0;
  for (const tenant of tenants) {
    const payment = await openInvoice(tenant.id);
    if (!payment || !(share > 0)) continue;
    await addChargeLine(payment, 'electricity', 'Electricity share', share);
    billed += 1;
  }
  await row.update({ confirmed: true });
  return success(res, { share, billed });
});

exports.saveWater = guard(async (req, res) => {
  const { WaterLog, Expense } = require('../models');
  const cost = round2(req.body.cost);
  let expenseId = null;
  if (cost > 0) {
    const expense = await Expense.create({
      hostel_id: Number(req.body.hostel_id),
      category: 'water',
      amount: cost,
      description: `${req.body.kind || 'tanker'} ${req.body.quantity || ''}`.trim(),
      expense_date: req.body.logged_on || dayjs().format('YYYY-MM-DD'),
      created_by: req.user.id,
      status: 'approved',
    });
    expenseId = expense.id;
  }
  const row = await WaterLog.create({
    hostel_id: Number(req.body.hostel_id),
    kind: req.body.kind === 'borewell' ? 'borewell' : 'tanker',
    quantity: round2(req.body.quantity),
    cost,
    logged_on: req.body.logged_on || dayjs().format('YYYY-MM-DD'),
    note: req.body.note || null,
    expense_id: expenseId,
  });
  return created(res, { id: row.id, expense_id: expenseId });
});

exports.giveLaundry = guard(async (req, res) => {
  const { LaundryBundle } = require('../models');
  const row = await LaundryBundle.create({
    hostel_id: Number(req.body.hostel_id),
    tenant_id: Number(req.body.tenant_id),
    given_on: req.body.given_on || dayjs().format('YYYY-MM-DD'),
    item_count: Number(req.body.item_count) || 1,
    extra_charge: round2(req.body.extra_charge),
  });
  return created(res, { id: row.id });
});

exports.returnLaundry = guard(async (req, res) => {
  const { LaundryBundle } = require('../models');
  const row = await LaundryBundle.findByPk(req.params.id);
  if (!row) fail(404, 'Bundle not found');
  if (row.returned_on) fail(422, 'Bundle is already returned');
  await row.update({ returned_on: dayjs().format('YYYY-MM-DD') });
  return success(res, { id: row.id, returned_on: row.returned_on, extra_charge: Number(row.extra_charge) });
});

exports.roomQr = guard(async (req, res) => {
  const { Room } = require('../models');
  const room = await Room.findByPk(req.params.id);
  if (!room) fail(404, 'Room not found');
  return success(res, { token: roomToken(room.id), room_id: room.id });
});

exports.scanRoom = guard(async (req, res) => {
  const { Room } = require('../models');
  const id = roomIdFromToken(req.params.token);
  if (!id) fail(422, 'QR token is invalid');
  const room = await Room.findByPk(id);
  if (!room) fail(404, 'Room not found');
  return success(res, { room_id: room.id, room_number: room.room_number, hostel_id: room.hostel_id });
});

exports.saveInspection = guard(async (req, res) => {
  const { Tenant, MoveInspection } = require('../models');
  const tenant = await Tenant.findByPk(req.body.tenant_id);
  if (!tenant) fail(404, 'Tenant not found');
  const photos = Array.isArray(req.body.photos) ? req.body.photos.map(String) : [];
  if (!PHOTO_TAGS.every((tag) => photos.includes(tag))) {
    fail(422, 'Photos must cover walls, mattress, and bathroom');
  }
  if (!req.body.signed) fail(422, 'Tenant and staff must sign');
  const kind = req.body.kind === 'out' ? 'out' : 'in';
  const damage = round2(req.body.damage_amount);
  const row = await MoveInspection.create({
    hostel_id: tenant.hostel_id,
    tenant_id: tenant.id,
    kind,
    photos,
    damage_amount: damage,
    signed: true,
  });
  if (kind === 'out' && damage > 0) {
    await depositLedger.post({
      tenant, user: req.user, body: { kind: 'deduct', amount: damage, note: 'Move-out damage' },
    });
  }
  return created(res, { id: row.id });
});

exports.requestNotice = guard(async (req, res) => {
  const { Tenant, NoticeRequest } = require('../models');
  const tenant = await Tenant.findOne({ where: { user_id: req.user.id } });
  if (!tenant) fail(404, 'Tenant profile not found');
  const open = await NoticeRequest.findOne({ where: { tenant_id: tenant.id, status: 'pending' } });
  if (open) fail(422, 'A notice request is already pending');
  const row = await NoticeRequest.create({ hostel_id: tenant.hostel_id, tenant_id: tenant.id });
  return created(res, { id: row.id, status: 'pending' });
});

exports.approveNotice = guard(async (req, res) => {
  const { NoticeRequest, Hostel, RentPayment } = require('../models');
  const row = await NoticeRequest.findByPk(req.params.id);
  if (!row || row.status !== 'pending') fail(422, 'Notice is not pending');
  const hostel = await Hostel.findByPk(row.hostel_id);
  const notice = require('../services/noticePeriod').noticePeriodOf(hostel);
  const invoices = await RentPayment.findAll({
    where: { tenant_id: row.tenant_id, status: { [Op.in]: ['pending', 'partial', 'overdue'] } },
  });
  const outstanding = round2(invoices.reduce((sum, inv) => (
    sum + Number(inv.total_amount) - Number(inv.paid_amount || 0)
  ), 0));
  const tenant = await require('../models').Tenant.findByPk(row.tenant_id);
  const credit = depositLedger.heldOf(tenant);
  const finalDue = round2(Math.max(0, outstanding - credit));
  await row.update({
    status: 'approved',
    last_day: dayjs().add(notice.amount, notice.unit).format('YYYY-MM-DD'),
    outstanding,
    deposit_credit: credit,
    final_due: finalDue,
  });
  return success(res, {
    last_day: row.last_day,
    outstanding,
    deposit_credit: credit,
    final_due: finalDue,
  });
});
