/**
 * Housekeeping, attendance selfie, roster, mess, meters, water, laundry, room QR,
 * move inspection, notice period.
 * shortcut: checklist photos are stored paths, not verified images.
 * shortcut: no face match on the selfie; geo uses a 200m circle around the hostel pin.
 * shortcut: room QR is a signed token, not a printable PDF sheet.
 * An approved notice sets the vacate date. The bed is freed on that date by autoVacateService.
 */
const crypto = require('crypto');
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { success, created, error } = require('../utils/response');
const rentLines = require('../services/rentLines');
const depositLedger = require('../services/depositLedger');
const deskRecord = require('../helpers/deskRecord');
const { notifyManagers, notifyTenant } = require('../services/deskNotify');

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
  const onDuty = roster.length
    ? await Staff.findAll({ where: { id: { [Op.in]: roster.map((duty) => duty.staff_id) } }, attributes: ['id', 'user_id'] })
    : [];
  const userOf = new Map(onDuty.map((staff) => [Number(staff.id), staff.user_id]));
  const notices = roster.filter((duty) => userOf.has(Number(duty.staff_id))).map((duty) => ({
    user_id: userOf.get(Number(duty.staff_id)),
    title: 'Shift handover',
    message: note,
    type: 'info',
  }));
  if (notices.length) await Notification.bulkCreate(notices, { validate: true });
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

const isoDay = (value) => {
  const day = dayjs(String(value || ''));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) || !day.isValid()) fail(422, 'Enter a valid date');
  return day.format('YYYY-MM-DD');
};
const today = () => require('../services/gateSync').indiaDate();

const openInvoicesOf = (db, tenantIds) => db.RentPayment.findAll({
  where: { tenant_id: { [Op.in]: tenantIds }, status: { [Op.in]: ['pending', 'partial', 'overdue'] } },
});

const noticeMoney = async (db, tenant) => moneyOf(tenant, await openInvoicesOf(db, [tenant.id]));

const moneyOf = (tenant, invoices) => {
  const outstanding = round2(invoices.reduce((sum, inv) => (
    sum + Number(inv.total_amount) - Number(inv.paid_amount || 0)
  ), 0));
  const credit = depositLedger.heldOf(tenant);
  return { outstanding, deposit_credit: credit, final_due: round2(Math.max(0, outstanding - credit)) };
};

const noticeDay = (hostel) => {
  const notice = require('../services/noticePeriod').noticePeriodOf(hostel);
  return { label: notice.label, date: dayjs(today()).add(notice.amount, notice.unit).format('YYYY-MM-DD') };
};

exports.requestNotice = guard(async (req, res) => {
  const { NoticeRequest } = require('../models');
  const { tenant, ctx } = await deskRecord.requireTenant(req.user.id);
  if (tenant.status !== 'active') fail(422, 'Only current tenants can ask to vacate');
  if (tenant.move_out_date) fail(422, `Your vacate date is already ${dayjs(tenant.move_out_date).format('DD/MM/YYYY')}. Ask the PG to change it.`);
  const mine = { hostel_id: ctx.hostel.id, tenant_id: tenant.id };
  if (await NoticeRequest.findOne({ where: { ...mine, status: 'pending' } })) fail(422, 'A notice request is already pending');
  const lastDay = req.body?.last_day ? isoDay(req.body.last_day) : null;
  if (lastDay && lastDay < today()) fail(422, 'Choose today or a later date');
  const row = await NoticeRequest.create({ ...mine, last_day: lastDay });
  await notifyManagers(ctx.hostel.id, 'vacate_intimations', {
    title: 'A tenant wants to vacate',
    message: `${tenant.full_name || 'A tenant'} asked to leave${lastDay ? ` on ${dayjs(lastDay).format('DD/MM/YYYY')}` : ''}. Approve or reject.`,
    type: 'warning',
    data: { kind: 'vacate_request', notice_id: row.id },
  });
  return created(res, { id: row.id, status: 'pending', last_day: lastDay });
});

/** What the tenant sees on their home page: their latest request and the notice period. */
exports.myNotice = guard(async (req, res) => {
  const { NoticeRequest } = require('../models');
  const { tenant, ctx } = await deskRecord.requireTenant(req.user.id);
  const row = await NoticeRequest.findOne({ where: { hostel_id: ctx.hostel.id, tenant_id: tenant.id }, order: [['id', 'DESC']] });
  return success(res, {
    move_out_date: tenant.move_out_date || null,
    notice: noticeDay(ctx.hostel),
    request: row ? { id: row.id, status: row.status, last_day: row.last_day } : null,
  });
});

exports.listNotices = guard(async (req, res) => {
  const { NoticeRequest } = require('../models');
  await deskRecord.requireManager(req.user, 'vacate_intimations');
  const rows = [];
  const contexts = await deskRecord.contextsForRequest(req);
  const allPending = contexts.length
    ? await NoticeRequest.findAll({
      where: { hostel_id: { [Op.in]: contexts.map((ctx) => ctx.hostel.id) }, status: 'pending' },
      order: [['id', 'ASC']],
    })
    : [];
  const perPg = await require('../utils/mapLimit').mapLimit(contexts, async (ctx) => {
    const pending = allPending.filter((row) => Number(row.hostel_id) === Number(ctx.hostel.id));
    if (!pending.length) return { ctx, pending, tenants: [], invoices: [] };
    const ids = [...new Set(pending.map((row) => row.tenant_id))];
    const [tenants, invoices] = await Promise.all([
      ctx.models.Tenant.findAll({
        where: { id: { [Op.in]: ids }, hostel_id: ctx.hostel.id },
        include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number'], required: false }],
      }),
      openInvoicesOf(ctx.models, ids),
    ]);
    return { ctx, pending, tenants, invoices };
  });
  for (const { ctx, pending, tenants, invoices } of perPg) {
    for (const row of pending) {
      const tenant = tenants.find((item) => Number(item.id) === Number(row.tenant_id));
      if (!tenant || tenant.status !== 'active') continue;
      rows.push({
        id: row.id,
        hostel: { id: ctx.hostel.id, name: ctx.hostel.name },
        tenant: { id: tenant.id, full_name: tenant.full_name, room_number: tenant.room?.room_number || null },
        asked_on: row.created_at || row.createdAt,
        last_day: row.last_day,
        notice: noticeDay(ctx.hostel),
        ...moneyOf(tenant, invoices.filter((inv) => Number(inv.tenant_id) === Number(tenant.id))),
      });
    }
  }
  return success(res, rows);
});

const pendingNotice = async (req) => {
  await deskRecord.requireManager(req.user, 'vacate_intimations');
  const row = await require('../models').NoticeRequest.findByPk(req.params.id);
  const ctx = row && (await deskRecord.contextsForRequest(req)).find((item) => Number(item.hostel.id) === Number(row.hostel_id));
  if (!ctx) fail(404, 'Notice not found');
  if (row.status !== 'pending') fail(422, 'Notice is not pending');
  const tenant = await ctx.models.Tenant.findOne({ where: { id: row.tenant_id, hostel_id: ctx.hostel.id } });
  if (!tenant) fail(404, 'Tenant not found');
  return { row, ctx, tenant };
};

exports.approveNotice = guard(async (req, res) => {
  const { row, ctx, tenant } = await pendingNotice(req);
  if (tenant.status !== 'active') fail(422, 'This tenant has already left');
  const lastDay = req.body?.last_day ? isoDay(req.body.last_day) : (row.last_day || noticeDay(ctx.hostel).date);
  if (lastDay < today()) fail(422, 'The vacate date has passed. Choose today or a later date.');
  const money = await noticeMoney(ctx.models, tenant);
  await tenant.update({ move_out_date: lastDay });
  await row.update({ status: 'approved', last_day: lastDay, ...money });
  await notifyTenant(tenant, {
    title: 'Vacate request approved', message: `Your last day is ${dayjs(lastDay).format('DD/MM/YYYY')}.${money.outstanding > 0 ? ` Please clear ₹${money.outstanding} before you leave.` : ''}`, type: 'info', data: { kind: 'vacate_approved', notice_id: row.id },
  });
  return success(res, { last_day: lastDay, ...money });
});

exports.rejectNotice = guard(async (req, res) => {
  const { row, tenant } = await pendingNotice(req);
  await row.update({ status: 'rejected' });
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  await notifyTenant(tenant, {
    title: 'Vacate request not approved', message: reason || 'Please speak to the PG office.', type: 'warning', data: { kind: 'vacate_rejected', notice_id: row.id },
  });
  return success(res, { id: row.id, status: 'rejected' }, 'Request rejected');
});
