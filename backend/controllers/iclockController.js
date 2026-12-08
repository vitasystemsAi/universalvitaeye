const crypto = require('crypto');
const { GateDevice, GateCommand, GatePass, GateScan, User } = require('../models');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { parseAttlog } = require('../services/gateRules');
const { queuePurge, scannedAt } = require('../services/gateSync');

const serialOf = (req) => String(req.query.SN || req.query.sn || '').trim().toUpperCase();

const keyMatches = (stored, given) => {
  if (!stored || !given) return false;
  const a = crypto.createHash('sha256').update(String(stored)).digest();
  const b = crypto.createHash('sha256').update(String(given)).digest();
  return crypto.timingSafeEqual(a, b);
};

const findDevice = async (req) => {
  const serial = serialOf(req);
  const deviceKey = String(req.params.deviceKey || '');
  if (!serial || !deviceKey) return null;
  const device = await GateDevice.findOne({ where: { serial } });
  if (!device || !keyMatches(device.device_key, deviceKey)) return null;
  await device.update({ last_seen_at: new Date() });
  return device;
};

const text = (res, body, status = 200) => {
  res.status(status).type('text/plain').send(body);
};

exports.handshake = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const sn = device.serial;
  text(res, [
    `GET OPTION FROM: ${sn}`,
    'ATTLOGStamp=None',
    'OPERLOGStamp=None',
    'ATTPHOTOStamp=None',
    'ErrorDelay=30',
    'Delay=5',
    'TransTimes=00:00;14:00',
    'TransInterval=1',
    'TransFlag=TransData AttLog\tOpLog\tAttPhoto\tEnrollUser\tChgUser\tEnrollFP\tChgFP\tFACE\tUserPic',
    'TimeZone=330',
    'Realtime=1',
    'Encrypt=None',
    'ReVerifyTime=0',
    'VerifyInterval=0',
    '',
  ].join('\n'));
};

const parseReaderPins = (body) => {
  const pins = new Set();
  for (const line of String(body || '').split(/\r?\n/)) {
    const match = line.match(/\bPIN=([0-9A-Za-z_-]+)/i);
    if (match && match[1]) pins.add(match[1].trim());
  }
  return [...pins];
};

const ADMIN_ROLES = ['super_admin', 'owner', 'supervisor'];

const staffForPin = async (device, pin) => {
  const bioId = Number(pin);
  if (!Number.isInteger(bioId) || bioId < 1) return null;
  const ctx = await getModelsForHostel(device.hostel_id);
  if (!ctx.models?.Staff) return null;
  const where = { bio_id: bioId, status: 'active' };
  if (!ctx.isolated) where.hostel_id = device.hostel_id;
  const staff = await ctx.models.Staff.findOne({ where });
  if (!staff) return null;
  const user = staff.user_id
    ? await User.findByPk(staff.user_id, { attributes: ['id', 'role', 'first_name', 'last_name'] })
    : null;
  const admin = Boolean(user && ADMIN_ROLES.includes(user.role))
    || /admin|owner|supervisor|manager/i.test(String(staff.designation || ''));
  return { staff, user, admin };
};

const keepStaffPass = async (device, pin, staff) => {
  const existing = await GatePass.findOne({
    where: { device_id: device.id, person_type: 'staff', person_id: staff.id },
  });
  if (existing) {
    await existing.update({ pin: String(pin), access: 'open', hold_reason: null, sync_state: 'acked' });
    return existing;
  }
  return GatePass.create({
    hostel_id: device.hostel_id,
    device_id: device.id,
    person_type: 'staff',
    person_id: staff.id,
    pin: String(pin),
    access: 'open',
    sync_state: 'acked',
  });
};

exports.cdata = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const table = String(req.query.table || '').toUpperCase();
  if (table === 'ATTLOG') {
    for (const row of parseAttlog(req.body)) {
      let pass = await GatePass.findOne({ where: { device_id: device.id, pin: row.pin } });
      if (!pass) {
        const known = await staffForPin(device, row.pin);
        if (known) pass = await keepStaffPass(device, row.pin, known.staff);
      }
      let result = 'unknown';
      let note = 'Face ID is not issued by Vita Stay. Removal was queued.';
      if (pass?.access === 'open') {
        result = 'opened';
        note = null;
      } else if (pass?.access === 'hold') {
        result = 'held';
        note = pass.sync_state === 'acked'
          ? 'Rent is unpaid after the 3-day grace. The gate stays shut.'
          : 'Rent is unpaid after the 3-day grace. The reader has not confirmed the hold yet.';
      } else if (pass?.access === 'removed') {
        result = 'blocked';
        note = 'This face ID is removed from the PG.';
      } else {
        await queuePurge(device, row.pin);
      }
      await GateScan.create({
        hostel_id: device.hostel_id,
        device_id: device.id,
        pin: row.pin,
        person_type: pass?.person_type || null,
        person_id: pass?.person_id || null,
        scanned_at: scannedAt(row.time),
        result,
        note,
      });
    }
  } else if (table === 'BIOPHOTO' || table === 'USERPIC' || table === 'OPERLOG') {
    const pins = parseReaderPins(req.body);
    if (pins.length) {
      const ctx = await getModelsForHostel(device.hostel_id);
      const BranchTenant = ctx.models.Tenant;
      for (const pin of pins) {
        const bioId = Number(pin);
        if (!Number.isInteger(bioId) || bioId < 1) continue;
        const tenant = await BranchTenant.findOne({
          where: ctx.isolated ? { bio_id: bioId } : { hostel_id: device.hostel_id, bio_id: bioId },
        });
        if (!tenant || tenant.status === 'moved_out') {
          const known = await staffForPin(device, pin);
          if (known) await keepStaffPass(device, pin, known.staff);
          continue;
        }
        const existing = await GatePass.findOne({
          where: { device_id: device.id, person_type: 'resident', person_id: tenant.id },
        });
        if (existing) {
          await existing.update({ pin: String(pin), access: 'open', sync_state: 'acked' });
        } else {
          await GatePass.create({
            hostel_id: device.hostel_id,
            device_id: device.id,
            person_type: 'resident',
            person_id: tenant.id,
            pin: String(pin),
            access: 'open',
            sync_state: 'acked',
          });
        }
      }
    }
  }
  text(res, 'OK');
};

exports.getrequest = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const command = await GateCommand.findOne({
    where: { device_id: device.id, state: 'pending' },
    order: [['id', 'ASC']],
  });
  if (!command) return text(res, 'OK');
  text(res, `C:${command.id}:${command.body}`);
};

exports.devicecmd = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const raw = String(req.body || '');
  const idMatch = raw.match(/(?:^|&|\n)ID=(\d+)/i) || String(req.query.ID || '').match(/^(\d+)$/);
  const returnMatch = raw.match(/(?:^|&)Return=(-?\d+)/i);
  if (idMatch) {
    const command = await GateCommand.findOne({ where: { id: Number(idMatch[1]), device_id: device.id } });
    const ok = !returnMatch || Number(returnMatch[1]) === 0;
    if (command) {
      await command.update({ state: ok ? 'acked' : 'failed' });
      if (ok && command.pass_id) {
        const pass = await GatePass.findByPk(command.pass_id);
        if (pass && pass.access === command.kind) await pass.update({ sync_state: 'acked' });
      }
    }
  } else if (table === 'BIOPHOTO' || table === 'USERPIC' || table === 'OPERLOG') {
    const pins = parseReaderPins(req.body);
    if (pins.length) {
      const ctx = await getModelsForHostel(device.hostel_id);
      const BranchTenant = ctx.models.Tenant;
      for (const pin of pins) {
        const bioId = Number(pin);
        if (!Number.isInteger(bioId) || bioId < 1) continue;
        const tenant = await BranchTenant.findOne({
          where: ctx.isolated ? { bio_id: bioId } : { hostel_id: device.hostel_id, bio_id: bioId },
        });
        if (!tenant || tenant.status === 'moved_out') {
          const known = await staffForPin(device, pin);
          if (known) await keepStaffPass(device, pin, known.staff);
          continue;
        }
        const existing = await GatePass.findOne({
          where: { device_id: device.id, person_type: 'resident', person_id: tenant.id },
        });
        if (existing) {
          await existing.update({ pin: String(pin), access: 'open', sync_state: 'acked' });
        } else {
          await GatePass.create({
            hostel_id: device.hostel_id,
            device_id: device.id,
            person_type: 'resident',
            person_id: tenant.id,
            pin: String(pin),
            access: 'open',
            sync_state: 'acked',
          });
        }
      }
    }
  }
  text(res, 'OK');
};

exports.keyMatches = keyMatches;
