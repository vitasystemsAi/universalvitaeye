const dayjs = require('dayjs');
const { Op } = require('sequelize');
const logger = require('../config/logger');

let timer = null;

const vacateOne = async (db, tenant, moveOutDate) => {
  const { User } = require('../models');
  let t = null;
  try {
    t = await db.sequelize.transaction();
    const locked = await db.Tenant.findByPk(tenant.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!locked || locked.status !== 'active') {
      await t.rollback();
      return false;
    }
    const bedId = locked.bed_id;
    const roomId = locked.room_id;
    if (bedId) {
      await db.Bed.update({ status: 'vacant' }, { where: { id: bedId }, transaction: t });
      if (db.BedAssignment) {
        await db.BedAssignment.update(
          { status: 'vacated', vacated_at: new Date() },
          { where: { tenant_id: locked.id, status: 'active' }, transaction: t },
        );
      }
    }
    await locked.update({
      status: 'inactive',
      move_out_date: moveOutDate,
      bed_id: null,
      room_id: null,
    }, { transaction: t });
    if (roomId) {
      const totalBeds = await db.Bed.count({ where: { room_id: roomId }, transaction: t });
      const vacantBeds = await db.Bed.count({ where: { room_id: roomId, status: 'vacant' }, transaction: t });
      if (totalBeds > 0 && vacantBeds === totalBeds) {
        await db.Room.update({ status: 'vacant' }, { where: { id: roomId }, transaction: t });
      }
    }
    await t.commit();
    t = null;

    if (locked.user_id) {
      const otherActive = await db.Tenant.count({
        where: { user_id: locked.user_id, status: 'active' },
      });
      if (otherActive === 0) {
        await User.update({ is_active: false }, { where: { id: locked.user_id, role: 'tenant' } });
      }
    }
    require('./vitaEyePrivacy').revokeStayForPerson({
      hostelId: locked.hostel_id,
      personType: 'resident',
      personId: locked.id,
      reason: 'notice_vacated',
    }).catch(() => {});
    require('./gateSync').syncPerson(locked.hostel_id, 'resident', locked.id).catch(() => {});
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
 */
async function runAutoVacate() {
  const { Hostel } = require('../models');
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const today = dayjs().format('YYYY-MM-DD');
  const hostels = await Hostel.findAll({ attributes: ['id', 'name', 'database_name', 'status'] });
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
      const done = await vacateOne(ctx.models, tenant, tenant.move_out_date || today);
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
