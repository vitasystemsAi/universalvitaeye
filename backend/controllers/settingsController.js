const { Setting, Notification, User, SupervisorHostel } = require('../models');
const { success, error } = require('../utils/response');
const { passwordFields } = require('../helpers/password');
const { managesUser } = require('../helpers/recordAccess');
const { getPagination } = require('../utils/pagination');
const { paginated } = require('../utils/response');

exports.getSettings = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.group) where.group = req.query.group;
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    else where.hostel_id = null;

    const settings = await Setting.findAll({ where });
    const settingsMap = settings.reduce((acc, s) => {
      if (!acc[s.group]) acc[s.group] = {};
      acc[s.group][s.key] = s.value;
      return acc;
    }, {});
    const { isConfigured: smsConfigured } = require('../services/smsService');
    const config = require('../config');
    settingsMap.delivery = {
      smtp_configured: Boolean(config.smtp.host),
      sms_available: smsConfigured(),
    };
    return success(res, settingsMap);
  } catch (err) {
    next(err);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    const { group, settings, hostelId } = req.body;
    for (const [key, value] of Object.entries(settings)) {
      await Setting.upsert({
        hostel_id: hostelId || null,
        group,
        key,
        value: typeof value === 'object' ? JSON.stringify(value) : String(value),
        type: typeof value === 'boolean' ? 'boolean' : typeof value === 'number' ? 'number' : 'string',
      });
    }
    return success(res, null, 'Settings updated');
  } catch (err) {
    next(err);
  }
};

exports.getNotifications = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const where = { user_id: req.user.id };
    if (req.query.unreadOnly === 'true') where.is_read = false;

    const { count, rows } = await Notification.findAndCountAll({
      where,
      order: [['created_at', 'DESC']],
      limit,
      offset,
    });
    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};

exports.markNotificationRead = async (req, res, next) => {
  try {
    await Notification.update(
      { is_read: true, read_at: new Date() },
      { where: { id: req.params.id, user_id: req.user.id } }
    );
    return success(res, null, 'Marked as read');
  } catch (err) {
    next(err);
  }
};

exports.markAllRead = async (req, res, next) => {
  try {
    await Notification.update(
      { is_read: true, read_at: new Date() },
      { where: { user_id: req.user.id, is_read: false } }
    );
    return success(res, null, 'All marked as read');
  } catch (err) {
    next(err);
  }
};

exports.sendTestReminder = async (req, res, next) => {
  try {
    const { sendTestRentReminder } = require('../services/notifyService');
    const result = await sendTestRentReminder(req.user);
    return success(res, result, 'Test rent reminder added to your notifications');
  } catch (err) {
    next(err);
  }
};

exports.listSupervisors = async (req, res, next) => {
  try {
    const { Hostel } = require('../models');
    const where = { role: 'supervisor' };
    const rows = await User.findAll({
      where,
      attributes: ['id', 'email', 'first_name', 'last_name', 'phone', 'is_active', 'is_locked'],
      order: [['first_name', 'ASC'], ['id', 'ASC']],
    });
    const links = await SupervisorHostel.findAll({
      include: [{ model: Hostel, as: 'hostel', attributes: ['id', 'name', 'code'] }],
    });
    const bySupervisor = new Map();
    links.forEach((link) => {
      const list = bySupervisor.get(link.supervisor_id) || [];
      if (link.hostel) list.push({ id: link.hostel.id, name: link.hostel.name, code: link.hostel.code });
      bySupervisor.set(link.supervisor_id, list);
    });
    let items = rows.map((row) => ({
      id: row.id,
      email: row.email,
      name: `${row.first_name || ''} ${row.last_name || ''}`.trim(),
      phone: row.phone,
      is_locked: row.is_locked,
      hostels: bySupervisor.get(row.id) || [],
    }));
    if (req.user.role === 'owner') {
      const owned = await Hostel.findAll({ where: { owner_id: req.user.id }, attributes: ['id'] });
      const ownedIds = new Set(owned.map((row) => row.id));
      items = items.filter((row) => row.hostels.some((hostel) => ownedIds.has(hostel.id)));
    }
    return success(res, items);
  } catch (err) {
    next(err);
  }
};

exports.updateSupervisorHostels = async (req, res, next) => {
  try {
    const supervisor = await User.findByPk(req.params.id);
    if (!supervisor || supervisor.role !== 'supervisor') {
      return error(res, 'Supervisor not found', 404);
    }
    let ownedIds = null;
    const hostelIds = Array.isArray(req.body?.hostelIds)
      ? [...new Set(req.body.hostelIds.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0))]
      : [];
    if (req.user.role === 'owner') {
      const { Hostel } = require('../models');
      const owned = await Hostel.findAll({ where: { owner_id: req.user.id }, attributes: ['id'] });
      ownedIds = new Set(owned.map((row) => row.id));
      const links = await SupervisorHostel.findAll({ where: { supervisor_id: supervisor.id }, attributes: ['hostel_id'] });
      if (!links.some((link) => ownedIds.has(link.hostel_id))) return error(res, 'Supervisor not found', 404);
      if (hostelIds.some((id) => !ownedIds.has(id))) {
        return error(res, 'You can assign only your own PGs', 403);
      }
    }
    // An owner changes only their own PGs. Work the supervisor does for another owner stays.
    await SupervisorHostel.destroy({ where: { supervisor_id: supervisor.id, ...(ownedIds ? { hostel_id: [...ownedIds] } : {}) } });
    if (hostelIds.length) {
      await SupervisorHostel.bulkCreate(
        hostelIds.map((hostel_id) => ({ supervisor_id: supervisor.id, hostel_id }))
      );
    }
    return success(res, { id: supervisor.id, hostelIds }, 'Supervisor hostels updated');
  } catch (err) {
    next(err);
  }
};

exports.createSupervisor = async (req, res, next) => {
  try {
    const { email, password, first_name, last_name, phone, hostelIds } = req.body;
    const existing = await User.findOne({ where: { email } });
    if (existing) return error(res, 'Email already exists', 409);

    const user = await User.create({
      email,
      ...(await passwordFields(password)),
      first_name,
      last_name,
      phone,
      role: 'supervisor',
    });

    if (hostelIds?.length) {
      await SupervisorHostel.bulkCreate(
        hostelIds.map((hostel_id) => ({ supervisor_id: user.id, hostel_id }))
      );
    }

    const safe = user.toJSON();
    delete safe.password;
    return success(res, safe, 'Supervisor created', 201);
  } catch (err) {
    next(err);
  }
};

exports.lockUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user || !(await managesUser(req, user))) return error(res, 'User not found', 404);
    await user.update({ is_locked: req.body.is_locked });
    const safe = user.toJSON();
    delete safe.password;
    return success(res, safe, user.is_locked ? 'Account locked' : 'Account unlocked');
  } catch (err) {
    next(err);
  }
};

exports.resetUserPassword = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user || !(await managesUser(req, user))) return error(res, 'User not found', 404);
    if (String(req.body.newPassword || '').length < 8) return error(res, 'Password must be at least 8 characters', 422);
    await user.update({
      ...(await passwordFields(req.body.newPassword)),
      password_changed_at: new Date(),
    });
    return success(res, null, 'Password reset successfully');
  } catch (err) {
    next(err);
  }
};
