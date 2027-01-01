const { Bed, BedAssignment, Room, Tenant, User } = require('../models');
const { success, paginated } = require('../utils/response');
const { getPagination } = require('../utils/pagination');

exports.getByRoom = async (req, res, next) => {
  try {
    const { contextsFor } = require('../helpers/deskDb');
    const contexts = await contextsFor(req);
    const { mapLimit } = require('../utils/mapLimit');
    const found = await mapLimit(contexts, async (ctx) => {
      if (!ctx.models.Bed) return [];
      return ctx.models.Bed.findAll({
        where: { room_id: req.params.roomId },
        include: [
          { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
          { model: ctx.models.Tenant, as: 'currentTenant', attributes: ['id', 'full_name'], required: false },
        ],
      });
    });
    return success(res, found.find((beds) => beds.length) || []);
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
