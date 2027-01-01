const { Op, literal, QueryTypes } = require('sequelize');
const {
  Room, Bed, Hostel, HostelBlock, User, SupervisorHostel, PropertyMedia,
} = require('../models');
const { success, created, paginated, error } = require('../utils/response');
const { buildSearchWhere } = require('../utils/pagination');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { createAuditLog } = require('../helpers/audit');
const masterDb = require('../models');
const { syncRoomJsonImagesSafe } = require('../services/legacyMedia');

const ROOM_NUMBER = /^(?:[A-Z]\d{1,3}|\d{3})$/;
const normalizeRoomNumber = (value) => String(value || '').trim().toUpperCase();
const roomNumberError = (value) => (
  ROOM_NUMBER.test(normalizeRoomNumber(value))
    ? null
    : 'Room number must be 3 digits, or one letter A-Z and 1 to 3 digits (G1 to G999)'
);

const capacityFor = (roomType, sharingType) => {
  const fixed = { single: 1, double: 2, triple: 3 };
  return fixed[roomType] || Math.max(1, Number(sharingType) || 1);
};

const canAccessHostel = async (req, hostel) => {
  if (!hostel) return true;
  if (req.user.role === 'owner' && Number(hostel.owner_id) !== Number(req.user.id)) return false;
  if (req.user.role === 'supervisor') {
    const assigned = await SupervisorHostel.findOne({
      where: { supervisor_id: req.user.id, hostel_id: hostel.id },
    });
    if (!assigned) return false;
  }
  return true;
};

/** PGs without their own database share the room table, so the lookup must name the PG. */
const roomIn = (ctx, roomId, include) => ctx.models.Room.findOne({
  where: { id: Number(roomId) || 0, ...(ctx.isolated ? {} : { hostel_id: ctx.hostel?.id || 0 }) },
  include: include(ctx.models),
});

/** Load a room from the right database (branch DB when hostelId is given). */
const resolveRoom = async (req, roomId, include = () => []) => {
  const hostelId = Number(req.query.hostelId || req.body?.hostel_id) || null;
  if (hostelId) {
    const ctx = await getModelsForHostel(hostelId);
    if (!ctx.hostel) return { status: 404, message: 'Hostel not found' };
    if (!(await canAccessHostel(req, ctx.hostel))) return { status: 403, message: 'Forbidden' };
    const room = await roomIn(ctx, roomId, include);
    if (room) return { ctx, room, hostel: ctx.hostel };
    if (ctx.isolated) {
      // Rooms created before the branch got its own database still live in the master DB
      const legacy = await Room.findOne({ where: { id: roomId, hostel_id: hostelId }, include: include(masterDb) });
      if (legacy) return { ctx: { models: masterDb, isolated: false, hostel: ctx.hostel }, room: legacy, hostel: ctx.hostel };
    }
    return { status: 404, message: 'Room not found' };
  }
  const { contextsFor } = require('../helpers/deskDb');
  const contexts = await contextsFor(req);
  const { mapLimit } = require('../utils/mapLimit');
  const found = await mapLimit(contexts, (ctx) => roomIn(ctx, roomId, include));
  for (const [index, ctx] of contexts.entries()) {
    const branchRoom = found[index];
    if (branchRoom) {
      const hostel = ctx.hostel || await Hostel.findByPk(branchRoom.hostel_id);
      if (!(await canAccessHostel(req, hostel))) return { status: 403, message: 'Forbidden' };
      return { ctx, room: branchRoom, hostel };
    }
  }
  const room = await Room.findByPk(roomId, { include: include(masterDb) });
  if (!room) return { status: 404, message: 'Room not found' };
  const hostel = await Hostel.findByPk(room.hostel_id);
  if (!(await canAccessHostel(req, hostel))) return { status: 404, message: 'Room not found' };
  return { ctx: { models: masterDb, isolated: false, hostel }, room, hostel };
};

/** Tenants currently staying in a room: on one of its beds, or assigned to the room without a bed. */
const tenantsInRoom = async (models, roomId) => {
  if (!models.Tenant) return [];
  const beds = await models.Bed.findAll({ where: { room_id: roomId }, attributes: ['id'] });
  const bedIds = beds.map((b) => b.id);
  const placement = [{ room_id: roomId, bed_id: null }];
  if (bedIds.length) placement.push({ bed_id: { [Op.in]: bedIds } });
  return models.Tenant.findAll({
    where: { [Op.or]: placement, status: { [Op.ne]: 'moved_out' } },
    order: [['id', 'ASC']],
  });
};

const userNames = async (ids) => {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const users = await User.findAll({
    where: { id: unique },
    attributes: ['id', 'first_name', 'last_name', 'email', 'phone', 'avatar'],
  });
  return new Map(users.map((u) => [u.id, u]));
};

const withDeactivatedBy = async (rows) => {
  const users = new Map();
  return rows.map((row) => {
    const user = users.get(row.deactivated_by);
    return {
      ...row,
      deactivatedBy: user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : null,
    };
  });
};

/**
 * Add or remove beds so a room matches its capacity after a type change.
 * Only empty beds are removed; returns an error message when that is not possible.
 */
const syncBedsToCapacity = async (models, room, capacity) => {
  const beds = await models.Bed.findAll({ where: { room_id: room.id } });
  if (beds.length === capacity) return null;

  if (beds.length < capacity) {
    const taken = new Set(beds.map((b) => String(b.bed_number)));
    const additions = [];
    let n = 1;
    while (beds.length + additions.length < capacity) {
      if (!taken.has(String(n))) additions.push({ room_id: room.id, bed_number: String(n), status: 'vacant' });
      n += 1;
    }
    await models.Bed.bulkCreate(additions);
    return null;
  }

  const staying = await tenantsInRoom(models, room.id);
  const busyBedIds = new Set(staying.map((t) => t.bed_id).filter(Boolean));
  const removable = beds
    .filter((b) => b.status === 'vacant' && !busyBedIds.has(b.id))
    .sort((a, b) => String(b.bed_number).localeCompare(String(a.bed_number), undefined, { numeric: true }));
  const excess = beds.length - capacity;
  if (removable.length < excess) {
    return `Room ${room.room_number} has ${beds.length - removable.length} bed(s) in use. Free them before reducing it to ${capacity} bed(s).`;
  }
  await models.Bed.destroy({ where: { id: removable.slice(0, excess).map((b) => b.id) } });
  return null;
};

const createBedsForRoom = async (BedModel, room, sharingType, transaction) => {
  const beds = [];
  for (let i = 1; i <= sharingType; i++) {
    beds.push({ room_id: room.id, bed_number: String(i), status: 'vacant' });
  }
  await BedModel.bulkCreate(beds, { transaction });
};

const applyRoomFilters = (where, query) => {
  if (query.active === 'false') where.is_active = false;
  else if (query.active === 'true') where.is_active = true;
  if (query.status) where.status = query.status;
  if (query.floor) where.floor = Number(query.floor);
  if (query.roomType) where.room_type = query.roomType;
  if (query.ac === 'ac') where.is_ac = true;
  if (query.ac === 'non_ac') where.is_ac = false;
  if (query.search) Object.assign(where, buildSearchWhere(query.search, ['room_number']));
  if (query.availability === 'available') {
    where.id = { [Op.in]: literal("(SELECT room_id FROM beds WHERE status = 'vacant')") };
  } else if (query.availability === 'fully_available') {
    where.id = {
      [Op.in]: literal(`(
        SELECT room_id FROM beds
        GROUP BY room_id
        HAVING COUNT(*) > 0 AND SUM(status IN ('occupied', 'reserved')) = 0
      )`),
    };
  } else if (query.availability === 'full') {
    where.id = {
      [Op.in]: literal(`(
        SELECT room_id FROM beds
        GROUP BY room_id
        HAVING COUNT(*) > 0 AND SUM(status = 'vacant') = 0
      )`),
    };
  }
  return where;
};

const { naturalSql, compareRoomNumbers } = require('../services/roomSort');

const roomOrder = (query) => {
  const allowed = ['room_number', 'floor', 'rent', 'room_type', 'status'];
  const field = allowed.includes(query.sortBy) ? query.sortBy : null;
  const dir = String(query.sortOrder || 'asc').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const natural = naturalSql('room_number');
  if (!field || field === 'room_number') {
    if (dir === 'DESC') return natural.map(([expr]) => [expr, 'DESC']);
    return natural;
  }
  if (field === 'floor') return [['floor', dir], ...natural];
  return [[field, dir], ...natural];
};

const occupancyFromRooms = (rooms) => {
  const totals = { rooms: rooms.length, beds: 0, occupied: 0, vacant: 0, staying: 0 };
  rooms.forEach((room) => {
    (room.beds || []).forEach((bed) => {
      if (bed.deleted_at) return;
      totals.beds += 1;
      if (bed.status === 'occupied' || bed.status === 'reserved') totals.occupied += 1;
      else totals.vacant += 1;
    });
  });
  return totals;
};

const liveOccupancy = async (ctx, hostelId) => {
  const roomWhere = ctx.isolated ? 'deleted_at IS NULL' : 'deleted_at IS NULL AND hostel_id = :hostelId';
  const bedWhere = ctx.isolated
    ? 'deleted_at IS NULL'
    : 'deleted_at IS NULL AND room_id IN (SELECT id FROM rooms WHERE deleted_at IS NULL AND hostel_id = :hostelId)';
  const tenantWhere = ctx.isolated
    ? "deleted_at IS NULL AND status = 'active'"
    : "deleted_at IS NULL AND status = 'active' AND hostel_id = :hostelId";
  const [row] = await ctx.sequelize.query(`
    SELECT
      (SELECT COUNT(*) FROM rooms WHERE ${roomWhere}) AS rooms,
      (SELECT COUNT(*) FROM beds WHERE ${bedWhere}) AS beds,
      (SELECT COUNT(*) FROM beds WHERE ${bedWhere} AND status IN ('occupied','reserved')) AS occupied,
      (SELECT COUNT(*) FROM tenants WHERE ${tenantWhere}) AS staying
  `, { replacements: { hostelId }, type: QueryTypes.SELECT });
  const beds = Number(row?.beds) || 0;
  const occupied = Number(row?.occupied) || 0;
  return {
    rooms: Number(row?.rooms) || 0,
    beds,
    occupied,
    vacant: Math.max(0, beds - occupied),
    staying: Number(row?.staying) || 0,
  };
};

const addOccupancy = (left, right) => ({
  rooms: left.rooms + right.rooms,
  beds: left.beds + right.beds,
  occupied: left.occupied + right.occupied,
  vacant: left.vacant + right.vacant,
  staying: left.staying + right.staying,
});

exports.getAll = async (req, res, next) => {
  try {
    const { liveHostelsFor, listRooms } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listRooms(scope, { ...req.query, limit: req.query.limit || 200 });
      return paginated(res, listed.rows, listed);
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const offset = (page - 1) * limit;
    const ownedIds = await require('../helpers/hostelAccess').listableHostelIds(req);
    const hostelId = req.query.hostelId ? Number(req.query.hostelId) : null;
    if (ownedIds && hostelId && !ownedIds.includes(hostelId)) {
      return paginated(res, [], { page, limit, total: 0 });
    }
    if (ownedIds) {
      const targetIds = hostelId ? [hostelId] : ownedIds;
      const brief = req.query.brief === '1' || req.query.brief === 'true';
      const bedInclude = { model: null, as: 'beds', attributes: ['id', 'bed_number', 'status'], required: false, separate: true };
      if (targetIds.length === 1) {
        const ctx = await getModelsForHostel(targetIds[0]);
        if (!ctx.hostel || ctx.hostel.status === 'pending_approval') {
          return paginated(res, [], { page, limit, total: 0 });
        }
        const where = applyRoomFilters(ctx.isolated ? {} : { hostel_id: targetIds[0] }, req.query);
        const include = brief ? [] : [
          { ...bedInclude, model: ctx.models.Bed },
          { model: ctx.models.HostelBlock, as: 'block', attributes: ['id', 'name'], required: false },
        ];
        const { count, rows } = await ctx.models.Room.findAndCountAll({
          where,
          attributes: brief ? ['id', 'room_number', 'floor', 'hostel_id'] : undefined,
          include,
          order: roomOrder(req.query),
          distinct: true,
          limit,
          offset,
        });
        const pageRows = rows.map((row) => {
          const json = row.toJSON();
          json.hostel = { id: ctx.hostel.id, name: ctx.hostel.name, database_name: ctx.databaseName };
          return json;
        });
        return paginated(res, await withDeactivatedBy(pageRows), {
          page, limit, total: count, occupancy: await liveOccupancy(ctx, targetIds[0]),
        });
      }
      const merged = [];
      let occupancy = { rooms: 0, beds: 0, occupied: 0, vacant: 0, staying: 0 };
      const { mapLimit } = require('../utils/mapLimit');
      const contexts = (await require('../helpers/hostelContext').getModelsForHostels(targetIds))
        .filter((ctx) => ctx.hostel && ctx.hostel.status !== 'pending_approval');
      const perPg = await mapLimit(contexts, async (ctx) => {
        const id = Number(ctx.hostel.id);
        const where = applyRoomFilters(ctx.isolated ? {} : { hostel_id: id }, req.query);
        const rows = await ctx.models.Room.findAll({
          where,
          attributes: brief ? ['id', 'room_number', 'floor', 'hostel_id'] : undefined,
          include: brief ? [] : [
            { ...bedInclude, model: ctx.models.Bed },
            { model: ctx.models.HostelBlock, as: 'block', attributes: ['id', 'name'], required: false },
          ],
          order: roomOrder(req.query),
        });
        return { ctx, rows, live: await liveOccupancy(ctx, id) };
      });
      perPg.forEach(({ ctx, rows, live }) => {
        rows.forEach((row) => {
          const json = row.toJSON();
          json.hostel = { id: ctx.hostel.id, name: ctx.hostel.name, database_name: ctx.databaseName };
          merged.push(json);
        });
        occupancy = addOccupancy(occupancy, live);
      });
      merged.sort((a, b) => compareRoomNumbers(a.room_number, b.room_number));
      const pageRows = merged.slice(offset, offset + limit);
      return paginated(res, await withDeactivatedBy(pageRows), {
        page, limit, total: merged.length, occupancy,
      });
    }

    // Branch-isolated read: never mix rooms across branch databases
    if (hostelId) {
      const ctx = await getModelsForHostel(hostelId);
      if (!ctx.hostel) return error(res, 'Hostel not found', 404);
      if (ctx.hostel.status === 'pending_approval') {
        return paginated(res, [], { page, limit, total: 0 });
      }

      const where = applyRoomFilters(ctx.isolated ? {} : { hostel_id: hostelId }, req.query);

      const RoomModel = ctx.models.Room;
      const BedModel = ctx.models.Bed;
      const BlockModel = ctx.models.HostelBlock;

      const { count, rows } = await RoomModel.findAndCountAll({
        where,
        include: [
          { model: BedModel, as: 'beds', required: false, separate: true },
          { model: BlockModel, as: 'block', attributes: ['id', 'name'], required: false },
        ],
        order: roomOrder(req.query),
        distinct: true,
        limit,
        offset,
      });

      const withHostel = rows.map((r) => {
        const json = r.toJSON();
        json.hostel = { id: ctx.hostel.id, name: ctx.hostel.name, database_name: ctx.databaseName };
        return json;
      });

      return paginated(res, await withDeactivatedBy(withHostel), {
        page, limit, total: count, occupancy: await liveOccupancy(ctx, hostelId),
      });
    }

    // Fallback: master DB (legacy hostels without dedicated DB)
    const where = applyRoomFilters({}, req.query);

    const { count, rows } = await Room.findAndCountAll({
      where,
      include: [
        { model: Hostel, as: 'hostel', attributes: ['id', 'name', 'database_name'] },
        { model: Bed, as: 'beds' },
        { model: HostelBlock, as: 'block', attributes: ['id', 'name'] },
      ],
      order: roomOrder(req.query),
      distinct: true,
      limit,
      offset,
    });

    return paginated(res, await withDeactivatedBy(rows.map((r) => r.toJSON())), {
      page, limit, total: count, occupancy: occupancyFromRooms(rows.map((row) => row.toJSON())),
    });
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const found = await resolveRoom(req, req.params.id, (models) => [
      { model: models.Bed, as: 'beds', required: false },
      { model: models.HostelBlock, as: 'block', required: false },
    ]);
    if (!found.room) return error(res, found.message, found.status);
    return success(res, found.room);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const hostelId = Number(req.body.hostel_id);
    if (!hostelId) return error(res, 'hostel_id is required', 400);

    const catalogHostel = await masterDb.Hostel.findByPk(hostelId);
    if (!catalogHostel) return error(res, 'Hostel not found', 404);
    const ownedIds = await require('../helpers/hostelAccess').hostelIdsFor(req);
    if (ownedIds && !ownedIds.includes(hostelId)) return error(res, 'This PG is not yours', 403);
    if (catalogHostel.status === 'pending_approval') {
      return error(res, 'Hostel/branch is awaiting Super Admin approval', 403);
    }
    if (!catalogHostel.database_name && catalogHostel.status === 'active') {
      // Legacy hostel without DB — use master
    }

    const maxFloors = Math.max(Number(catalogHostel.total_floors) || 1, 1);
    const floor = Number(req.body.floor);
    if (!Number.isInteger(floor) || floor < 1 || floor > maxFloors) {
      return error(res, `Floor must be between 1 and ${maxFloors}, the limit set for this hostel`, 400);
    }
    const roomNumber = normalizeRoomNumber(req.body.room_number);
    const numberError = roomNumberError(roomNumber);
    if (numberError) return error(res, numberError, 400);
    req.body.room_number = roomNumber;

    const sharingMap = { single: 1, double: 2, triple: 3, dormitory: req.body.sharing_type || 6 };
    const sharingType = sharingMap[req.body.room_type] || 1;
    req.body.sharing_type = sharingType;
    if (req.files?.length) {
      req.body.images = req.files.map((f) => `/uploads/rooms/${f.filename}`);
    }

    const ctx = await getModelsForHostel(catalogHostel);
    const clash = await ctx.models.Room.findOne({
      where: ctx.isolated ? { room_number: roomNumber } : { room_number: roomNumber, hostel_id: hostelId },
    });
    if (clash) return error(res, `Room number ${roomNumber} already exists in this hostel`, 409);
    const payload = {
      ...req.body,
      hostel_id: hostelId,
    };

    const t = await ctx.sequelize.transaction();
    let room;
    try {
      room = await ctx.models.Room.create(payload, { transaction: t });
      await createBedsForRoom(ctx.models.Bed, room, sharingType, t);
      await t.commit();
    } catch (err) {
      await t.rollback();
      if (err?.name === 'SequelizeUniqueConstraintError') {
        return error(res, `Room number ${roomNumber} already exists in this hostel`, 409);
      }
      throw err;
    }
    await syncRoomJsonImagesSafe(catalogHostel, room, { uploadedBy: req.user.id });
    const result = await ctx.models.Room.findByPk(room.id, {
      include: [{ model: ctx.models.Bed, as: 'beds', required: false }],
    });
    require('../services/occupancySnapshot').scheduleOccupancyRefresh(hostelId);
    require('../services/listingProjection').scheduleListingRefresh(hostelId);
    return created(res, result, ctx.isolated
      ? `Room created in branch database "${ctx.databaseName}"`
      : 'Room created successfully');
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const found = await resolveRoom(req, req.params.id);
    if (!found.room) return error(res, found.message, found.status);
    const { ctx, room, hostel } = found;

    const payload = { ...req.body };
    ['id', 'hostel_id', 'beds', 'block', 'hostel']
      .forEach((key) => delete payload[key]);

    if (payload.floor !== undefined && Number(payload.floor) !== Number(room.floor)) {
      const maxFloors = Math.max(Number(hostel?.total_floors) || 1, 1);
      const floor = Number(payload.floor);
      if (!Number.isInteger(floor) || floor < 1 || floor > maxFloors) {
        return error(res, `Floor must be between 1 and ${maxFloors}, the limit set for this hostel`, 400);
      }
      payload.floor = floor;
    }

    if (payload.room_number !== undefined) {
      payload.room_number = normalizeRoomNumber(payload.room_number);
      const numberError = roomNumberError(payload.room_number);
      if (numberError) return error(res, numberError, 400);
    }
    if (payload.room_number !== undefined && String(payload.room_number) !== String(room.room_number)) {
      const clash = await ctx.models.Room.findOne({
        where: {
          room_number: String(payload.room_number),
          id: { [Op.ne]: room.id },
          ...(ctx.isolated ? {} : { hostel_id: room.hostel_id }),
        },
      });
      if (clash) return error(res, `Room number ${payload.room_number} already exists in this hostel`, 409);
    }

    const nextType = payload.room_type || room.room_type;
    const nextCapacity = capacityFor(nextType, payload.sharing_type ?? room.sharing_type);
    payload.sharing_type = nextCapacity;
    if (nextCapacity !== capacityFor(room.room_type, room.sharing_type)) {
      const bedError = await syncBedsToCapacity(ctx.models, room, nextCapacity);
      if (bedError) return error(res, bedError, 400);
    }

    if (req.files?.length) {
      payload.images = [...(room.images || []), ...req.files.map((f) => `/uploads/rooms/${f.filename}`)];
    }
    await room.update(payload);
    await syncRoomJsonImagesSafe(hostel, room, { uploadedBy: req.user.id });
    const result = await ctx.models.Room.findByPk(room.id, {
      include: [{ model: ctx.models.Bed, as: 'beds', required: false }],
    });
    require('../services/occupancySnapshot').scheduleOccupancyRefresh(room.hostel_id);
    require('../services/listingProjection').scheduleListingRefresh(room.hostel_id);
    return success(res, result, 'Room updated successfully');
  } catch (err) {
    next(err);
  }
};

exports.setActive = async (req, res, next) => {
  try {
    const found = await resolveRoom(req, req.params.id);
    if (!found.room) return error(res, found.message, found.status);
    const { ctx, room } = found;
    const makeActive = req.body.is_active === true || req.body.is_active === 'true';

    if (!makeActive) {
      const staying = await tenantsInRoom(ctx.models, room.id);
      if (staying.length) {
        return error(
          res,
          `Room ${room.room_number} has ${staying.length} tenant${staying.length === 1 ? '' : 's'} staying. Transfer or move them out before making it inactive.`,
          409
        );
      }
      const busyBeds = await ctx.models.Bed.count({
        where: { room_id: room.id, status: { [Op.in]: ['occupied', 'reserved'] } },
      });
      if (busyBeds) {
        return error(res, `Room ${room.room_number} has ${busyBeds} occupied or reserved bed(s). Free them before making it inactive.`, 409);
      }
    }

    const before = { is_active: room.is_active, deactivation_reason: room.deactivation_reason };
    await room.update(makeActive
      ? { is_active: true, deactivated_at: null, deactivation_reason: null, deactivated_by: null }
      : {
        is_active: false,
        deactivated_at: new Date(),
        deactivation_reason: String(req.body.reason || '').trim().slice(0, 255) || null,
        deactivated_by: req.user.id,
      });

    await createAuditLog({
      userId: req.user.id,
      action: makeActive ? 'room_activated' : 'room_deactivated',
      entityType: 'room',
      entityId: room.id,
      oldValues: before,
      newValues: { is_active: room.is_active, deactivation_reason: room.deactivation_reason },
      req,
    });

    return success(res, room, makeActive
      ? `Room ${room.room_number} is active again`
      : `Room ${room.room_number} moved to inactive`);
  } catch (err) {
    next(err);
  }
};

exports.details = async (req, res, next) => {
  try {
    const found = await resolveRoom(req, req.params.id, (models) => [
      { model: models.Bed, as: 'beds', required: false },
      { model: models.HostelBlock, as: 'block', attributes: ['id', 'name'], required: false },
    ]);
    if (!found.room) return error(res, found.message, found.status);
    const { ctx, room, hostel } = found;

    const allTenants = await tenantsInRoom(ctx.models, room.id);
    const stale = allTenants.filter((t) => ['inactive', 'moved_out'].includes(String(t.status || '').toLowerCase()));
    if (stale.length) {
      const staleBedIds = stale.map((t) => t.bed_id).filter(Boolean);
      const staleIds = stale.map((t) => t.id);
      if (staleBedIds.length) {
        await ctx.models.Bed.update({ status: 'vacant' }, { where: { id: staleBedIds } });
        await room.reload({ include: [{ model: ctx.models.Bed, as: 'beds', required: false }, { model: ctx.models.HostelBlock, as: 'block', attributes: ['id', 'name'], required: false }] });
      }
      await ctx.models.Tenant.update({ bed_id: null, room_id: null }, { where: { id: staleIds } });
    }
    const tenants = allTenants.filter((t) => !['inactive', 'moved_out'].includes(String(t.status || '').toLowerCase()));
    const users = await userNames(tenants.map((t) => t.user_id));
    const json = room.toJSON();
    const bedNumber = new Map((json.beds || []).map((b) => [b.id, b.bed_number]));

    const occupants = tenants.map((t) => {
      const user = users.get(t.user_id);
      const name = t.full_name || (user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : '');
      return {
        id: t.id,
        full_name: name || 'Unnamed tenant',
        gender: t.gender,
        date_of_birth: t.date_of_birth,
        photo: t.photo || user?.avatar || null,
        phone: user?.phone || t.alternate_phone || null,
        email: user?.email || null,
        bed_id: t.bed_id,
        bed_number: t.bed_id ? bedNumber.get(t.bed_id) : null,
        move_in_date: t.move_in_date,
        monthly_rent: t.monthly_rent,
        deposit_amount: t.deposit_amount,
        occupation: t.company || t.college || null,
        is_student: t.is_student,
        status: t.status,
      };
    });

    const byBed = new Map(occupants.filter((o) => o.bed_id).map((o) => [o.bed_id, o]));
    json.beds = (json.beds || [])
      .sort((a, b) => String(a.bed_number).localeCompare(String(b.bed_number), undefined, { numeric: true }))
      .map((bed) => ({ ...bed, occupant: byBed.get(bed.id) || null }));
    json.capacity = capacityFor(json.room_type, json.sharing_type);
    json.hostel = hostel
      ? { id: hostel.id, name: hostel.name, logo: hostel.logo, total_floors: hostel.total_floors, city: hostel.city }
      : null;
    json.occupants = occupants;
    const [withName] = await withDeactivatedBy([json]);
    return success(res, withName);
  } catch (err) {
    next(err);
  }
};

const deleteRoomWithArchive = async ({ ctx, room, t }) => {
  const BedModel = ctx?.models?.Bed || Bed;
  const TenantModel = ctx?.models?.Tenant || masterDb.Tenant;
  const RentModel = ctx?.models?.RentPayment || masterDb.RentPayment;
  const { Op } = require('sequelize');
  const today = new Date().toISOString().slice(0, 10);

  const beds = await BedModel.findAll({ where: { room_id: room.id }, transaction: t });
  const bedIds = beds.map((b) => b.id);

  const tenantWhere = bedIds.length
    ? { [Op.or]: [{ bed_id: { [Op.in]: bedIds } }, { room_id: room.id, status: 'active' }] }
    : { room_id: room.id, status: 'active' };
  const tenants = await TenantModel.findAll({ where: tenantWhere, transaction: t });

  if (tenants.length) {
    const tenantIds = tenants.map((ten) => ten.id);
    if (RentModel) {
      await RentModel.destroy({
        where: {
          tenant_id: { [Op.in]: tenantIds },
          status: { [Op.in]: ['pending', 'overdue'] },
        },
        transaction: t,
      });
    }
    for (const ten of tenants) {
      await ten.update(
        {
          status: 'inactive',
          bed_id: null,
          room_id: null,
          vacate_date: ten.vacate_date || today,
        },
        { transaction: t }
      );
    }
  }

  if (bedIds.length) {
    await BedModel.destroy({ where: { id: bedIds }, transaction: t });
  }
  await room.destroy({ transaction: t });
  return { archivedTenants: tenants.length };
};

exports.remove = async (req, res, next) => {
  try {
    const hostelId = req.query.hostelId ? Number(req.query.hostelId) : null;
    const ctx = hostelId ? await getModelsForHostel(hostelId) : null;
    const RoomModel = ctx?.models?.Room || Room;
    const room = await RoomModel.findByPk(req.params.id);
    if (!room) return error(res, 'Room not found', 404);
    const ownedIds = await require('../helpers/hostelAccess').hostelIdsFor(req);
    if (ownedIds && !ownedIds.includes(Number(room.hostel_id))) {
      return error(res, 'This PG is not yours', 403);
    }
    const hostelIdForMedia = room.hostel_id;
    const roomId = room.id;
    const t = await (ctx?.sequelize || masterDb.sequelize).transaction();
    let result;
    try {
      result = await deleteRoomWithArchive({ ctx, room, t });
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
    await PropertyMedia.destroy({ where: { hostel_id: hostelIdForMedia, room_id: roomId } });
    require('../services/listingProjection').refreshListingProjection(hostelIdForMedia).catch(() => {});
    return success(res, result, 'Room deleted, tenants archived, and pending dues cleared');
  } catch (err) {
    next(err);
  }
};

exports.removeFloor = async (req, res, next) => {
  try {
    const hostelId = Number(req.query.hostelId || req.body?.hostel_id || req.body?.hostelId);
    const floorNumber = Number(req.params.floorNumber);
    if (!hostelId || !Number.isFinite(floorNumber)) {
      return error(res, 'hostelId and floorNumber are required', 422);
    }
    const ownedIds = await require('../helpers/hostelAccess').hostelIdsFor(req);
    if (ownedIds && !ownedIds.includes(hostelId)) {
      return error(res, 'This PG is not yours', 403);
    }
    const ctx = await getModelsForHostel(hostelId);
    const RoomModel = ctx?.models?.Room || Room;
    const rooms = await RoomModel.findAll({
      where: { hostel_id: hostelId, floor: floorNumber },
    });
    if (!rooms.length) {
      return error(res, `No rooms found on floor ${floorNumber}`, 404);
    }
    const roomIds = rooms.map((r) => r.id);
    const t = await (ctx?.sequelize || masterDb.sequelize).transaction();
    let archivedTenants = 0;
    try {
      for (const room of rooms) {
        const resRoom = await deleteRoomWithArchive({ ctx, room, t });
        archivedTenants += resRoom.archivedTenants;
      }
      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
    await PropertyMedia.destroy({ where: { hostel_id: hostelId, room_id: roomIds } });
    require('../services/listingProjection').refreshListingProjection(hostelId).catch(() => {});
    return success(
      res,
      { deletedRooms: rooms.length, archivedTenants },
      `Floor ${floorNumber} deleted (${rooms.length} rooms, ${archivedTenants} tenants archived)`
    );
  } catch (err) {
    next(err);
  }
};

exports.getVacant = async (req, res, next) => {
  try {
    const hostelId = req.query.hostelId ? Number(req.query.hostelId) : null;
    const mine = await require('../helpers/hostelAccess').hostelIdsFor(req);

    if (hostelId) {
      if (mine && !mine.includes(hostelId)) return error(res, 'This PG is not yours', 403);
      const ctx = await getModelsForHostel(hostelId);
      if (!ctx.hostel) return error(res, 'Hostel not found', 404);

      const where = { status: 'vacant', ...(ctx.isolated ? {} : { hostel_id: hostelId }) };
      const rooms = await ctx.models.Room.findAll({
        where,
        include: [{ model: ctx.models.Bed, as: 'beds', required: false }],
        order: [['room_number', 'ASC']],
      });
      return success(res, rooms);
    }

    const where = { status: 'vacant', ...(mine ? { hostel_id: mine.length ? mine : [0] } : {}) };
    if (req.query.floor) where.floor = req.query.floor;
    const rooms = await Room.findAll({
      where,
      include: [
        { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
        { model: Bed, as: 'beds' },
      ],
      order: [['room_number', 'ASC']],
    });
    return success(res, rooms);
  } catch (err) {
    next(err);
  }
};

const ownRoom = async (req) => (await require('../helpers/deskDb').findOne(req, 'Room', req.params.id))?.row || null;

exports.listAssets = async (req, res, next) => {
  try {
    const room = await ownRoom(req);
    if (!room) return error(res, 'Room not found', 404);
    const rows = await require('../models').RoomAsset.findAll({
      where: { room_id: room.id, hostel_id: room.hostel_id },
      order: [['name', 'ASC']],
    });
    return success(res, rows);
  } catch (err) { next(err); }
};

exports.addAsset = async (req, res, next) => {
  try {
    const room = await ownRoom(req);
    if (!room) return error(res, 'Room not found', 404);
    const name = String(req.body.name || '').trim();
    if (!name) return error(res, 'name is required', 422);
    const row = await require('../models').RoomAsset.create({
      hostel_id: room.hostel_id,
      room_id: room.id,
      name: name.slice(0, 120),
      category: String(req.body.category || 'other').slice(0, 40),
      serial_no: req.body.serial_no || null,
      warranty_until: req.body.warranty_until || null,
      notes: req.body.notes || null,
    });
    return created(res, row, 'Asset saved');
  } catch (err) { next(err); }
};
