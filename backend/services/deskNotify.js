/** In-app messages about tickets, guests and notices. A failed message never stops the work itself. */
const { Op } = require('sequelize');
const logger = require('../config/logger');

const push = async (userIds, { title, message, type = 'info', data = {} }, { onceHours = 0 } = {}) => {
  const { Notification } = require('../models');
  const ids = [...new Set(userIds.map(Number).filter(Boolean))];
  let told = new Set();
  if (onceHours && ids.length) {
    const since = new Date(Date.now() - onceHours * 3600 * 1000);
    try {
      const sent = await Notification.findAll({
        where: { user_id: { [Op.in]: ids }, title, message, created_at: { [Op.gte]: since } },
        attributes: ['user_id'],
        raw: true,
      });
      told = new Set(sent.map((row) => Number(row.user_id)));
    } catch (err) {
      logger.warn(`Message skipped: ${err.message}`);
      return;
    }
  }
  for (const userId of ids) {
    if (told.has(userId)) continue;
    try {
      await Notification.create({ user_id: userId, title: String(title).slice(0, 255), message, type, channel: 'in_app', data });
    } catch (err) {
      logger.warn(`Message to user ${userId} skipped: ${err.message}`);
    }
  }
};

/** Owner, supervisors, and staff who were granted the page. */
const managerIds = async (hostelId, pageKey) => {
  const { Hostel, SupervisorHostel, Staff } = require('../models');
  const hostel = await Hostel.findByPk(hostelId, { attributes: ['id', 'owner_id'] });
  const supervisors = await SupervisorHostel.findAll({ where: { hostel_id: hostelId }, attributes: ['supervisor_id'] });
  const staff = await Staff.findAll({ where: { hostel_id: hostelId, status: 'active', user_id: { [Op.ne]: null } }, attributes: ['user_id', 'allowed_pages'] });
  return [
    hostel?.owner_id,
    ...supervisors.map((row) => row.supervisor_id),
    ...staff.filter((row) => Array.isArray(row.allowed_pages) && row.allowed_pages.includes(pageKey)).map((row) => row.user_id),
  ].filter(Boolean);
};

const notifyManagers = async (hostelId, pageKey, note, { except, ...options } = {}) => {
  try {
    const ids = await managerIds(hostelId, pageKey);
    await push(ids.filter((id) => Number(id) !== Number(except)), { ...note, data: { ...note.data, hostel_id: hostelId } }, options);
  } catch (err) {
    logger.warn(`Owner message skipped: ${err.message}`);
  }
};

const notifyTenant = (tenant, note) => push([tenant?.user_id], { ...note, data: { ...note.data, hostel_id: tenant?.hostel_id } });

module.exports = { push, notifyManagers, notifyTenant };
