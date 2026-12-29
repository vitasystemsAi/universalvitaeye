const dayjs = require('dayjs');
const { Op } = require('sequelize');
const logger = require('../config/logger');
const stay = require('./tenantStay');
const { createAuditLog } = require('../helpers/audit');

let timer = null;

const NOTICE_TITLE = 'Vacate date reached with rent unpaid';

/** Tell the owner and the PG's supervisors once for each vacate date. */
const alertUnpaid = async (hostel, tenant, owed) => {
  const { Notification, SupervisorHostel } = require('../models');
  const supervisors = await SupervisorHostel.findAll({ where: { hostel_id: hostel.id }, attributes: ['supervisor_id'] });
  const people = [...new Set([hostel.owner_id, ...supervisors.map((row) => row.supervisor_id)].filter(Boolean).map(Number))];
  const data = { kind: 'vacate_blocked', hostel_id: hostel.id, tenant_id: tenant.id, move_out_date: tenant.move_out_date };
  for (const userId of people) {
    const sent = await Notification.findAll({ where: { user_id: userId, title: NOTICE_TITLE }, order: [['id', 'DESC']], limit: 500 });
    const already = sent.some((row) => {
      const old = (typeof row.data === 'string' ? JSON.parse(row.data) : row.data) || {};
      return ['hostel_id', 'tenant_id', 'move_out_date'].every((key) => String(old[key]) === String(data[key]));
    });
    if (already) continue;
    await Notification.create({
      user_id: userId,
      title: NOTICE_TITLE,
      message: `${tenant.full_name || `Tenant #${tenant.id}`} at ${hostel.name} was due to leave on ${stay.showDate(tenant.move_out_date)} but owes ₹${owed}. They stay active until you collect or waive the rent and press Vacate.`,
      type: 'warning',
      channel: 'in_app',
      data,
    });
  }
};

const vacateOne = async (db, hostel, tenant, moveOutDate) => {
  let t = null;
  try {
    t = await db.sequelize.transaction();
    const locked = await db.Tenant.findByPk(tenant.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!locked || locked.status !== 'active') {
      await t.rollback();
      return false;
    }
    const open = await stay.openInvoices(db, locked.id, t);
    // Rent is raised two days early, so a bill for the month after they leave may already exist.
    const notNeeded = open.filter((row) => row.due_date > moveOutDate && !(Number(row.paid_amount) > 0));
    const owed = open.filter((row) => !notNeeded.includes(row)).reduce((sum, row) => sum + stay.balanceOf(row), 0);
    if (owed > 0) {
      await t.rollback();
      t = null;
      await alertUnpaid(hostel, locked, Math.round(owed * 100) / 100);
      return false;
    }
    await stay.waiveInvoices(notNeeded, { reason: `Left on ${stay.showDate(moveOutDate)}, before this rent was due`, transaction: t });
    const place = await stay.placeOf(db, locked, t);
    await stay.endStay(db, locked, { moveOutDate, transaction: t });
    await t.commit();
    t = null;

    await stay.closeAccess(db, locked, 'notice_vacated');
    await createAuditLog({
      userId: null,
      action: 'TENANT_AUTO_VACATE',
      entityType: 'tenant',
      entityId: locked.id,
      oldValues: { status: 'active' },
      newValues: { hostel_id: locked.hostel_id, status: 'inactive', date: moveOutDate, place },
    });
    return true;
  } catch (err) {
    if (t) {
      try { await t.rollback(); } catch { /* ignore */ }
    }
    logger.warn(`[autoVacate] Failed for tenant ${tenant.id}: ${err.message}`);
    return false;
  }
};

/**
 * On the vacate date, move the tenant out of every PG database, free the bed,
 * turn off the tenant login, and remove the face from the reader.
 * A tenant who still owes rent stays active, and the owner is told.
 */
async function runAutoVacate() {
  const { Hostel } = require('../models');
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const today = dayjs().format('YYYY-MM-DD');
  const hostels = await Hostel.findAll({ attributes: ['id', 'name', 'database_name', 'status', 'owner_id'] });
  let vacatedCount = 0;

  for (const hostel of hostels) {
    if (hostel.status === 'pending_approval') continue;
    let ctx;
    try {
      ctx = await getModelsForHostel(hostel);
    } catch (err) {
      logger.warn(`[autoVacate] ${hostel.name} skipped: ${err.message}`);
      continue;
    }
    if (!ctx.models?.Tenant) continue;
    const where = {
      status: 'active',
      move_out_date: { [Op.ne]: null, [Op.lte]: today },
    };
    if (!ctx.isolated) where.hostel_id = hostel.id;
    const due = await ctx.models.Tenant.findAll({ where });
    for (const tenant of due) {
      const done = await vacateOne(ctx.models, hostel, tenant, tenant.move_out_date || today);
      if (done) vacatedCount += 1;
    }
  }

  if (vacatedCount > 0) {
    logger.info(`[autoVacate] Moved ${vacatedCount} tenant(s) out on their vacate date`);
  }
  return vacatedCount;
}

function startAutoVacateSchedule() {
  if (timer) return;
  setTimeout(() => {
    runAutoVacate().catch((err) => logger.warn(`[autoVacate] Initial run failed: ${err.message}`));
  }, 10000);
  timer = setInterval(() => {
    runAutoVacate().catch((err) => logger.warn(`[autoVacate] Scheduled run failed: ${err.message}`));
  }, 60 * 60 * 1000);
}

module.exports = { runAutoVacate, startAutoVacateSchedule };
