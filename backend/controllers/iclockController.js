const crypto = require('crypto');
const { GateDevice, GateCommand, GatePass, GateScan, User } = require('../models');
const { getModelsForHostel } = require('../helpers/hostelContext');
const { parseAttlog } = require('../services/gateRules');
const { scannedAt } = require('../services/gateSync');
const logger = require('../config/logger');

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
  if (!serial) return null;
  const device = await GateDevice.findOne({ where: { serial } });
  if (!device || (deviceKey && !keyMatches(device.device_key, deviceKey))) {
    logger.warn(`Reader poll rejected. Serial ${serial || 'missing'} did not match a registered device.`);
    return null;
  }
  await device.update({ last_seen_at: new Date() });
  return device;
};

const text = (res, body, status = 200) => {
  res.status(status).type('text/plain').send(body);
};

const readerStamps = new Map();

const stampOf = (serial, table) => readerStamps.get(`${serial}:${table}`) || '0';

const rememberStamp = (serial, table, value) => {
  const stamp = String(value || '').trim();
  if (serial && stamp) readerStamps.set(`${serial}:${table}`, stamp);
};

exports.handshake = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const sn = device.serial;
  text(res, [
    `GET OPTION FROM: ${sn}`,
    `ATTLOGStamp=${stampOf(sn, 'ATTLOG')}`,
    `OPERLOGStamp=${stampOf(sn, 'OPERLOG')}`,
    `ATTPHOTOStamp=${stampOf(sn, 'ATTPHOTO')}`,
    'ErrorDelay=10',
    'Delay=1',
    'TransTimes=00:00;14:00',
    'TransInterval=1',
    'TransFlag=TransData AttLog\tOpLog\tEnrollUser\tChgUser\tFACE',
    'TimeZone=330',
    'Realtime=1',
    'Encrypt=None',
    '',
  ].join('\n'));
};

const deletedPins = (body) => {
  const pins = new Set();
  for (const line of String(body || '').split(/\r?\n/)) {
    const op = line.match(/^OPLOG\s+\d+\t(\d+)\t[^\t]*\t(\d+)/i);
    if (op && ['18', '20', '30', '34'].includes(op[1])) pins.add(String(Number(op[2])));
    const named = line.match(/(?:DELETE|DEL)\s+USER(?:INFO)?\s+PIN=(\d+)/i);
    if (named) pins.add(String(Number(named[1])));
  }
  return [...pins];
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

const linkPin = async (device, pin) => {
  const { issuePass } = require('../services/gateSync');
  const known = await staffForPin(device, pin);
  if (known) {
    await issuePass({
      hostelId: device.hostel_id,
      deviceId: device.id,
      personType: 'staff',
      personId: known.staff.id,
    });
    return GatePass.findOne({ where: { device_id: device.id, person_type: 'staff', person_id: known.staff.id } });
  }
  const bioId = Number(pin);
  if (!Number.isInteger(bioId) || bioId < 1) return null;
  const ctx = await getModelsForHostel(device.hostel_id);
  const tenant = await ctx.models.Tenant.findOne({
    where: {
      ...(ctx.isolated ? {} : { hostel_id: device.hostel_id }),
      bio_id: bioId,
      status: 'active',
    },
  });
  if (!tenant) return null;
  await issuePass({
    hostelId: device.hostel_id,
    deviceId: device.id,
    personType: 'resident',
    personId: tenant.id,
  });
  return GatePass.findOne({ where: { device_id: device.id, person_type: 'resident', person_id: tenant.id } });
};

exports.cdata = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const table = String(req.query.table || '').toUpperCase();
  rememberStamp(device.serial, table || 'ATTLOG', req.query.Stamp || req.query.stamp);
  const punches = parseAttlog(req.body);
  if (punches.length && (table === 'ATTLOG' || table === 'RTLOG' || table === '')) {
    for (const row of punches) {
      let pass = await GatePass.findOne({ where: { device_id: device.id, pin: row.pin } });
      if (!pass) pass = await linkPin(device, row.pin);
      if (pass?.person_type === 'resident' && pass.person_id) {
        await require('../services/gateSync').syncPerson(device.hostel_id, 'resident', pass.person_id);
        pass = await pass.reload();
      }
      let result = 'unknown';
      let note = 'Face ID is not issued by Vita Stay. Removal was queued.';
      if (pass?.access === 'open') {
        result = 'opened';
        note = null;
      } else if (pass?.access === 'hold') {
        result = 'held';
        const vitaEyeHold = /vita eye (5-face |face )?enrollment required/i.test(String(pass.hold_reason || ''));
        const why = vitaEyeHold
          ? 'Vita Eye face enrollment is required.'
          : 'Rent is unpaid after the 3-day grace.';
        // The reader reports faces it accepted, so never claim here that the door stayed shut.
        note = pass.sync_state === 'acked'
          ? `${why} The reader still accepted this face. Check the gate, the door may have opened.`
          : `${why} The reader has not confirmed the hold yet.`;
      } else if (pass?.access === 'removed') {
        result = 'blocked';
        note = 'This face ID is removed from the PG.';
      } else {
        note = 'Face ID was enrolled on the reader and is not issued in Vita Stay yet.';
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
      // A scan proves the face works, so it can confirm open access but never a hold.
      if (pass && pass.sync_state !== 'acked' && pass.access === 'open') {
        await pass.update({ sync_state: 'acked' });
      }
    }
  } else if (table === 'BIOPHOTO' || table === 'USERPIC' || table === 'BIODATA' || table === 'OPERLOG') {
    const removedPins = new Set(table === 'OPERLOG' ? deletedPins(req.body) : []);
    for (const pin of removedPins) {
      const pass = await GatePass.findOne({ where: { device_id: device.id, pin } });
      if (pass && pass.access !== 'removed') {
        await pass.update({
          access: 'removed',
          sync_state: 'acked',
          hold_reason: 'Deleted on the reader',
        });
      }
    }
    const pins = parseReaderPins(req.body).filter((pin) => !removedPins.has(String(Number(pin))));
    if (pins.length) {
      const ctx = await getModelsForHostel(device.hostel_id);
      const BranchTenant = ctx.models.Tenant;
      for (const pin of pins) {
        const bioId = Number(pin);
        if (!Number.isInteger(bioId) || bioId < 1) continue;
        const tenant = await BranchTenant.findOne({
          where: ctx.isolated ? { bio_id: bioId } : { hostel_id: device.hostel_id, bio_id: bioId },
        });
        const pass = await linkPin(device, pin);
        const enrolled = Boolean(pass) && (pass.person_type === 'staff' || (tenant && tenant.status !== 'moved_out'));
        if (enrolled && pass.sync_state !== 'acked' && pass.access === 'open') {
          await pass.update({ sync_state: 'acked' });
        }
      }
    }
  }
  text(res, 'OK');
};

const lastServedCommand = new Map();

const nextCommand = (deviceId, rows) => {
  const ordered = [...rows].sort((a, b) => a.id - b.id);
  const last = lastServedCommand.get(deviceId);
  const next = ordered.find((row) => last == null || row.id > last) || ordered[0];
  lastServedCommand.set(deviceId, next.id);
  return next;
};

exports.getrequest = async (req, res) => {
  const device = await findDevice(req);
  if (!device) return text(res, 'Device not registered', 404);
  const pending = await GateCommand.findAll({
    where: { device_id: device.id, state: 'pending' },
  });
  if (!pending.length) return text(res, 'OK');
  const command = nextCommand(device.id, pending);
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
      const gateSync = require('../services/gateSync');
      // -1004: the reader is not set up for this table.
      if (Number(returnMatch?.[1]) === -1004 && gateSync.isDoorCommand(command.body)) {
        await gateSync.noteDoorCommandRefused(device.id);
      }
      if (!ok && command.kind === 'zone') {
        logger.warn(`Reader ${device.serial} refused the closed schedule (${returnMatch?.[1]}). Holds may not keep its door shut.`);
      }
      if (ok && command.pass_id) {
        const pass = await GatePass.findByPk(command.pass_id);
        // Confirmed only when nothing else for this person is still waiting.
        const waiting = await GateCommand.count({ where: { pass_id: command.pass_id, state: 'pending' } });
        if (pass && pass.access === command.kind && !waiting) await pass.update({ sync_state: 'acked' });
      }
    }
  }
  text(res, 'OK');
};

exports.keyMatches = keyMatches;
