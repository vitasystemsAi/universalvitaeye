/**
 * Rules shared by every way a stay ends or restarts: the Vacate button, the automatic vacate
 * on the notice date, deleting from the archive, and Rejoin.
 */
const { Op } = require('sequelize');
const dayjs = require('dayjs');
const { UNPAID_STATUSES, round2 } = require('./rentCollect');
const { generateForDatabase } = require('./rentCycle');

const INACTIVE_STATUSES = ['inactive', 'moved_out'];
const STAY_ACTIONS = ['TENANT_VACATE', 'TENANT_AUTO_VACATE', 'TENANT_REJOIN'];
const WAIVE_REASONS = {
  left_without_info: 'Left without information',
  no_need_to_collect: 'No need of collecting rent',
  others: 'Other',
};

const isoDate = (value) => {
  const text = String(value || '').slice(0, 10);
  const parsed = dayjs(text);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && parsed.isValid() && parsed.format('YYYY-MM-DD') === text ? text : null;
};
const showDate = (value) => dayjs(value).format('DD/MM/YYYY');

const balanceOf = (invoice) => Math.max(0, round2(Number(invoice.total_amount) - Number(invoice.paid_amount)));

const openInvoices = async (db, tenantId, transaction) => (await db.RentPayment.findAll({
  where: { tenant_id: tenantId, status: { [Op.in]: UNPAID_STATUSES } },
  order: [['due_date', 'ASC'], ['id', 'ASC']],
  transaction,
})).filter((invoice) => balanceOf(invoice) > 0);

/** Give up what is still owed. Money already received stays on its invoice, with the reason beside it. */
const waiveInvoices = async (invoices, { reason, transaction }) => {
  let waived = 0;
  for (const invoice of invoices) {
    const balance = balanceOf(invoice);
    const paid = round2(invoice.paid_amount);
    const line = `[${dayjs().format('DD MMM YYYY')}] Waived ₹${balance.toFixed(2)}: ${reason}`;
    await invoice.update({
      notes: [invoice.notes, line].filter(Boolean).join('\n'),
      ...(paid > 0
        ? { status: 'paid', total_amount: paid, discount_amount: round2(Number(invoice.discount_amount) + balance) }
        : { status: 'cancelled' }),
    }, { transaction });
    waived = round2(waived + balance);
  }
  return waived;
};

/** Deposit money really in hand. Imported stays may carry it as advance instead of deposit. */
const depositHeld = (tenant, open = []) => {
  if (tenant.deposit_balance != null) return round2(tenant.deposit_balance);
  const agreed = Number(tenant.deposit_amount) || Number(tenant.advance_amount) || 0;
  // Registration money goes to rent first, so an unpaid balance is unpaid deposit up to its size.
  const unpaid = open.reduce((sum, row) => sum + Math.min(Number(row.deposit_amount) || 0, balanceOf(row)), 0);
  return Math.max(0, round2(agreed - unpaid));
};

const refundPatch = (tenant, returned) => {
  const less = (value) => Math.max(0, round2((Number(value) || 0) - returned));
  return {
    deposit_amount: less(tenant.deposit_amount),
    advance_amount: less(tenant.advance_amount),
    ...(tenant.deposit_balance != null ? { deposit_balance: less(tenant.deposit_balance) } : {}),
  };
};

/** Free the bed and archive the tenant. */
const endStay = async (db, tenant, { moveOutDate, patch = {}, transaction }) => {
  const { bed_id: bedId, room_id: roomId } = tenant;
  const bed = bedId ? await db.Bed.findByPk(bedId, { transaction }) : null;
  if (bed) await bed.update({ status: 'vacant' }, { transaction });
  await db.BedAssignment.update(
    { status: 'vacated', vacated_at: new Date() },
    { where: { tenant_id: tenant.id, status: 'active' }, transaction },
  );
  await tenant.update({ ...patch, status: 'inactive', move_out_date: moveOutDate, bed_id: null, room_id: null }, { transaction });
  if (roomId) {
    const total = await db.Bed.count({ where: { room_id: roomId }, transaction });
    const vacant = await db.Bed.count({ where: { room_id: roomId, status: 'vacant' }, transaction });
    if (total > 0 && vacant === total) await db.Room.update({ status: 'vacant' }, { where: { id: roomId }, transaction });
  }
  return bed;
};

/** After the archive is saved: close the login, remove the face and take the person off the gate. */
const closeAccess = async (db, tenant, reason) => {
  if (tenant.user_id) {
    const otherActive = await db.Tenant.count({ where: { user_id: tenant.user_id, status: 'active' } });
    if (otherActive === 0) {
      await require('../models').User.update({ is_active: false }, { where: { id: tenant.user_id, role: 'tenant' } });
    }
  }
  require('./vitaEyePrivacy').revokeStayForPerson({
    hostelId: tenant.hostel_id, personType: 'resident', personId: tenant.id, reason,
  }).catch(() => {});
  require('./gateSync').syncPerson(tenant.hostel_id, 'resident', tenant.id).catch(() => {});
  require('./vitaEyeOutbox').emitTenantEvent(tenant.hostel_id, tenant.id, 'tenant.inactive').catch(() => {});
};

/** The last bed this person had, and every bed that is free now. */
const bedChoices = async (db, tenant) => {
  const last = await db.BedAssignment.findOne({
    where: { tenant_id: tenant.id, status: { [Op.in]: ['vacated', 'transferred'] } },
    order: [['vacated_at', 'DESC'], ['id', 'DESC']],
  });
  const beds = await db.Bed.findAll({
    where: { status: 'vacant' },
    include: [{ model: db.Room, as: 'room', required: true, where: { hostel_id: tenant.hostel_id } }],
  });
  const taken = new Set((await db.Tenant.findAll({
    where: { bed_id: { [Op.in]: beds.map((bed) => bed.id).concat([0]) }, status: { [Op.notIn]: INACTIVE_STATUSES } },
    attributes: ['bed_id'],
  })).map((row) => Number(row.bed_id)));
  const { compareRoomNumbers } = require('./roomSort');
  const vacant = beds
    .filter((bed) => bed.room.is_active !== false && !taken.has(Number(bed.id)))
    .map((bed) => ({
      id: bed.id, bed_number: bed.bed_number, room_id: bed.room_id, room_number: bed.room.room_number, floor: bed.room.floor,
    }))
    .sort((a, b) => compareRoomNumbers(a.room_number, b.room_number) || compareRoomNumbers(a.bed_number, b.bed_number));
  return { vacant, last_bed_id: vacant.find((bed) => Number(bed.id) === Number(last?.bed_id))?.id || null };
};

/**
 * Rent already billed past the rejoin date (a short gap, or a vacate made by mistake) carries on as before,
 * and this returns the date it is billed up to. Null means a new billing cycle starts on the rejoin date.
 */
const billedUntil = async (db, tenant, transaction) => {
  if (!tenant.next_rent_due_date) return null;
  const lastCycle = dayjs(tenant.next_rent_due_date).subtract(1, 'month').format('YYYY-MM');
  const billed = await db.RentPayment.count({
    where: {
      tenant_id: tenant.id,
      month_year: lastCycle,
      status: { [Op.ne]: 'cancelled' },
      [Op.or]: [{ notes: null }, { notes: { [Op.and]: [{ [Op.notLike]: 'extra_charge%' }, { [Op.notLike]: 'Old due%' }] } }],
    },
    transaction,
  });
  return billed ? tenant.next_rent_due_date : null;
};

const restartStay = async (ctx, tenant, { bedId, date, userId, transaction }) => {
  const db = ctx.models;
  const until = await billedUntil(db, tenant, transaction);
  const continues = Boolean(until && until > date);
  const maxBio = tenant.bio_id ? null : await db.Tenant.max('bio_id', { where: { hostel_id: tenant.hostel_id }, transaction });
  const bed = await require('./occupancyService').occupyBed({
    ctx, bed: { id: bedId }, tenant, userId, transaction, notes: 'Rejoined from archive',
  });
  await tenant.update({
    bio_id: tenant.bio_id || (Number(maxBio) || 0) + 1,
    move_out_date: null,
    ...(continues ? {} : { move_in_date: date, rent_due_day: dayjs(date).date(), next_rent_due_date: date }),
  }, { transaction });
  return { bed, continues };
};

const raiseRent = (db, tenantId) => generateForDatabase(db, dayjs(), { id: tenantId });

const usesFaceGate = async (hostelId) => (await require('../models').GateDevice.count({ where: { hostel_id: hostelId } })) > 0;

/** Resident ids repeat across branch databases, so each entry carries its PG. */
const stayEvents = async (hostelId, tenantId) => {
  const { AuditLog, User } = require('../models');
  const rows = await AuditLog.findAll({
    where: { entity_type: 'tenant', entity_id: tenantId, action: { [Op.in]: STAY_ACTIONS } },
    order: [['id', 'DESC']],
    limit: 100,
  });
  const read = (value) => (typeof value === 'string' ? JSON.parse(value) : value) || {};
  const mine = rows.map((row) => ({ row, info: read(row.new_values) }))
    .filter(({ info }) => Number(info.hostel_id) === Number(hostelId)).slice(0, 20);
  const users = await User.findAll({
    where: { id: mine.map(({ row }) => row.user_id).filter(Boolean) },
    attributes: ['id', 'first_name', 'last_name'],
  });
  const names = new Map(users.map((user) => [Number(user.id), [user.first_name, user.last_name].filter(Boolean).join(' ')]));
  return mine.map(({ row, info }) => ({
    id: row.id,
    kind: row.action === 'TENANT_REJOIN' ? 'rejoined' : 'vacated',
    at: row.createdAt,
    by: row.action === 'TENANT_AUTO_VACATE' ? 'Automatic, on the vacate date' : (names.get(Number(row.user_id)) || 'Unknown'),
    date: info.date || null,
    place: info.place || null,
    waived: info.waived || 0,
    waive_reason: info.waive_reason || null,
    deposit_returned: info.deposit_returned || 0,
  }));
};

const placeOf = async (db, tenant, transaction) => {
  const room = tenant.room_id ? await db.Room.findByPk(tenant.room_id, { transaction }) : null;
  const bed = tenant.bed_id ? await db.Bed.findByPk(tenant.bed_id, { transaction }) : null;
  return [room && `Room ${room.room_number}`, bed && `Bed ${bed.bed_number}`].filter(Boolean).join(', ') || null;
};

module.exports = {
  INACTIVE_STATUSES,
  WAIVE_REASONS,
  isoDate,
  showDate,
  balanceOf,
  openInvoices,
  waiveInvoices,
  depositHeld,
  refundPatch,
  endStay,
  closeAccess,
  bedChoices,
  billedUntil,
  restartStay,
  raiseRent,
  usesFaceGate,
  stayEvents,
  placeOf,
};
