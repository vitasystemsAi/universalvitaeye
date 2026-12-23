const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { Hostel, User, Room, SupervisorHostel } = require('../models');
const { success, created, paginated, error } = require('../utils/response');
const { getPagination, getSort, buildSearchWhere } = require('../utils/pagination');
const { createAuditLog } = require('../helpers/audit');
const { ensureHostelDatabase } = require('../services/ensureHostelDatabase');
const { ensureEyeLinkCode } = require('../services/eyeLinkCode');
const { getModelsForHostel } = require('../helpers/hostelContext');

const LOGO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

const filesFor = (files, field) => {
  if (!files) return [];
  if (Array.isArray(files)) return field === 'images' ? files : [];
  return files[field] || [];
};

const removeStoredUpload = (relativePath) => {
  if (!relativePath || typeof relativePath !== 'string' || !relativePath.startsWith('/uploads/')) return;
  const uploadsRoot = path.resolve(__dirname, '..', 'uploads');
  const absolute = path.resolve(__dirname, '..', relativePath.replace(/^\//, ''));
  if (!absolute.startsWith(uploadsRoot)) return;
  fs.unlink(absolute, () => {});
};

const applyLogo = (req, payload, previousLogo) => {
  const logoFile = filesFor(req.files, 'logo')[0];
  delete payload.logo;
  const removeLogo = payload.remove_logo === true || payload.remove_logo === 'true';
  delete payload.remove_logo;

  if (logoFile) {
    if (!LOGO_TYPES.has(logoFile.mimetype) || logoFile.size > LOGO_MAX_BYTES) {
      removeStoredUpload(`/uploads/hostels/${logoFile.filename}`);
      return 'Logo must be a PNG, JPG, WEBP, or GIF under 2 MB';
    }
    if (previousLogo && previousLogo !== `/uploads/hostels/${logoFile.filename}`) {
      removeStoredUpload(previousLogo);
    }
    payload.logo = `/uploads/hostels/${logoFile.filename}`;
    return null;
  }

  if (removeLogo && previousLogo) {
    removeStoredUpload(previousLogo);
    payload.logo = null;
  }
  return null;
};

exports.getAll = async (req, res, next) => {
  try {
    const { page, limit, offset } = getPagination(req.query);
    const where = {};

    if (req.user.role === 'super_admin') {
      // Platform-wide access
    } else if (req.user.role === 'owner') {
      where.owner_id = req.user.id;
    } else if (req.user.role === 'supervisor') {
      const assignments = await SupervisorHostel.findAll({ where: { supervisor_id: req.user.id } });
      where.id = { [Op.in]: assignments.map((a) => a.hostel_id) };
    }

    if (req.query.status) where.status = req.query.status;
    if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['name', 'city', 'address']));

    const { count, rows } = await Hostel.findAndCountAll({
      where,
      include: [{ model: User, as: 'owner', attributes: ['id', 'first_name', 'last_name', 'email'] }],
      order: getSort(req.query, ['name', 'created_at', 'city']),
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
    const hostel = await Hostel.findByPk(req.params.id, {
      include: [{ model: User, as: 'owner', attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] }],
    });
    if (!hostel) return error(res, 'Hostel not found', 404);
    await ensureEyeLinkCode(hostel);

    let rooms = [];
    try {
      const ctx = await getModelsForHostel(hostel);
      if (ctx.models.Room) {
        rooms = await ctx.models.Room.findAll({
          where: ctx.isolated ? {} : { hostel_id: hostel.id },
          limit: 10,
        });
      }
    } catch {
      rooms = [];
    }

    const payload = hostel.toJSON();
    payload.rooms = rooms;
    return success(res, payload);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const data = { ...req.body, owner_id: req.user.id };
    delete data.eye_link_code;
    if (req.user.role === 'super_admin' && req.body.owner_id) {
      data.owner_id = req.body.owner_id;
    }
    const imageFiles = filesFor(req.files, 'images');
    if (imageFiles.length) {
      data.images = imageFiles.map((f) => `/uploads/hostels/${f.filename}`);
    }
    const logoError = applyLogo(req, data, null);
    if (logoError) return error(res, logoError, 400);

    // Owner branch → pending (DB created only after Super Admin approval)
    // Super Admin hostel → active + dedicated database immediately
    if (req.user.role === 'super_admin') {
      data.status = req.body.status || 'active';
    } else {
      data.status = 'pending_approval';
    }

    const hostel = await Hostel.create(data);
    await ensureEyeLinkCode(hostel);

    let message = 'Branch submitted for Super Admin approval';
    if (hostel.status === 'active' || req.user.role === 'super_admin') {
      try {
        const databaseName = await ensureHostelDatabase(hostel);
        await hostel.reload();
        message = `Hostel created with isolated database "${databaseName}"`;
      } catch (provisionErr) {
        message = `Hostel created but database provisioning failed: ${provisionErr.message}`;
      }
    }

    await createAuditLog({
      userId: req.user.id,
      action: 'CREATE',
      entityType: 'hostel',
      entityId: hostel.id,
      newValues: { ...data, database_name: hostel.database_name },
      req,
    });
    return created(res, hostel, message);
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const hostel = await Hostel.findByPk(req.params.id);
    if (!hostel) return error(res, 'Hostel not found', 404);
    if (req.user.role === 'owner' && hostel.owner_id !== req.user.id) {
      return error(res, 'Forbidden', 403);
    }

    const payload = { ...req.body };
    delete payload.eye_link_code;
    // Owners may only flip an approved hostel between active and inactive.
    // Approval, rejection, and hold stay with Super Admin.
    if (req.user.role !== 'super_admin') {
      const nextStatus = payload.status;
      delete payload.status;
      if (nextStatus && nextStatus !== hostel.status) {
        const locked = ['pending_approval', 'rejected', 'on_hold'].includes(hostel.status);
        const allowed = ['active', 'inactive'].includes(nextStatus);
        if (locked || !allowed) {
          return error(res, 'Only Super Admin can change this hostel status', 403);
        }
        payload.status = nextStatus;
      }
      if (['pending_approval', 'rejected'].includes(hostel.status) && req.user.role === 'supervisor') {
        return error(res, 'Hostel is awaiting Super Admin approval', 403);
      }
    }

    const oldValues = hostel.toJSON();
    const imageFiles = filesFor(req.files, 'images');
    if (imageFiles.length) {
      payload.images = [...(hostel.images || []), ...imageFiles.map((f) => `/uploads/hostels/${f.filename}`)];
    }
    const logoError = applyLogo(req, payload, hostel.logo);
    if (logoError) return error(res, logoError, 400);
    await hostel.update(payload);
    await createAuditLog({ userId: req.user.id, action: 'UPDATE', entityType: 'hostel', entityId: hostel.id, oldValues, newValues: payload, req });
    return success(res, hostel, 'Hostel updated successfully');
  } catch (err) {
    next(err);
  }
};

exports.blueprint = async (req, res, next) => {
  try {
    const hostel = await Hostel.findByPk(req.params.id, {
      include: [{ model: User, as: 'owner', attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] }],
    });
    if (!hostel) return error(res, 'Hostel not found', 404);
    if (req.user.role === 'owner' && hostel.owner_id !== req.user.id) {
      return error(res, 'Forbidden', 403);
    }
    if (req.user.role === 'supervisor') {
      const assigned = await SupervisorHostel.findOne({
        where: { supervisor_id: req.user.id, hostel_id: hostel.id },
      });
      if (!assigned) return error(res, 'Forbidden', 403);
    }

    const ctx = await getModelsForHostel(hostel);
    let rooms = [];
    let blocks = [];

    if (hostel.status !== 'pending_approval') {
      const where = ctx.isolated ? {} : { hostel_id: hostel.id };
      const bedInclude = {
        model: ctx.models.Bed,
        as: 'beds',
        required: false,
      };
      if (ctx.models.Tenant) {
        bedInclude.include = [{
          model: ctx.models.Tenant,
          as: 'currentTenant',
          attributes: ['id', 'full_name', 'status', 'date_of_birth', 'bed_id'],
          required: false,
        }];
      }
      const loadRooms = (includeBeds) => ctx.models.Room.findAll({
        where: { ...where, is_active: true },
        include: [
          includeBeds,
          { model: ctx.models.HostelBlock, as: 'block', attributes: ['id', 'name', 'total_floors'], required: false },
        ],
        order: [['floor', 'ASC'], ['room_number', 'ASC']],
      });
      try {
        rooms = await loadRooms(bedInclude);
      } catch {
        const plainBeds = { model: ctx.models.Bed, as: 'beds', required: false };
        rooms = await loadRooms(plainBeds);
      }
      blocks = await ctx.models.HostelBlock.findAll({
        where,
        order: [['name', 'ASC']],
      });
    }

    const roomJson = rooms.map((room) => room.toJSON());

    if (ctx.models.Tenant) {
      try {
        const tenants = await ctx.models.Tenant.findAll({
          where: {
            bed_id: { [Op.ne]: null },
            status: { [Op.notIn]: ['moved_out'] },
          },
          attributes: ['id', 'full_name', 'status', 'date_of_birth', 'bed_id'],
          order: [['id', 'DESC']],
        });
        const tenantByBed = new Map();
        tenants.forEach((tenant) => {
          if (!tenantByBed.has(tenant.bed_id)) tenantByBed.set(tenant.bed_id, tenant.toJSON());
        });
        roomJson.forEach((room) => {
          (room.beds || []).forEach((bed) => {
            const tenant = tenantByBed.get(bed.id);
            if (tenant) bed.currentTenant = tenant;
          });
        });
      } catch {
        // Floor plan still loads if tenant lookup is unavailable.
      }
    }
    const beds = roomJson.flatMap((room) => room.beds || []);
    const countBy = (items, status) => items.filter((item) => item.status === status).length;
    const floorNumbers = roomJson.map((room) => Number(room.floor) || 1);

    return success(res, {
      hostel,
      blocks: blocks.map((block) => block.toJSON()),
      rooms: roomJson,
      summary: {
        floors: Math.max(Number(hostel.total_floors) || 1, ...floorNumbers, 1),
        rooms: roomJson.length,
        beds: beds.length,
        occupiedRooms: countBy(roomJson, 'occupied'),
        vacantRooms: countBy(roomJson, 'vacant'),
        reservedRooms: countBy(roomJson, 'reserved'),
        maintenanceRooms: countBy(roomJson, 'maintenance'),
        occupiedBeds: countBy(beds, 'occupied'),
        vacantBeds: countBy(beds, 'vacant'),
        reservedBeds: countBy(beds, 'reserved'),
        maintenanceBeds: countBy(beds, 'maintenance'),
      },
    });
  } catch (err) {
    next(err);
  }
};

const assertHostelAccess = async (req, hostel) => {
  if (req.user.role === 'owner' && hostel.owner_id !== req.user.id) return false;
  if (req.user.role === 'supervisor') {
    const assigned = await SupervisorHostel.findOne({
      where: { supervisor_id: req.user.id, hostel_id: hostel.id },
    });
    if (!assigned) return false;
  }
  return true;
};

exports.bedOccupant = async (req, res, next) => {
  try {
    const hostel = await Hostel.findByPk(req.params.id);
    if (!hostel) return error(res, 'Hostel not found', 404);
    if (!(await assertHostelAccess(req, hostel))) return error(res, 'Forbidden', 403);

    const ctx = await getModelsForHostel(hostel);
    const bed = await ctx.models.Bed.findByPk(req.params.bedId, {
      include: [{
        model: ctx.models.Room,
        as: 'room',
        required: false,
        include: [{ model: ctx.models.HostelBlock, as: 'block', attributes: ['id', 'name'], required: false }],
      }],
    });
    if (!bed) return error(res, 'Bed not found', 404);
    if (!ctx.isolated && bed.room && Number(bed.room.hostel_id) !== Number(hostel.id)) {
      return error(res, 'Bed not found', 404);
    }

    const tenant = ctx.models.Tenant
      ? await ctx.models.Tenant.findOne({
        where: { bed_id: bed.id, status: { [Op.notIn]: ['moved_out'] } },
        order: [['id', 'DESC']],
      })
      : null;

    let user = null;
    if (tenant?.user_id) {
      user = await User.findByPk(tenant.user_id, {
        attributes: ['id', 'first_name', 'last_name', 'email', 'phone', 'avatar'],
      });
    }

    const tenantJson = tenant ? tenant.toJSON() : null;
    if (tenantJson) {
      const maskId = (value) => {
        if (!value) return null;
        const text = String(value);
        return text.length <= 4 ? text : `•••• ${text.slice(-4)}`;
      };
      tenantJson.aadhar_masked = maskId(tenantJson.aadhar);
      tenantJson.pan_masked = maskId(tenantJson.pan);
      delete tenantJson.aadhar;
      delete tenantJson.pan;
      delete tenantJson.passport;
      delete tenantJson.driving_license;
      delete tenantJson.voter_id;
    }

    return success(res, {
      bed: bed.toJSON(),
      tenant: tenantJson,
      user,
    });
  } catch (err) {
    next(err);
  }
};

const recordAssignment = async (ctx, transaction, values) => {
  if (!ctx.models.BedAssignment) return;
  const savepoint = await ctx.sequelize.transaction({ transaction });
  try {
    await ctx.models.BedAssignment.create(values, { transaction: savepoint });
    await savepoint.commit();
  } catch {
    await savepoint.rollback();
  }
};

const markAssignmentMoved = async (ctx, transaction, bedId, tenantId) => {
  if (!ctx.models.BedAssignment) return;
  const savepoint = await ctx.sequelize.transaction({ transaction });
  try {
    await ctx.models.BedAssignment.update(
      { status: 'transferred', vacated_at: new Date() },
      { where: { bed_id: bedId, tenant_id: tenantId, status: 'active' }, transaction: savepoint }
    );
    await savepoint.commit();
  } catch {
    await savepoint.rollback();
  }
};

const syncRoomOccupancy = async (models, roomId, transaction) => {
  if (!roomId) return;
  const occupied = await models.Bed.count({
    where: { room_id: roomId, status: 'occupied' },
    transaction,
  });
  await models.Room.update(
    { status: occupied > 0 ? 'occupied' : 'vacant' },
    { where: { id: roomId }, transaction }
  );
};

const loadTargetBed = async (ctx, hostel, bedId, transaction) => {
  const bed = await ctx.models.Bed.findByPk(bedId, {
    include: [{ model: ctx.models.Room, as: 'room', required: false }],
    transaction,
  });
  if (!bed) return { error: 'Bed not found', status: 404 };
  if (!ctx.isolated && bed.room && Number(bed.room.hostel_id) !== Number(hostel.id)) {
    return { error: 'Bed not found', status: 404 };
  }
  if (bed.status === 'occupied' || bed.status === 'maintenance') {
    return { error: 'This bed is not available', status: 400 };
  }
  if (bed.room?.is_active === false) {
    return { error: `Room ${bed.room.room_number} is inactive`, status: 400 };
  }
  return { bed };
};

exports.bookBed = async (req, res, next) => {
  const hostel = await Hostel.findByPk(req.params.id);
  if (!hostel) return error(res, 'Hostel not found', 404);
  if (!(await assertHostelAccess(req, hostel))) return error(res, 'Forbidden', 403);

  const ctx = await getModelsForHostel(hostel);
  const t = await ctx.sequelize.transaction();
  try {
    const loaded = await loadTargetBed(ctx, hostel, req.params.bedId, t);
    if (loaded.error) {
      await t.rollback();
      return error(res, loaded.error, loaded.status);
    }
    const tenant = await ctx.models.Tenant.findByPk(req.body.tenant_id, { transaction: t });
    if (!tenant || tenant.status === 'moved_out') {
      await t.rollback();
      return error(res, 'Tenant not found', 404);
    }
    if (tenant.bed_id && Number(tenant.bed_id) !== Number(loaded.bed.id)) {
      await t.rollback();
      return error(res, 'This tenant already has a bed. Use transfer to move them.', 400);
    }

    await loaded.bed.update({ status: 'occupied' }, { transaction: t });
    await tenant.update({
      bed_id: loaded.bed.id,
      room_id: loaded.bed.room_id,
      status: 'active',
    }, { transaction: t });
    await recordAssignment(ctx, t, {
      bed_id: loaded.bed.id,
      tenant_id: tenant.id,
      assigned_by: req.user.id,
      status: 'active',
    });
    await syncRoomOccupancy(ctx.models, loaded.bed.room_id, t);
    await t.commit();
    return success(res, { bed_id: loaded.bed.id, tenant_id: tenant.id }, 'Bed booked');
  } catch (err) {
    await t.rollback();
    next(err);
  }
};

exports.transferBed = async (req, res, next) => {
  const hostel = await Hostel.findByPk(req.params.id);
  if (!hostel) return error(res, 'Hostel not found', 404);
  if (!(await assertHostelAccess(req, hostel))) return error(res, 'Forbidden', 403);

  const ctx = await getModelsForHostel(hostel);
  const t = await ctx.sequelize.transaction();
  try {
    const loaded = await loadTargetBed(ctx, hostel, req.params.bedId, t);
    if (loaded.error) {
      await t.rollback();
      return error(res, loaded.error, loaded.status);
    }
    const tenant = await ctx.models.Tenant.findByPk(req.body.tenant_id, { transaction: t });
    if (!tenant || !tenant.bed_id) {
      await t.rollback();
      return error(res, 'Choose a tenant who already has a bed', 400);
    }
    if (Number(tenant.bed_id) === Number(loaded.bed.id)) {
      await t.rollback();
      return error(res, 'Tenant is already on this bed', 400);
    }

    const previousBedId = tenant.bed_id;
    const previousRoomId = tenant.room_id;
    await ctx.models.Bed.update({ status: 'vacant' }, { where: { id: previousBedId }, transaction: t });
    await markAssignmentMoved(ctx, t, previousBedId, tenant.id);
    await loaded.bed.update({ status: 'occupied' }, { transaction: t });
    await tenant.update({
      bed_id: loaded.bed.id,
      room_id: loaded.bed.room_id,
      status: 'active',
    }, { transaction: t });
    await recordAssignment(ctx, t, {
      bed_id: loaded.bed.id,
      tenant_id: tenant.id,
      assigned_by: req.user.id,
      status: 'active',
      notes: 'Transferred from another bed',
    });
    await syncRoomOccupancy(ctx.models, previousRoomId, t);
    await syncRoomOccupancy(ctx.models, loaded.bed.room_id, t);
    await t.commit();
    return success(res, { bed_id: loaded.bed.id, tenant_id: tenant.id }, 'Bed transferred');
  } catch (err) {
    await t.rollback();
    next(err);
  }
};

exports.shiftBed = async (req, res, next) => {
  const hostel = await Hostel.findByPk(req.params.id);
  if (!hostel) return error(res, 'Hostel not found', 404);
  if (!(await assertHostelAccess(req, hostel))) return error(res, 'Forbidden', 403);

  const ctx = await getModelsForHostel(hostel);
  const t = await ctx.sequelize.transaction();
  try {
    const bed = await ctx.models.Bed.findByPk(req.params.bedId, {
      include: [{ model: ctx.models.Room, as: 'room', required: false }],
      transaction: t,
    });
    if (!bed) {
      await t.rollback();
      return error(res, 'Bed not found', 404);
    }
    if (bed.status !== 'vacant') {
      await t.rollback();
      return error(res, 'Only an empty bed can be shifted to another room', 400);
    }
    const sitting = await ctx.models.Tenant.findOne({
      where: { bed_id: bed.id, status: { [Op.notIn]: ['moved_out'] } },
      transaction: t,
    });
    if (sitting) {
      await t.rollback();
      return error(res, 'This bed is booked. Transfer the tenant instead.', 400);
    }

    const destination = await ctx.models.Room.findByPk(req.body.room_id, { transaction: t });
    if (!destination) {
      await t.rollback();
      return error(res, 'Target room not found', 404);
    }
    if (!ctx.isolated && Number(destination.hostel_id) !== Number(hostel.id)) {
      await t.rollback();
      return error(res, 'Target room not found', 404);
    }
    if (Number(destination.id) === Number(bed.room_id)) {
      await t.rollback();
      return error(res, 'Choose a different room', 400);
    }
    if (destination.is_active === false) {
      await t.rollback();
      return error(res, `Room ${destination.room_number} is inactive`, 400);
    }

    const capacityOf = (room) => {
      if (room.room_type === 'single') return 1;
      if (room.room_type === 'double') return 2;
      if (room.room_type === 'triple') return 3;
      const sharing = Number(room.sharing_type);
      return Number.isFinite(sharing) && sharing > 0 ? sharing : 1;
    };

    const previousRoomId = bed.room_id;
    const existing = await ctx.models.Bed.findAll({ where: { room_id: destination.id }, transaction: t });
    const capacity = capacityOf(destination);
    if (existing.length >= capacity) {
      await t.rollback();
      const typeLabel = String(destination.room_type || 'room').replace(/_/g, ' ');
      return error(
        res,
        `Room ${destination.room_number} is ${typeLabel} and already has ${existing.length} of ${capacity} beds`,
        400
      );
    }
    const taken = new Set(existing.map((item) => String(item.bed_number)));
    let bedNumber = String(bed.bed_number);
    if (taken.has(bedNumber)) {
      const numeric = existing
        .map((item) => Number(item.bed_number))
        .filter((value) => Number.isFinite(value));
      bedNumber = String((numeric.length ? Math.max(...numeric) : existing.length) + 1);
    }

    await bed.update({ room_id: destination.id, bed_number: bedNumber }, { transaction: t });
    await syncRoomOccupancy(ctx.models, previousRoomId, t);
    await syncRoomOccupancy(ctx.models, destination.id, t);
    await t.commit();
    return success(res, { bed_id: bed.id, room_id: destination.id, bed_number: bedNumber }, 'Empty bed shifted');
  } catch (err) {
    await t.rollback();
    next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const hostel = await Hostel.findByPk(req.params.id);
    if (!hostel) return error(res, 'Hostel not found', 404);
    if (req.user.role !== 'super_admin' && hostel.owner_id !== req.user.id) {
      return error(res, 'Forbidden', 403);
    }
    await hostel.destroy();
    await createAuditLog({ userId: req.user.id, action: 'DELETE', entityType: 'hostel', entityId: hostel.id, req });
    return success(res, null, 'Hostel deleted successfully');
  } catch (err) {
    next(err);
  }
};
