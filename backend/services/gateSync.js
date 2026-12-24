const { Op } = require('sequelize');
const dayjs = require('dayjs');
const logger = require('../config/logger');
const { rentStanding, userCommand, userCommands, deviceName, normalizePin } = require('./gateRules');
const { getHostelConnection } = require('./hostelDatabase');

const master = () => require('../models');

const opsFor = async (hostel) => {
  if (!hostel?.database_name) return master();
  const conn = await getHostelConnection(hostel.database_name);
  return conn.models;
};

const displayName = (person, fallback) => deviceName(
  person?.full_name
  || [person?.first_name, person?.last_name].filter(Boolean).join(' ')
  || fallback
);

const standingFor = async (ops, hostelId, personType, personId) => {
  if (personType === 'staff') {
    const staff = await ops.Staff.findByPk(personId);
    if (!staff || Number(staff.hostel_id) !== Number(hostelId) || staff.status !== 'active') {
      return { access: 'removed', reason: 'Staff is not active at this PG', standing: { state: 'clear' }, name: 'Staff' };
    }
    const user = await master().User.findByPk(staff.user_id, { attributes: ['first_name', 'last_name'] });
    return {
      access: 'open',
      reason: null,
      standing: { state: 'clear', due: null, owing: 0, payBy: null },
      name: displayName(user, 'Staff'),
    };
  }

  const tenant = await ops.Tenant.findByPk(personId);
  if (!tenant || Number(tenant.hostel_id) !== Number(hostelId) || tenant.status !== 'active') {
    return { access: 'removed', reason: 'Resident is not active at this PG', standing: { state: 'clear' }, name: 'Resident' };
  }
  const invoices = await ops.RentPayment.findAll({
    where: { tenant_id: tenant.id, hostel_id: hostelId, status: { [Op.ne]: 'cancelled' } },
    attributes: ['status', 'due_date', 'total_amount', 'paid_amount'],
  });
  const standing = rentStanding(invoices.map((row) => row.toJSON()));
  const name = displayName(tenant, 'Resident');
  if (standing.state === 'hold') {
    return {
      access: 'hold',
      reason: `Rent due ${standing.due} is unpaid after the 3-day grace`,
      standing,
      name,
    };
  }
  return { access: 'open', reason: null, standing, name };
};

/**
 * This reader has no 0-minute value. Duplicate Punch Period is null or 1–999 minutes.
 * Sending 0 makes the reader keep a minute timer, so those commands are dropped.
 */
const REPEAT_SCAN_COMMANDS = [
  'SET OPTIONS AlarmReRec=0',
  'SET OPTIONS DupPunchPeriod=0',
];

const allowRepeatScans = async (device) => {
  const { GateCommand } = master();
  await GateCommand.update(
    { state: 'failed' },
    {
      where: {
        device_id: device.id,
        body: { [Op.in]: REPEAT_SCAN_COMMANDS },
        state: 'pending',
      },
    },
  );
};

const commandSlot = (body) => {
  const text = String(body || '');
  if (/^DATA (?:UPDATE|DELETE) userauthorize\b/i.test(text)) return 'userauthorize';
  if (/^DATA (?:UPDATE|DELETE) USERINFO\b/i.test(text)) return 'userinfo';
  return text.slice(0, 32);
};

const cancelOppositePendingCommands = async (pass, access) => {
  const { GateCommand } = master();
  await GateCommand.update(
    { state: 'failed' },
    {
      where: {
        pass_id: pass.id,
        state: 'pending',
        kind: { [Op.ne]: access },
      },
    },
  );
};

const queueCommand = async (pass, kind, body) => {
  const { GateCommand } = master();
  const pending = await GateCommand.findOne({ where: { pass_id: pass.id, state: 'pending', body } });
  if (pending) {
    if (pending.body !== body || pending.kind !== kind) {
      await pending.update({ body, kind });
    }
    return 'pending';
  }
  const slot = commandSlot(body);
  const recentAcked = await GateCommand.findAll({
    where: { pass_id: pass.id, state: 'acked' },
    order: [['id', 'DESC']],
    limit: 10,
  });
  const lastForSlot = recentAcked.find((row) => commandSlot(row.body) === slot);
  if (lastForSlot && lastForSlot.body === body) {
    return 'acked';
  }
  await GateCommand.create({
    hostel_id: pass.hostel_id,
    device_id: pass.device_id,
    pass_id: pass.id,
    kind,
    body,
    state: 'pending',
  });
  if (pass.sync_state !== 'pending') await pass.update({ sync_state: 'pending' });
  return 'queued';
};

const isManualHoldReason = (reason) => {
  const text = String(reason || '').trim();
  if (!text) return false;
  if (/manually restricted/i.test(text)) return true;
  if (/^Rent due .* unpaid after the 3-day grace/i.test(text)) return false;
  if (/^Deleted on the reader/i.test(text)) return false;
  if (/^Removed from the gate/i.test(text)) return false;
  return true;
};

const hasActiveExemption = (pass, today = new Date()) => {
  if (!pass?.exemption_until) return false;
  const now = dayjs(today).startOf('day');
  const until = dayjs(pass.exemption_until).startOf('day');
  return until.isValid() && !now.isAfter(until);
};

const syncPass = async (pass, decision) => {
  let access = decision.access;
  let reason = access === 'hold' ? decision.reason : null;
  let clearExemption = false;
  if (access === 'hold' && pass.exemption_until) {
    if (hasActiveExemption(pass)) {
      access = 'open';
      reason = null;
    } else {
      clearExemption = true;
    }
  }
  if (pass.access === 'hold' && isManualHoldReason(pass.hold_reason) && access !== 'removed') {
    access = 'hold';
    reason = pass.hold_reason;
  }
  const previousAccess = pass.access;
  const updates = {};
  if (pass.access !== access) updates.access = access;
  if (pass.hold_reason !== reason) updates.hold_reason = reason;
  if (clearExemption) updates.exemption_until = null;
  if (Object.keys(updates).length) {
    updates.sync_state = 'pending';
    await pass.update(updates);
    const outbox = require('./vitaEyeOutbox');
    if (previousAccess !== pass.access) {
      outbox.emitGateEvent(pass, 'gate.access_changed', { previousAccess }).catch(() => {});
    }
    if (clearExemption) {
      outbox.emitGateEvent(pass, 'gate.exemption_expired').catch(() => {});
    }
  }
  await cancelOppositePendingCommands(pass, access);
  let allAcked = true;
  for (const body of userCommands(pass.pin, decision.name, access)) {
    const result = await queueCommand(pass, access, body);
    if (result !== 'acked') allAcked = false;
  }
  if (allAcked && pass.sync_state !== 'acked') {
    await pass.update({ sync_state: 'acked' });
  }
};

const syncPerson = async (hostelId, personType, personId) => {
  const { Hostel, GatePass } = master();
  const hostel = await Hostel.findByPk(hostelId);
  if (!hostel) return;
  const passes = await GatePass.findAll({ where: { hostel_id: hostelId, person_type: personType, person_id: personId } });
  if (!passes.length) return;
  const ops = await opsFor(hostel);
  const decision = await standingFor(ops, hostelId, personType, personId);
  for (const pass of passes) {
    await syncPass(pass, decision);
  }
};

const syncHostel = async (hostelId) => {
  const { GateDevice, GatePass, Hostel } = master();
  const hostel = await Hostel.findByPk(hostelId);
  if (hostel) {
    const ops = await opsFor(hostel);
    const devices = await GateDevice.findAll({ where: { hostel_id: hostelId } });
    const tenantWhere = { status: 'active', bio_id: { [Op.ne]: null } };
    const tenants = await ops.Tenant.findAll({ where: tenantWhere, attributes: ['id'] });
    const staff = ops.Staff
      ? await ops.Staff.findAll({ where: { status: 'active', bio_id: { [Op.ne]: null } }, attributes: ['id'] })
      : [];
    for (const device of devices) {
      await allowRepeatScans(device);
      for (const tenant of tenants) {
        const existing = await GatePass.findOne({
          where: { device_id: device.id, person_type: 'resident', person_id: tenant.id },
        });
        if (!existing) {
          await issuePass({ hostelId, deviceId: device.id, personType: 'resident', personId: tenant.id }).catch((err) => {
            logger.warn(`Gate pass for tenant ${tenant.id} on ${device.serial} skipped: ${err.message}`);
          });
        }
      }
      for (const member of staff) {
        const existing = await GatePass.findOne({
          where: { device_id: device.id, person_type: 'staff', person_id: member.id },
        });
        if (!existing) {
          await issuePass({ hostelId, deviceId: device.id, personType: 'staff', personId: member.id }).catch((err) => {
            logger.warn(`Gate pass for staff ${member.id} on ${device.serial} skipped: ${err.message}`);
          });
        }
      }
    }
  }
  const passes = await GatePass.findAll({ where: { hostel_id: hostelId } });
  const seen = new Set();
  for (const pass of passes) {
    const key = `${pass.person_type}:${pass.person_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await syncPerson(hostelId, pass.person_type, pass.person_id);
  }
};

const syncAll = async () => {
  const { GateDevice } = master();
  const { note } = require('./jobHealth');
  const devices = await GateDevice.findAll({ attributes: ['hostel_id'] });
  const hostelIds = [...new Set(devices.map((row) => row.hostel_id))];
  let lastErr = null;
  for (const hostelId of hostelIds) {
    try {
      await syncHostel(hostelId);
    } catch (err) {
      lastErr = err;
      logger.warn(`Gate sync skipped for hostel ${hostelId}: ${err.message}`);
    }
  }
  await note('gate_sync', lastErr);
};

let timer = null;
const startGateScheduler = () => {
  const run = () => syncAll().catch((err) => logger.error(`Gate sync failed: ${err.message}`));
  run();
  timer = setInterval(run, 5 * 60 * 1000);
  timer.unref();
};

const issuePass = async ({ hostelId, deviceId, personType, personId }) => {
  const { GateDevice, GatePass } = master();
  const device = await GateDevice.findOne({ where: { id: deviceId, hostel_id: hostelId } });
  if (!device) {
    const err = new Error('Reader not found at this PG');
    err.statusCode = 404;
    throw err;
  }
  const hostel = await master().Hostel.findByPk(hostelId);
  const ops = await opsFor(hostel);
  const decision = await standingFor(ops, hostelId, personType, personId);
  if (decision.access === 'removed') {
    const err = new Error(decision.reason || 'This person cannot be added to the gate');
    err.statusCode = 422;
    throw err;
  }
  let pass = await GatePass.findOne({ where: { device_id: device.id, person_type: personType, person_id: personId } });
  if (!pass) {
    let pinValue = null;
    if (personType === 'resident') {
      const tenantRow = await ops.Tenant.findByPk(personId, { attributes: ['bio_id'] });
      if (tenantRow?.bio_id) pinValue = String(tenantRow.bio_id);
    } else if (personType === 'staff' && ops.Staff) {
      const staffRow = await ops.Staff.findByPk(personId, { attributes: ['bio_id'] });
      if (staffRow?.bio_id) pinValue = String(staffRow.bio_id);
    }
    if (!pinValue) {
      const pins = await GatePass.findAll({ where: { device_id: device.id }, attributes: ['pin'] });
      const next = pins.reduce((max, row) => Math.max(max, Number(row.pin) || 0), 1000) + 1;
      if (next > 999999999) {
        const err = new Error('This reader has no free face IDs');
        err.statusCode = 422;
        throw err;
      }
      pinValue = String(next);
    }
    pass = await GatePass.create({
      hostel_id: hostelId,
      device_id: device.id,
      person_type: personType,
      person_id: personId,
      pin: pinValue,
      access: decision.access,
      sync_state: 'pending',
      hold_reason: decision.access === 'hold' ? decision.reason : null,
    });
    require('./vitaEyeOutbox').emitGateEvent(pass, 'gate.access_changed', { previousAccess: null }).catch(() => {});
  }
  await syncPass(pass, decision);
  return pass.reload();
};

const removePass = async (pass) => {
  await syncPass(pass, { access: 'removed', reason: 'Removed from the gate', name: 'Resident', standing: { state: 'clear' } });
  return pass.reload();
};

const queuePurge = async (device, pin) => {
  const { GateCommand, GatePass } = master();
  const id = normalizePin(pin);
  if (!id) return;
  const known = await GatePass.findOne({ where: { device_id: device.id, pin: id } });
  if (known) return;
  const body = userCommand(id, 'Unknown', 'removed');
  const pending = await GateCommand.findOne({ where: { device_id: device.id, body, state: 'pending' } });
  if (pending) return;
  await GateCommand.create({
    hostel_id: device.hostel_id,
    device_id: device.id,
    pass_id: null,
    kind: 'purge',
    body,
    state: 'pending',
  });
};

const scannedAt = (value) => {
  const text = String(value || '').trim();
  const clock = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (clock) return new Date(`${clock[1]}T${clock[2]}+05:30`);
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.toDate() : new Date();
};

module.exports = {
  opsFor,
  standingFor,
  syncPerson,
  syncHostel,
  syncAll,
  startGateScheduler,
  issuePass,
  removePass,
  queuePurge,
  allowRepeatScans,
  cancelOppositePendingCommands,
  queueCommand,
  commandSlot,
  isManualHoldReason,
  scannedAt,
};
