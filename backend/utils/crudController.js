const { enforceHostel, guardHostelRecord, assertHostelAccess } = require('../helpers/hostelAccess');
const { error: errorResponse } = require('../utils/response');

const hostelScoped = (Model) => Boolean(Model.rawAttributes?.hostel_id);

const createCrudController = (Model, options = {}) => {
  const {
    includes = [],
    searchFields = [],
    defaultSort = 'created_at',
    sortFields = ['created_at'],
    beforeCreate,
    beforeUpdate,
    filterBuilder,
  } = options;

  return {
    getAll: async (req, res, next) => {
      try {
        const { getPagination, getSort, buildSearchWhere } = require('../utils/pagination');
        const { paginated } = require('../utils/response');
        const { page, limit, offset } = getPagination(req.query);
        const where = filterBuilder ? filterBuilder(req) : {};
        if (hostelScoped(Model)) {
          const scoped = await enforceHostel(req, res, where);
          if (!scoped) return undefined;
        }
        if (req.query.search && searchFields.length) {
          Object.assign(where, buildSearchWhere(req.query.search, searchFields));
        }
        const { count, rows } = await Model.findAndCountAll({
          where,
          include: includes,
          order: getSort(req.query, sortFields, defaultSort),
          limit,
          offset,
        });
        return paginated(res, rows, { page, limit, total: count });
      } catch (err) {
        next(err);
      }
    },

    getById: async (req, res, next) => {
      try {
        const { success, error } = require('../utils/response');
        const record = await Model.findByPk(req.params.id, { include: includes });
        if (hostelScoped(Model)) {
          const guard = await guardHostelRecord(req, record, Model.name);
          if (!guard.ok) return error(res, guard.message, guard.status);
        } else if (!record) return error(res, `${Model.name} not found`, 404);
        return success(res, record);
      } catch (err) {
        next(err);
      }
    },

    create: async (req, res, next) => {
      try {
        const { created, error } = require('../utils/response');
        const data = beforeCreate ? await beforeCreate(req) : req.body;
        if (hostelScoped(Model) && req.user?.role !== 'tenant') {
          const access = await assertHostelAccess(req.user, data.hostel_id);
          if (!access.ok) return errorResponse(res, access.message, access.status);
          data.hostel_id = access.hostel.id;
        }
        const record = await Model.create(data);
        return created(res, record);
      } catch (err) {
        next(err);
      }
    },

    update: async (req, res, next) => {
      try {
        const { success, error } = require('../utils/response');
        const record = await Model.findByPk(req.params.id);
        if (hostelScoped(Model)) {
          const guard = await guardHostelRecord(req, record, Model.name);
          if (!guard.ok) return error(res, guard.message, guard.status);
          if (req.body.hostel_id && Number(req.body.hostel_id) !== Number(record.hostel_id)) {
            return error(res, 'This record stays in its own hostel.', 400);
          }
        } else if (!record) return error(res, `${Model.name} not found`, 404);
        const data = beforeUpdate ? await beforeUpdate(req, record) : req.body;
        await record.update(data);
        return success(res, record, 'Updated successfully');
      } catch (err) {
        next(err);
      }
    },

    remove: async (req, res, next) => {
      try {
        const { success, error } = require('../utils/response');
        const record = await Model.findByPk(req.params.id);
        if (hostelScoped(Model)) {
          const guard = await guardHostelRecord(req, record, Model.name);
          if (!guard.ok) return error(res, guard.message, guard.status);
        } else if (!record) return error(res, `${Model.name} not found`, 404);
        await record.destroy();
        return success(res, null, 'Deleted successfully');
      } catch (err) {
        next(err);
      }
    },
  };
};

module.exports = createCrudController;
