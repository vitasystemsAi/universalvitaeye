const { Visitor, Tenant, Hostel, Room, User } = require('../models');
const createCrudController = require('../utils/crudController');
const { success } = require('../utils/response');

const base = createCrudController(Visitor, {
  includes: [
    { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }] },
    { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
    { model: Room, as: 'room', attributes: ['id', 'room_number'] },
  ],
  searchFields: ['name', 'phone', 'purpose'],
  filterBuilder: (req) => {
    const where = {};
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.status) where.status = req.query.status;
    if (req.query.tenantId) where.tenant_id = req.query.tenantId;
    // Tenant can only see their own visitors — enforced async in getAll override below
    return where;
  },
  beforeCreate: async (req) => ({
    ...req.body,
    created_by: req.user.id,
    photo: req.file ? `/uploads/visitors/${req.file.filename}` : null,
  }),
});

const { applyTenantScope, assertTenantOwnsRecord, getTenantProfile } = require('../helpers/tenantScope');
const { getPagination, getSort, buildSearchWhere } = require('../utils/pagination');
const { paginated, error } = require('../utils/response');

exports.getAll = async (req, res, next) => {
  try {
    const { liveHostelsFor, listPlain } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listPlain(scope, req.query, 'visitors', ['name', 'phone', 'purpose']);
      return paginated(res, listed.rows, listed);
    }

    const { listAcross, pageRows } = require('../helpers/deskDb');
    const listed = await listAcross(req, 'Visitor', async (ctx) => {
      const where = {};
      if (req.query.status) where.status = req.query.status;
      if (req.query.tenantId) where.tenant_id = req.query.tenantId;
      if (req.user.role === 'tenant') {
        const profile = await getTenantProfile(req.user.id);
        where.tenant_id = profile?.id || 0;
      }
      if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['name', 'phone', 'purpose']));
      return {
        where,
        include: [
          { model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name', 'phone'], required: false },
          { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
          { model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false },
        ],
        order: getSort(req.query, ['created_at']),
      };
    });
    const page = pageRows(listed, req.query);
    return paginated(res, page.rows, page);

    const { page, limit, offset } = getPagination(req.query);
    let where = {};
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.status) where.status = req.query.status;
    if (req.query.tenantId) where.tenant_id = req.query.tenantId;
    if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['name', 'phone', 'purpose']));

    const scoped = await applyTenantScope(req, res, where);
    if (scoped.forbidden) return scoped.response;
    where = await require('../helpers/hostelAccess').applyHostelScope(req, scoped.where);

    const { count, rows } = await Visitor.findAndCountAll({
      where,
      include: [
        { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }] },
        { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
        { model: Room, as: 'room', attributes: ['id', 'room_number'] },
      ],
      order: getSort(req.query, ['created_at']),
      limit,
      offset,
    });
    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const record = await Visitor.findByPk(req.params.id, {
      include: [
        { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name'] }] },
        { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
        { model: Room, as: 'room', attributes: ['id', 'room_number'] },
      ],
    });
    if (!record) return error(res, 'Visitor not found', 404);
    const ownership = await assertTenantOwnsRecord(req, res, record.tenant_id);
    if (ownership.forbidden) return ownership.response;
    return success(res, record);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const { created } = require('../utils/response');
    const gateFlag = ['true', '1', 'yes'].includes(String(req.body.gate_entry || req.query.gate || '').toLowerCase());
    const staffGate = req.user.role === 'staff';
    const gateMode = req.user.role !== 'tenant' && (gateFlag || staffGate || Boolean(req.file && req.body.tenant_id));

    // Gate staff path: photo + OTP to tenant → pending until verify (BIC-046)
    if (gateMode) {
      const visitorGate = require('../services/visitorGate');
      const photoPath = req.file ? `/uploads/visitors/${req.file.filename}` : null;
      const result = await visitorGate.createGateVisitor({
        actor: req.user,
        body: req.body,
        photoPath,
      });
      return created(res, result, result.message);
    }

    let tenantId = req.body.tenant_id;
    let hostelId = req.body.hostel_id ? Number(req.body.hostel_id) : null;
    let roomId = req.body.room_id || null;
    if (req.user.role === 'tenant') {
      const tenant = await getTenantProfile(req.user.id);
      if (!tenant) return error(res, 'Tenant profile not found', 404);
      tenantId = tenant.id;
      hostelId = tenant.hostel_id;
      roomId = tenant.room_id || roomId;
    }
    if (!hostelId && tenantId) {
      const tenant = await Tenant.findByPk(tenantId);
      if (tenant) {
        hostelId = tenant.hostel_id;
        roomId = roomId || tenant.room_id || null;
      }
    }
    if (!hostelId) return error(res, 'hostel_id is required', 422);
    const body = { ...req.body };
    if (!body.name && body.visitor_name) body.name = body.visitor_name;
    if (!body.phone && body.visitor_phone) body.phone = body.visitor_phone;
    const phoneProblem = require('../utils/phone').phoneError(body.phone, 'Phone');
    if (phoneProblem) return error(res, phoneProblem, 400);
    if (!body.id_proof_type && body.visitor_id_type) body.id_proof_type = body.visitor_id_type;
    if (!body.id_proof_number && body.visitor_id_number) body.id_proof_number = body.visitor_id_number;
    delete body.otp_hash;
    delete body.gate_entry;
    delete body.debug_otp;
    const desk = await require('../helpers/deskDb').modelsForHostel(hostelId);
    const VisitorModel = desk.models.Visitor || Visitor;
    const record = await VisitorModel.create({
      ...body,
      hostel_id: hostelId,
      room_id: roomId,
      tenant_id: tenantId,
      created_by: req.user.id,
      photo: req.file ? `/uploads/visitors/${req.file.filename}` : null,
      gate_entry: false,
    });
    return created(res, record);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.verifyOtp = async (req, res, next) => {
  try {
    const visitorGate = require('../services/visitorGate');
    const visitor = await visitorGate.verifyGateOtp({
      actor: req.user,
      visitorId: req.params.id,
      otp: req.body?.otp,
    });
    return success(res, visitor, 'Visitor checked in');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.resendOtp = async (req, res, next) => {
  try {
    const visitorGate = require('../services/visitorGate');
    const visitor = await visitorGate.resendGateOtp({
      actor: req.user,
      visitorId: req.params.id,
    });
    return success(res, visitor, 'OTP resent');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.update = base.update;

exports.approve = async (req, res, next) => {
  try {
    const visitor = await Visitor.findByPk(req.params.id);
    if (!visitor) return require('../utils/response').error(res, 'Visitor not found', 404);
    await visitor.update({ status: 'approved', approved_by: req.user.id, approved_at: new Date() });
    return success(res, visitor, 'Visitor approved');
  } catch (err) {
    next(err);
  }
};

exports.checkOut = async (req, res, next) => {
  try {
    const visitor = await Visitor.findByPk(req.params.id);
    if (!visitor) return require('../utils/response').error(res, 'Visitor not found', 404);
    await visitor.update({ status: 'checked_out', out_time: new Date() });
    return success(res, visitor, 'Visitor checked out');
  } catch (err) {
    next(err);
  }
};

exports.remove = base.remove;
