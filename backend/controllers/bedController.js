const { Bed, BedAssignment, Room, Tenant, User } = require('../models');
const { success, paginated } = require('../utils/response');
const { getPagination } = require('../utils/pagination');

exports.getByRoom = async (req, res, next) => {
  try {
    const beds = await Bed.findAll({
      where: { room_id: req.params.roomId },
      include: [
        { model: Room, as: 'room', attributes: ['id', 'room_number'] },
        { model: Tenant, as: 'currentTenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }] },
      ],
    });
    return success(res, beds);
  } catch (err) {
    next(err);
  }
};

exports.getHistory = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const { count, rows } = await BedAssignment.findAndCountAll({
      where: { bed_id: req.params.id },
      include: [{ model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }] }],
      order: [['assigned_at', 'DESC']],
      limit,
      offset,
    });
    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};
