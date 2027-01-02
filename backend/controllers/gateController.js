const { randomBytes } = require('crypto');
const { Op } = require('sequelize');
const config = require('../config');
const { success, error } = require('../utils/response');
const {
  Hostel, SupervisorHostel, Staff, User, GateDevice, GatePass, GateScan, GateCommand,
} = require('../models');
const {
  opsFor, issuePass, removePass, standingFor, syncPerson, hasActiveExemption, canExtend, canExtendAgain, indiaDate,
} = require('../services/gateSync');
const { rentStanding } = require('../services/gateRules');
const { readerOffline, commandsNeedingAttention } = require('../services/gateDesk');
const { snapshot: jobSnapshot } = require('../services/jobHealth');
const { createAuditLog } = require('../helpers/audit');

const pushTarget = () => {
  const port = String(config.port || 5001);
  let url;
  try {
    url = new URL(config.apiUrl);
  } catch {
    url = new URL(`http://127.0.0.1:${port}`);
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (local) url.port = port;
  const shownPort = url.port || (url.protocol === 'https:' ? '443' : '80');
  return { host: url.hostname, port: shownPort, origin: url.origin, local };
};

const ensureDeviceKey = async (device) => {
  if (device.device_key) return device;
  await device.update({ device_key: randomBytes(18).toString('hex') });
  return device;
};

const withPush = async (device) => {
  await ensureDeviceKey(device);
  const push = pushTarget();
  return { ...device.toJSON(), push_url: `${push.origin}/iclock/k/${device.device_key}/cdata` };
};

const allowedHostelIds = async (user) => {
  if (user.role === 'super_admin') return null;
  if (user.role === 'owner') {
    const rows = await Hostel.findAll({ where: { owner_id: user.id }, attributes: ['id'] });
    return rows.map((row) => row.id);
  }
  if (user.role === 'supervisor') {
    const rows = await SupervisorHostel.findAll({ where: { supervisor_id: user.id }, attributes: ['hostel_id'] });
    return rows.map((row) => row.hostel_id);
  }
  if (user.role === 'staff') {
    const staff = await Staff.findOne({ where: { user_id: user.id } });
    return staff ? [staff.hostel_id] : [];
  }
  return [];
};

const assertHostel = async (req, res, hostelId) => {
  const id = Number(hostelId);
  if (!id) {
    error(res, 'Choose a PG', 422);
    return null;
  }
  const allowed = await allowedHostelIds(req.user);
  if (allowed && !allowed.map(Number).includes(id)) {
    error(res, 'Forbidden', 403);
    return null;
  }
  const hostel = await Hostel.findByPk(id);
  if (!hostel) {
    error(res, 'PG not found', 404);
    return null;
  }
  return hostel;
};

const { mapLimit } = require('../utils/mapLimit');

const rosterFor = async (hostel) => {
  const ops = await opsFor(hostel);
  const tenants = await ops.Tenant.findAll({
    where: { hostel_id: hostel.id, status: 'active' },
    attributes: ['id', 'full_name', 'room_id', 'user_id'],
  });
  const staff = await ops.Staff.findAll({
    where: { hostel_id: hostel.id, status: 'active' },
    attributes: ['id', 'user_id', 'staff_role'],
  });
  const userIds = [...tenants, ...staff].map((row) => row.user_id).filter(Boolean);
  const users = userIds.length
    ? await User.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'first_name', 'last_name'] })
    : [];
  const names = new Map(users.map((user) => [user.id, `${user.first_name || ''} ${user.last_name || ''}`.trim()]));
  const tenantIds = tenants.map((tenant) => tenant.id);
  const roomIds = [...new Set(tenants.map((tenant) => tenant.room_id).filter(Boolean))];
  const rooms = roomIds.length && ops.Room
    ? await ops.Room.findAll({ where: { id: { [Op.in]: roomIds } }, attributes: ['id', 'room_number'] })
    : [];
  const roomNo = new Map(rooms.map((room) => [room.id, room.room_number]));
  const invoices = tenantIds.length
    ? await ops.RentPayment.findAll({
      where: { tenant_id: { [Op.in]: tenantIds }, status: { [Op.ne]: 'cancelled' } },
      attributes: ['tenant_id', 'status', 'due_date', 'total_amount', 'paid_amount'],
    })
    : [];
  const invoicesOf = new Map();
  invoices.forEach((invoice) => {
    const list = invoicesOf.get(invoice.tenant_id) || [];
    list.push(invoice);
    invoicesOf.set(invoice.tenant_id, list);
  });
  const people = [];
  for (const tenant of tenants) {
    people.push({
      person_type: 'resident',
      person_id: tenant.id,
      name: tenant.full_name || names.get(tenant.user_id) || `Resident ${tenant.id}`,
      detail: roomNo.get(tenant.room_id) ? `Room ${roomNo.get(tenant.room_id)}` : 'Resident',
      standing: rentStanding(invoicesOf.get(tenant.id) || []),
    });
  }
  for (const member of staff) {
    people.push({
      person_type: 'staff',
      person_id: member.id,
      name: names.get(member.user_id) || `Staff ${member.id}`,
      detail: member.staff_role,
      standing: { state: 'clear', due: null, owing: 0, payBy: null },
    });
  }
  return people;
};

exports.overview = async (req, res, next) => {
  try {
    const allowed = await allowedHostelIds(req.user);
    const hostelRows = await Hostel.findAll({
      where: allowed ? { id: { [Op.in]: allowed.length ? allowed : [0] } } : {},
      attributes: ['id', 'name'],
      order: [['name', 'ASC']],
    });
    if (!hostelRows.length) {
      return success(res, { hostels: [], push: pushTarget(), devices: [], passes: [], people: [], scans: [] });
    }
    const requested = Number(req.query.hostelId) || hostelRows[0].id;
    const hostel = await assertHostel(req, res, requested);
    if (!hostel) return undefined;
    const now = Date.now();
    const devices = await Promise.all((await GateDevice.findAll({
      where: { hostel_id: hostel.id },
      order: [['name', 'ASC']],
    })).map(async (device) => {
      const row = await withPush(device);
      return { ...row, offline: readerOffline(row.last_seen_at, now) };
    }));
    const commandRows = await GateCommand.findAll({
      where: {
        hostel_id: hostel.id,
        // A refused command is sent again on every sync, so a real problem is always recent.
        [Op.or]: [{ state: 'pending' }, { updatedAt: { [Op.gte]: new Date(now - 48 * 60 * 60 * 1000) } }],
      },
      attributes: ['id', 'device_id', 'pass_id', 'kind', 'body', 'state', 'createdAt', 'updatedAt'],
      raw: true,
    });
    const doorRows = await GateCommand.findAll({
      where: { hostel_id: hostel.id, state: 'acked', body: { [Op.like]: 'DATA % userauthorize %' } },
      attributes: ['device_id'],
      group: ['device_id'],
      raw: true,
    });
    const stuck_commands = commandsNeedingAttention(commandRows, { doorReaders: new Set(doorRows.map((row) => row.device_id)), now })
      .map((row) => ({
        id: row.id,
        device_id: row.device_id,
        kind: row.kind,
        state: row.state,
        pin: String(row.body).match(/\bPIN=(\d+)/i)?.[1] || null,
        updated_at: row.updatedAt,
      }));
    const jobs = await jobSnapshot();
    const passes = await GatePass.findAll({ where: { hostel_id: hostel.id } });
    const scans = await GateScan.findAll({
      where: { hostel_id: hostel.id },
      order: [['scanned_at', 'DESC']],
      limit: 100,
    });
    const people = await rosterFor(hostel);
    const eyeGate = require('../services/vitaEyeGate');
    const eligibility = await eyeGate.eligibilityOf(hostel);
    if (eligibility.lapsed) {
      await eyeGate.noteLapseIfNeeded(hostel);
    }
    const preview = eligibility.can_enable || eligibility.stored
      ? await eyeGate.previewEnable(hostel)
      : { held: 0, allowed: 0, total: 0 };
    const statusOf = await eyeGate.enrollmentStatusesOf(hostel.id);
    const peopleWithEye = people.map((person) => {
      if (person.person_type !== 'resident') {
        return { ...person, vita_eye: { required: false, enrolled: true, staff_exempt: true } };
      }
      const status = statusOf(person.person_id);
      const pass = passes.find((row) => row.person_type === 'resident' && Number(row.person_id) === Number(person.person_id) && row.access !== 'removed');
      const flags = eyeGate.flagsOf(pass);
      return {
        ...person,
        vita_eye: {
          required: eligibility.active,
          enrolled: status.enrolled,
          face_count: status.face_count,
          pending: eligibility.active && !status.enrolled,
        },
        hold_flags: flags,
        gate_chip: flags.manual
          ? 'Manual Hold'
          : (person.standing?.state === 'hold' ? 'Rent Hold' : (eligibility.active && !status.enrolled ? 'Vita Eye Pending (Gate Blocked)' : (eligibility.active && status.enrolled ? 'Vita Eye Ready' : null))),
      };
    });
    return success(res, {
      hostel_id: hostel.id,
      hostels: hostelRows,
      push: pushTarget(),
      devices,
      passes,
      people: peopleWithEye,
      scans,
      stuck_commands,
      jobs,
      vita_eye_gate: {
        enabled: eligibility.stored,
        active: eligibility.active,
        can_enable: eligibility.can_enable,
        gate: eligibility.gate,
        vita_eye: eligibility.vita_eye,
        lapsed: eligibility.lapsed,
        warning: eligibility.lapsed
          ? 'Vita Eye plan is not active. The Require Vita Eye before Gate Access rule is paused so residents are not locked out. Restore Gold to enforce it again.'
          : null,
        preview,
      },
    });
  } catch (err) {
    return next(err);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    const hostel = await assertHostel(req, res, req.body.hostel_id || req.query.hostelId);
    if (!hostel) return undefined;
    if (typeof req.body.require_vita_eye_before_gate !== 'boolean') {
      return error(res, 'Set require_vita_eye_before_gate to true or false', 422);
    }
    const eyeGate = require('../services/vitaEyeGate');
    const result = await eyeGate.applyRule({
      hostel,
      enabled: req.body.require_vita_eye_before_gate,
      user: req.user,
      req,
    });
    return success(res, {
      require_vita_eye_before_gate: result.enabled,
      summary: result.summary,
      eligibility: result.eligibility,
    }, result.enabled
      ? `Vita Eye is now required before gate access. ${result.summary.held} resident(s) held, ${result.summary.allowed} allowed.`
      : 'Vita Eye is no longer required before gate access. Rent and manual holds stay in place.');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    return next(err);
  }
};

exports.createDevice = async (req, res, next) => {
  try {
    const hostel = await assertHostel(req, res, req.body.hostel_id);
    if (!hostel) return undefined;
    const name = String(req.body.name || '').trim().slice(0, 80);
    const serial = String(req.body.serial || '').trim().toUpperCase();
    if (!name) return error(res, 'Name the reader, for example Main gate', 422);
    if (!/^[A-Z0-9]{4,32}$/.test(serial)) {
      return error(res, 'Enter the serial number printed on the eSSL reader', 422);
    }
    const taken = await GateDevice.findOne({ where: { serial } });
    if (taken) return error(res, 'That reader is already linked to a PG', 409);
    const device = await GateDevice.create({
      hostel_id: hostel.id,
      name,
      serial,
      device_key: randomBytes(18).toString('hex'),
    });
    return success(res, await withPush(device), 'Reader added. Point its cloud server at the URL below, then issue a face ID.');
  } catch (err) {
    return next(err);
  }
};

exports.issue = async (req, res, next) => {
  try {
    const device = await GateDevice.findByPk(req.params.id);
    if (!device) return error(res, 'Reader not found', 404);
    const hostel = await assertHostel(req, res, device.hostel_id);
    if (!hostel) return undefined;
    const personType = req.body.person_type === 'staff' ? 'staff' : 'resident';
    const personId = Number(req.body.person_id);
    if (!personId) return error(res, 'Choose a person from this PG', 422);
    const pass = await issuePass({ hostelId: hostel.id, deviceId: device.id, personType, personId });
    return success(res, pass, `Face ID ${pass.pin}. On the reader, add a user with this ID and capture the face.`);
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    return next(err);
  }
};

exports.remove = async (req, res, next) => {
  try {
    const pass = await GatePass.findByPk(req.params.id);
    if (!pass) return error(res, 'Face ID not found', 404);
    const hostel = await assertHostel(req, res, pass.hostel_id);
    if (!hostel) return undefined;
    await removePass(pass);
    return success(res, pass, 'Face ID removed. The reader deletes it on the next check-in.');
  } catch (err) {
    return next(err);
  }
};

exports.faceLogs = async (req, res, next) => {
  try {
    const allowed = await allowedHostelIds(req.user);
    const where = {};
    if (req.query.hostelId) {
      where.hostel_id = Number(req.query.hostelId);
    } else if (allowed) {
      where.hostel_id = { [Op.in]: allowed.length ? allowed : [0] };
    }

    const scans = await GateScan.findAll({
      where,
      include: [{ model: GateDevice, as: 'device', attributes: ['id', 'name'], required: false }],
      order: [['id', 'DESC']],
      limit: 40,
    });

    const byHostel = new Map();
    scans.forEach((scan) => {
      if (!byHostel.has(scan.hostel_id)) byHostel.set(scan.hostel_id, []);
      byHostel.get(scan.hostel_id).push(scan);
    });

    const people = new Map();
    const scanHostels = byHostel.size
      ? await Hostel.findAll({ where: { id: { [Op.in]: [...byHostel.keys()] } } })
      : [];
    await mapLimit(scanHostels, async (hostel) => {
      const hostelId = hostel.id;
      const rows = byHostel.get(hostelId) || [];
      const ops = await opsFor(hostel);
      const residentIds = rows.filter((row) => row.person_type === 'resident' && row.person_id).map((row) => row.person_id);
      const staffIds = rows.filter((row) => row.person_type === 'staff' && row.person_id).map((row) => row.person_id);
      const tenants = residentIds.length
        ? await ops.Tenant.findAll({
          where: { id: { [Op.in]: residentIds } },
          include: [{ model: ops.Room, as: 'room', attributes: ['room_number'], required: false }],
        })
        : [];
      const staffRows = staffIds.length
        ? await ops.Staff.findAll({ where: { id: { [Op.in]: staffIds } }, attributes: ['id', 'user_id', 'staff_role', 'designation', 'first_name', 'last_name'] })
        : [];
      const userIds = staffRows.map((row) => row.user_id).filter(Boolean);
      const users = userIds.length
        ? await User.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'role', 'first_name', 'last_name'] })
        : [];
      const userById = new Map(users.map((user) => [user.id, user]));
      tenants.forEach((tenant) => people.set(`${hostelId}:resident:${tenant.id}`, tenant));
      staffRows.forEach((member) => {
        const user = userById.get(member.user_id);
        const name = user
          ? `${user.first_name || ''} ${user.last_name || ''}`.trim()
          : `${member.first_name || ''} ${member.last_name || ''}`.trim();
        people.set(`${hostelId}:staff:${member.id}`, {
          member,
          name,
          admin: Boolean(user && ['super_admin', 'owner', 'supervisor'].includes(user.role)),
        });
      });
    });

    const logs = scans.map((scan) => {
      const key = `${scan.hostel_id}:${scan.person_type}:${scan.person_id}`;
      const match = people.get(key);
      let name = `Face ${scan.pin}`;
      let roomOrDesignation = scan.device?.name || 'Reader';
      if (scan.person_type === 'resident' && match) {
        name = match.full_name || name;
        roomOrDesignation = match.room?.room_number ? `Room ${match.room.room_number}` : roomOrDesignation;
      } else if (scan.person_type === 'staff' && match) {
        name = match.name || `${match.member?.first_name || ''} ${match.member?.last_name || ''}`.trim() || name;
        const role = String(match.member?.staff_role || match.member?.designation || '');
        const admin = /admin|owner|supervisor|manager/i.test(role) || match.admin;
        roomOrDesignation = admin ? 'Admin' : 'Staff';
      }
      return {
        id: scan.id,
        name,
        person_type: scan.person_type || 'unknown',
        room_or_designation: roomOrDesignation,
        label: scan.result,
        restricted: scan.result !== 'opened',
        allowed: scan.result === 'opened',
        gate: scan.device?.name || 'Reader',
        pin: scan.pin,
        created_at: scan.scanned_at,
      };
    });

    return success(res, { logs });
  } catch (err) {
    return next(err);
  }
};

const MAX_EXTENSION_DAYS = 90;

/** Reads "days" or "until_date" from the request. Returns { until, days } or { message }. */
const extensionPeriod = (body) => {
  const dayjs = require('dayjs');
  const today = dayjs(indiaDate());
  const rawDays = body?.days;
  const rawUntil = String(body?.until_date || '').trim();
  if (rawUntil) {
    const parsed = dayjs(rawUntil);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawUntil) || parsed.format('YYYY-MM-DD') !== rawUntil) {
      return { message: 'Enter a valid date (YYYY-MM-DD)' };
    }
    const days = parsed.diff(today, 'day');
    if (days < 0) return { message: 'Extension date cannot be in the past' };
    if (days > MAX_EXTENSION_DAYS) return { message: `Choose a date within ${MAX_EXTENSION_DAYS} days` };
    return { until: rawUntil, days };
  }
  if (rawDays === undefined || rawDays === null || String(rawDays).trim() === '') {
    return { message: 'Enter either number of days or an extension date' };
  }
  const days = Number(rawDays);
  if (!Number.isInteger(days) || days < 1 || days > MAX_EXTENSION_DAYS) {
    return { message: `Enter a valid number of days (1 to ${MAX_EXTENSION_DAYS})` };
  }
  return { until: today.add(days, 'day').format('YYYY-MM-DD'), days };
};

/** A PG can have more than one reader. Extra time belongs to the person, so it covers every pass. */
const passesOfPerson = (pass) => GatePass.findAll({
  where: { hostel_id: pass.hostel_id, person_type: pass.person_type, person_id: pass.person_id },
});

exports.extend = async (req, res, next) => {
  try {
    const dayjs = require('dayjs');
    const pass = await GatePass.findByPk(req.params.id);
    if (!pass) return error(res, 'Gate pass not found', 404);
    if (!(await assertHostel(req, res, pass.hostel_id))) return undefined;
    const period = extensionPeriod(req.body);
    if (period.message) return error(res, period.message, 422);
    const { until, days } = period;

    // Settle payments and expiry first, so the checks below see today's position.
    await syncPerson(pass.hostel_id, pass.person_type, pass.person_id);
    await pass.reload();
    if (hasActiveExemption(pass)) {
      return error(res, `Access is already extended until ${dayjs(pass.exemption_until).format('DD/MM/YYYY')}`, 422);
    }
    const flags = require('../services/vitaEyeGate').flagsOf(pass);
    if (pass.access !== 'hold') {
      return error(res, 'This person is not restricted for unpaid rent, so there is nothing to extend', 422);
    }
    if (flags.manual) {
      return error(res, 'This tenant was restricted by staff. Press Allow Access first, then extend if rent is still due', 422);
    }
    if (flags.vita_eye) {
      return error(res, 'Vita Eye face enrollment is not complete. Extra time for rent will not open the gate', 422);
    }
    const again = Boolean(pass.exemption_used);
    if (again && !canExtendAgain(req.user.role)) {
      return error(res, 'Extra time was already given for this due. Only the owner can give it again', 422);
    }
    if (!canExtend(pass, req.user.role)) return error(res, 'Access cannot be extended for this person', 422);

    const before = { access: pass.access, exemption_until: pass.exemption_until, hold_reason: pass.hold_reason };
    for (const row of await passesOfPerson(pass)) {
      await row.update({ exemption_until: until, exemption_used: true, sync_state: 'pending' });
    }
    await syncPerson(pass.hostel_id, pass.person_type, pass.person_id);
    const freshPass = await pass.reload();

    await createAuditLog({
      userId: req.user.id,
      action: 'GATE_EXTEND',
      entityType: 'gate_pass',
      entityId: pass.id,
      oldValues: before,
      newValues: { access: freshPass.access, exemption_until: until, days, pin: pass.pin, reason: again ? 'Repeat rent exemption by owner' : 'One-time rent exemption' },
      req,
    });
    if (freshPass.access !== 'open') {
      return success(res, { pass: freshPass, days, until_date: until }, `Still restricted: ${freshPass.hold_reason}`);
    }
    require('../services/vitaEyeOutbox').emitGateEvent(freshPass, 'gate.exemption_granted').catch(() => {});
    return success(res, { pass: freshPass, days, until_date: until }, `Access extended until ${dayjs(until).format('DD/MM/YYYY')}. The reader will update shortly`);
  } catch (err) {
    return next(err);
  }
};

/** Ends extra time early. Unlike a manual restriction, paying the due still opens the gate by itself. */
exports.endExtension = async (req, res, next) => {
  try {
    const pass = await GatePass.findByPk(req.params.id);
    if (!pass) return error(res, 'Gate pass not found', 404);
    if (!(await assertHostel(req, res, pass.hostel_id))) return undefined;
    if (!hasActiveExemption(pass)) return error(res, 'There is no extension to end', 422);
    const before = { access: pass.access, exemption_until: pass.exemption_until };
    for (const row of await passesOfPerson(pass)) {
      await row.update({ exemption_until: null, sync_state: 'pending' });
    }
    await syncPerson(pass.hostel_id, pass.person_type, pass.person_id);
    const freshPass = await pass.reload();
    await createAuditLog({
      userId: req.user.id,
      action: 'GATE_EXTEND_END',
      entityType: 'gate_pass',
      entityId: pass.id,
      oldValues: before,
      newValues: { access: freshPass.access, exemption_until: null, pin: pass.pin },
      req,
    });
    return success(res, { pass: freshPass }, freshPass.access === 'hold'
      ? 'Extension ended. The gate is restricted until the due is paid'
      : 'Extension ended. No rent is overdue, so access stays open');
  } catch (err) {
    return next(err);
  }
};

exports.setAccess = async (req, res, next) => {
  try {
    const pass = await GatePass.findByPk(req.params.id);
    if (!pass) return error(res, 'Gate pass not found', 404);
    if (!(await assertHostel(req, res, pass.hostel_id))) return undefined;
    const access = String(req.body?.access || '').trim().toLowerCase();
    if (!['open', 'hold'].includes(access)) {
      return error(res, 'access must be open or hold', 422);
    }
    const note = String(req.body?.reason || '').trim();
    const reason = access === 'hold'
      ? (note || 'Manually restricted by management')
      : null;
    const before = { access: pass.access, hold_reason: pass.hold_reason, exemption_until: pass.exemption_until };
    const eyeGate = require('../services/vitaEyeGate');
    const hostelForRule = await Hostel.findByPk(pass.hostel_id);
    const ownerOverride = ['super_admin', 'owner'].includes(req.user.role);
    if (
      access === 'open'
      && pass.person_type === 'resident'
      && eyeGate.ruleActive(hostelForRule)
      && !(await eyeGate.isVitaEyeEnrollmentComplete(pass.hostel_id, pass.person_id))
      && !ownerOverride
    ) {
      return error(res, 'Vita Eye face enrollment is required before gate access. Only the owner can override this hold.', 403);
    }
    await pass.update({
      access,
      hold_reason: reason,
      ...(access === 'hold' ? { exemption_until: null, vita_eye_override: false } : {}),
      ...(access === 'open' && ownerOverride && eyeGate.ruleActive(hostelForRule)
        && !(await eyeGate.isVitaEyeEnrollmentComplete(pass.hostel_id, pass.person_id))
        ? { vita_eye_override: true }
        : {}),
      sync_state: 'pending',
    });
    const { opsFor, standingFor, cancelOppositePendingCommands, queueCommand, commandsForReader, ensureClosedZone } = require('../services/gateSync');
    const { userCommands } = require('../services/gateRules');
    const hostel = await Hostel.findByPk(pass.hostel_id);
    let displayName = 'Resident';
    if (hostel) {
      const ops = await opsFor(hostel);
      const decision = await standingFor(ops, pass.hostel_id, pass.person_type, pass.person_id);
      if (decision?.name) displayName = decision.name;
    }
    await cancelOppositePendingCommands(pass, access);
    if (access === 'hold') await ensureClosedZone(pass.hostel_id, pass.device_id);
    for (const body of commandsForReader(pass.device_id, userCommands(pass.pin, displayName, access))) {
      await queueCommand(pass, access, body);
    }
    await syncPerson(pass.hostel_id, pass.person_type, pass.person_id);
    await createAuditLog({
      userId: req.user.id,
      action: 'GATE_ACCESS',
      entityType: 'gate_pass',
      entityId: pass.id,
      oldValues: before,
      newValues: { access, hold_reason: reason, note: note || null, vita_eye_override: Boolean(pass.vita_eye_override) },
      req,
    });
    const freshPass = await pass.reload();
    if (before.access !== freshPass.access) {
      require('../services/vitaEyeOutbox').emitGateEvent(freshPass, 'gate.access_changed', {
        previousAccess: before.access,
      }).catch(() => {});
    }
    if (access === 'open' && freshPass.access === 'hold') {
      return success(res, { pass: freshPass }, `Still restricted: ${freshPass.hold_reason}. ${canExtend(freshPass, req.user.role) ? 'Collect the due or press Extend.' : 'Collect the due to open the gate.'}`);
    }
    return success(res, { pass: freshPass }, access === 'open' ? 'Access allowed' : 'Access restricted');
  } catch (err) {
    return next(err);
  }
};

exports.unknownFaces = async (req, res, next) => {
  try {
    const hostel = await assertHostel(req, res, req.query.hostelId);
    if (!hostel) return undefined;
    return success(res, { faces: await require('../services/gateUnknown').listUnknown(hostel) });
  } catch (err) {
    return next(err);
  }
};

exports.setUnknownFaces = async (req, res, next) => {
  try {
    const hostel = await assertHostel(req, res, req.body?.hostel_id);
    if (!hostel) return undefined;
    const { access, faces } = req.body;
    if (!['open', 'hold'].includes(access)) return error(res, 'access must be open or hold', 422);
    if (!Array.isArray(faces) || !faces.length || faces.length > 1000) return error(res, 'Choose at least one face', 422);
    const done = await require('../services/gateUnknown').setUnknownAccess(hostel, faces, access);
    if (!done.length) return error(res, 'Nothing to change. Refresh the list and try again', 422);
    await createAuditLog({
      userId: req.user.id,
      action: access === 'hold' ? 'GATE_UNKNOWN_BLOCK' : 'GATE_UNKNOWN_ALLOW',
      entityType: 'hostel',
      entityId: hostel.id,
      newValues: { faces: done },
      req,
    });
    return success(res, { changed: done.length }, access === 'hold'
      ? `${done.length} unknown face(s) sent to the reader to be blocked`
      : `${done.length} face(s) sent to the reader to be allowed`);
  } catch (err) {
    return next(err);
  }
};

exports.alerts = async (req, res, next) => {
  try {
    const since = Number(req.query.since) || 0;
    const allowed = await allowedHostelIds(req.user);
    const where = { result: { [Op.in]: ['held', 'blocked', 'unknown'] } };
    if (since > 0) where.id = { [Op.gt]: since };
    if (allowed) where.hostel_id = { [Op.in]: allowed.length ? allowed : [0] };
    const scans = await GateScan.findAll({
      where,
      order: [['id', 'DESC']],
      limit: since > 0 ? 20 : 1,
    });
    const latest = scans[0]?.id || since;
    return success(res, { scans: since > 0 ? scans.reverse() : [], latest });
  } catch (err) {
    return next(err);
  }
};

exports.myStanding = async (req, res, next) => {
  try {
    const profile = (await require('../helpers/deskRecord').locateTenant(req.user.id))?.tenant;
    if (!profile) return error(res, 'No resident profile for this account', 404);
    const hostel = await Hostel.findByPk(profile.hostel_id);
    if (!hostel) return error(res, 'PG not found', 404);
    const ops = await opsFor(hostel);
    const branchTenant = ops.Tenant
      ? await ops.Tenant.findOne({ where: { user_id: req.user.id } })
      : null;
    const personId = branchTenant?.id || profile.id;
    const decision = await standingFor(ops, hostel.id, 'resident', personId);
    const passes = await GatePass.findAll({
      where: { hostel_id: hostel.id, person_type: 'resident', person_id: personId },
      attributes: ['id', 'access', 'hold_reason', 'pin', 'exemption_until', 'sync_state'],
    });
    let pendingVisitors = 0;
    if (ops.Visitor) {
      pendingVisitors = await ops.Visitor.count({
        where: { tenant_id: personId, status: 'pending' },
      });
    }
    return success(res, {
      access: decision.access,
      reason: decision.reason,
      standing: decision.standing,
      passes,
      pending_visitors: pendingVisitors,
    });
  } catch (err) {
    return next(err);
  }
};

exports.readerActivity = async (req, res, next) => {
  try {
    const { getModelsForHostels } = require('../helpers/hostelContext');
    const { hostelIdsFor } = require('../helpers/hostelAccess');
    const owned = await hostelIdsFor(req);
    const hostelIds = owned || [];
    const logs = [];
    const scans = hostelIds.length
      ? await GateScan.findAll({
        where: { hostel_id: { [Op.in]: hostelIds } },
        order: [['id', 'DESC']],
        limit: 30,
      })
      : [];
    const byHostel = new Map();
    scans.forEach((scan) => {
      const list = byHostel.get(scan.hostel_id) || [];
      list.push(scan);
      byHostel.set(scan.hostel_id, list);
    });
    const scanEntries = [...byHostel.entries()];
    const contexts = await getModelsForHostels(scanEntries.map(([hostelId]) => hostelId));
    await mapLimit(scanEntries, async ([, rows], index) => {
      const ctx = contexts[index];
      const pins = [...new Set(rows.map((scan) => Number(scan.pin)).filter((pin) => pin > 0))];
      const tenants = pins.length && ctx.models.Tenant
        ? await ctx.models.Tenant.findAll({
          where: { bio_id: { [Op.in]: pins } },
          include: [{ model: ctx.models.Room, as: 'room', attributes: ['room_number'], required: false }],
        })
        : [];
      const byBio = new Map(tenants.map((tenant) => [String(tenant.bio_id), tenant]));
      const staff = pins.length && ctx.models.Staff
        ? await ctx.models.Staff.findAll({
          where: {
            [Op.or]: [
              { bio_id: { [Op.in]: pins } },
              { extra_bio_id: { [Op.in]: pins } },
            ],
          },
        })
        : [];
      staff.forEach((member) => {
        const label = { full_name: [member.first_name, member.last_name].filter(Boolean).join(' '), room: { room_number: member.designation || 'Staff' } };
        if (member.bio_id) byBio.set(String(member.bio_id), label);
        if (member.extra_bio_id) byBio.set(String(member.extra_bio_id), label);
      });
      rows.forEach((scan) => {
        const tenant = byBio.get(String(scan.pin));
        const restricted = scan.result === 'held' || scan.result === 'blocked' || scan.result === 'unknown';
        logs.push({
          id: scan.id,
          name: tenant?.full_name || `Face ${scan.pin}`,
          room_or_designation: tenant?.room?.room_number ? `Room ${tenant.room.room_number}` : '—',
          restricted,
          allowed: scan.result === 'opened',
          label: scan.result,
          created_at: scan.scanned_at,
        });
      });
    });
    logs.sort((a, b) => b.id - a.id);
    return success(res, { logs: logs.slice(0, 30) });
  } catch (err) {
    return next(err);
  }
};
