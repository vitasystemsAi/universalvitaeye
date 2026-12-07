const dayjs = require('dayjs');
const { Op } = require('sequelize');
const logger = require('../config/logger');

let timer = null;

/**
 * Automatically moves active tenants with approved vacate notices whose last_day
 * has arrived (or passed) to inactive/archive status and revokes their face data.
 */
async function runAutoVacate() {
  const models = require('../models');
  const {
    NoticeRequest, Tenant, Bed, BedAssignment, Room, User, sequelize,
  } = models;
  if (!NoticeRequest || !Tenant) return 0;

  const today = dayjs().format('YYYY-MM-DD');
  const dueNotices = await NoticeRequest.findAll({
    where: {
      status: 'approved',
      last_day: { [Op.lte]: today },
    },
  });

  const expiredDailyTenants = await Tenant.findAll({
    where: {
      status: 'active',
      move_out_date: { [Op.lte]: today },
    },
  });

  const targets = [
    ...dueNotices.map((n) => ({ tenantId: n.tenant_id, moveOutDate: n.last_day || today, reason: 'notice_vacated' })),
    ...expiredDailyTenants.map((t) => ({ tenantId: t.id, moveOutDate: t.move_out_date || today, reason: 'daily_stay_expired' })),
  ];

  let vacatedCount = 0;
  for (const item of targets) {
    const tenant = await Tenant.findByPk(item.tenantId);
    if (!tenant || tenant.status !== 'active') continue;

    let t = null;
    try {
      t = await sequelize.transaction();
      const bedId = tenant.bed_id;
      const roomId = tenant.room_id;

      if (bedId) {
        await Bed.update({ status: 'vacant' }, { where: { id: bedId }, transaction: t });
        await BedAssignment.update(
          { status: 'vacated', vacated_at: new Date() },
          { where: { tenant_id: tenant.id, status: 'active' }, transaction: t },
        );
      }

      await tenant.update({
        status: 'inactive',
        move_out_date: item.moveOutDate,
        bed_id: null,
        room_id: null,
      }, { transaction: t });

      if (roomId) {
        const totalBeds = await Bed.count({ where: { room_id: roomId }, transaction: t });
        const vacantBeds = await Bed.count({ where: { room_id: roomId, status: 'vacant' }, transaction: t });
        if (totalBeds > 0 && vacantBeds === totalBeds) {
          await Room.update({ status: 'vacant' }, { where: { id: roomId }, transaction: t });
        }
      }

      await t.commit();
      t = null;

      if (tenant.user_id) {
        const otherActive = await Tenant.count({
          where: { user_id: tenant.user_id, status: 'active' },
        });
        if (otherActive === 0) {
          await User.update({ role: 'seeker', is_active: true }, { where: { id: tenant.user_id, role: 'tenant' } });
        }
      }

      require('./vitaEyePrivacy').revokeStayForPerson({
        hostelId: tenant.hostel_id,
        personType: 'resident',
        personId: tenant.id,
        reason: item.reason,
      }).catch(() => {});
      require('./gateSync').syncPerson(tenant.hostel_id, 'resident', tenant.id).catch(() => {});

      vacatedCount += 1;
    } catch (err) {
      if (t) {
        try { await t.rollback(); } catch { /* ignore */ }
      }
      logger.warn(`[autoVacate] Failed for tenant ${item.tenantId}: ${err.message}`);
    }
  }

  if (vacatedCount > 0) {
    logger.info(`[autoVacate] Moved ${vacatedCount} tenant(s) to archive based on vacate notice date`);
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
