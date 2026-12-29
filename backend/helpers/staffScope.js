const { Op } = require('sequelize');
const dayjs = require('dayjs');
const { Staff } = require('../models');
const { error } = require('../utils/response');

const getStaffProfile = async (userId) => Staff.findOne({ where: { user_id: userId } });

const assignmentIdsFor = async (userId) => {
  const staff = await getStaffProfile(userId);
  const ids = [Number(userId)];
  // Older jobs carry the staff number. Skip it when it is also a colleague's login number.
  if (staff && !(await Staff.count({ where: { hostel_id: staff.hostel_id, user_id: staff.id } }))) ids.push(Number(staff.id));
  return { staff, ids };
};

const staffName = (staff, user) => [staff?.first_name || user?.first_name, staff?.last_name || user?.last_name]
  .filter(Boolean).join(' ') || staff?.employee_id || 'Staff';

/** Who a job is given to. Jobs store the login number, or the staff number for staff with no login. */
const assigneesFor = async (hostelId) => {
  const { User, Hostel, SupervisorHostel } = require('../models');
  const team = await Staff.findAll({ where: { hostel_id: hostelId, status: 'active' }, order: [['id', 'ASC']] });
  const hostel = await Hostel.findByPk(hostelId, { attributes: ['id', 'owner_id'] });
  const supervisors = await SupervisorHostel.findAll({ where: { hostel_id: hostelId }, attributes: ['supervisor_id'] });
  const leads = [hostel?.owner_id, ...supervisors.map((row) => row.supervisor_id)].filter(Boolean).map(Number);
  const users = await User.findAll({
    where: { id: { [Op.in]: [...team.map((row) => row.user_id).filter(Boolean), ...leads, 0] } },
    attributes: ['id', 'first_name', 'last_name'],
  });
  const byId = new Map(users.map((user) => [Number(user.id), user]));
  const list = team.map((row) => ({
    value: Number(row.user_id || row.id),
    staff_id: Number(row.id),
    user_id: row.user_id ? Number(row.user_id) : null,
    name: staffName(row, byId.get(Number(row.user_id))),
    role: row.designation || row.staff_role,
  }));
  leads.filter((id) => !list.some((row) => row.user_id === id)).forEach((id) => list.push({
    value: id, staff_id: null, user_id: id, name: staffName(null, byId.get(id)), role: id === Number(hostel?.owner_id) ? 'owner' : 'supervisor',
  }));
  return list;
};

const pickAssignee = (list, value) => list.find((row) => row.user_id === Number(value))
  || list.find((row) => row.staff_id === Number(value)) || null;

const isAssignedToStaff = (assignedTo, ids) => ids.includes(Number(assignedTo));

const applyStaffJobScope = async (req, res, where = {}) => {
  if (req.user?.role !== 'staff') {
    return { where, staff: null, ids: [], forbidden: false };
  }
  const { staff, ids } = await assignmentIdsFor(req.user.id);
  if (!staff) {
    return {
      where,
      staff: null,
      ids,
      forbidden: true,
      response: error(res, 'Staff profile not found', 404),
    };
  }
  return {
    where: {
      ...where,
      assigned_to: { [Op.in]: ids },
      hostel_id: staff.hostel_id,
    },
    staff,
    ids,
    forbidden: false,
  };
};

const applyStaffHostelScope = async (req, res, where = {}) => {
  if (req.user?.role !== 'staff') {
    return { where, staff: null, forbidden: false };
  }
  const staff = await getStaffProfile(req.user.id);
  if (!staff) {
    return {
      where,
      staff: null,
      forbidden: true,
      response: error(res, 'Staff profile not found', 404),
    };
  }
  return {
    where: {
      [Op.and]: [
        where,
        { [Op.or]: [{ hostel_id: staff.hostel_id }, { hostel_id: { [Op.is]: null } }] },
      ],
    },
    staff,
    forbidden: false,
  };
};

const todayMaintenanceWhere = (today = dayjs().format('YYYY-MM-DD')) => ({
  status: { [Op.notIn]: ['completed', 'cancelled'] },
  [Op.or]: [
    { scheduled_date: today },
    { status: 'in_progress' },
    { scheduled_date: { [Op.is]: null }, status: { [Op.in]: ['pending', 'scheduled'] } },
  ],
});

module.exports = {
  getStaffProfile,
  assignmentIdsFor,
  isAssignedToStaff,
  assigneesFor,
  pickAssignee,
  applyStaffJobScope,
  applyStaffHostelScope,
  todayMaintenanceWhere,
};
