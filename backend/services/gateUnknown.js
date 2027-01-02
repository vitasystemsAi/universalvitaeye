/**
 * Faces saved on the reader that belong to nobody in Vita Stay. Rent cannot restrict them, so staff
 * block them here. The face stays on the reader, so a wrong block can be undone.
 * The reader commands themselves are the record of who is blocked, so this needs no extra table.
 */
const { Op } = require('sequelize');
const { userCommands, normalizePin } = require('./gateRules');

const HOLD = 'unknown_hold';
const OPEN = 'unknown_open';
const LOOK_BACK_DAYS = 30;

const master = () => require('../models');

const pinOfCommand = (body) => normalizePin(String(body || '').match(/\bPIN=(\d+)/i)?.[1]);

/** open: never blocked, or allowed again. waiting: the reader has not answered. failed: it refused. */
const statusOf = (rows) => {
  const user = rows.filter((row) => /^DATA UPDATE USERINFO\b/i.test(row.body)).sort((a, b) => b.id - a.id)[0];
  if (!user) return 'open';
  if (user.state === 'failed') return 'failed';
  if (user.kind === OPEN) return user.state === 'pending' ? 'allowing' : 'open';
  return user.state === 'pending' ? 'waiting' : 'blocked';
};

const commandsByPin = async (deviceIds) => {
  const { GateCommand } = master();
  const rows = deviceIds.length ? await GateCommand.findAll({
    where: { device_id: { [Op.in]: deviceIds }, pass_id: null, kind: { [Op.in]: [HOLD, OPEN] } },
    attributes: ['id', 'device_id', 'kind', 'body', 'state'],
    raw: true,
  }) : [];
  const map = new Map();
  rows.forEach((row) => {
    const key = `${row.device_id}:${pinOfCommand(row.body)}`;
    map.set(key, [...(map.get(key) || []), row]);
  });
  return map;
};

/** Who in Vita Stay carries these face IDs, including people who left and a staff member's second ID. */
const ownersOf = async (hostel, pins) => {
  const owners = new Map();
  if (!pins.length) return owners;
  const ops = await require('./gateSync').opsFor(hostel);
  const ids = pins.map(Number);
  const tenants = await ops.Tenant.findAll({
    where: { hostel_id: hostel.id, bio_id: { [Op.in]: ids } },
    attributes: ['full_name', 'status', 'bio_id'],
  });
  const staff = ops.Staff ? await ops.Staff.findAll({
    where: { hostel_id: hostel.id, [Op.or]: [{ bio_id: { [Op.in]: ids } }, { extra_bio_id: { [Op.in]: ids } }] },
    attributes: ['first_name', 'last_name', 'status', 'bio_id', 'extra_bio_id'],
  }) : [];
  const put = (id, owner) => {
    const pin = normalizePin(id);
    if (pin && (!owners.has(pin) || owner.active)) owners.set(pin, owner);
  };
  tenants.forEach((row) => put(row.bio_id, { name: row.full_name || 'Tenant', type: 'tenant', active: ['active', 'pending'].includes(row.status) }));
  staff.forEach((row) => {
    const owner = { name: [row.first_name, row.last_name].filter(Boolean).join(' ') || 'Staff', type: 'staff', active: row.status === 'active' };
    put(row.bio_id, owner);
    put(row.extra_bio_id, owner);
  });
  return owners;
};

const listUnknown = async (hostel) => {
  const { GateDevice, GatePass, GateScan } = master();
  const devices = await GateDevice.findAll({ where: { hostel_id: hostel.id }, attributes: ['id', 'name'] });
  const deviceIds = devices.map((row) => row.id);
  if (!deviceIds.length) return [];
  const [scans, passes, commands] = await Promise.all([
    GateScan.findAll({
      where: {
        hostel_id: hostel.id,
        device_id: { [Op.in]: deviceIds },
        result: 'unknown',
        scanned_at: { [Op.gte]: new Date(Date.now() - LOOK_BACK_DAYS * 24 * 60 * 60 * 1000) },
      },
      attributes: ['device_id', 'pin', 'scanned_at'],
      raw: true,
    }),
    GatePass.findAll({ where: { device_id: { [Op.in]: deviceIds } }, attributes: ['device_id', 'pin'], raw: true }),
    commandsByPin(deviceIds),
  ]);
  const issued = new Set(passes.map((row) => `${row.device_id}:${normalizePin(row.pin)}`));
  const faces = new Map();
  const face = (key) => {
    if (!faces.has(key)) {
      const [deviceId, pin] = key.split(':');
      faces.set(key, { device_id: Number(deviceId), pin, scans: 0, last_scan: null });
    }
    return faces.get(key);
  };
  scans.forEach((scan) => {
    const pin = normalizePin(scan.pin);
    if (!pin) return;
    const row = face(`${scan.device_id}:${pin}`);
    row.scans += 1;
    if (!row.last_scan || new Date(scan.scanned_at) > new Date(row.last_scan)) row.last_scan = scan.scanned_at;
  });
  // A blocked face stops scanning, so keep it on the list or it could not be allowed again.
  commands.forEach((rows, key) => { if (statusOf(rows) !== 'open') face(key); });
  const rows = [...faces.entries()].filter(([key]) => !issued.has(key));
  const owners = await ownersOf(hostel, [...new Set(rows.map(([, row]) => row.pin))]);
  const deviceNames = new Map(devices.map((row) => [row.id, row.name]));
  return rows.map(([key, row]) => {
    const owner = owners.get(row.pin) || null;
    return {
      ...row,
      reader: deviceNames.get(row.device_id),
      status: statusOf(commands.get(key) || []),
      owner,
      // A current tenant or staff member is not a stranger. They are handled from their own page.
      can_block: !owner?.active,
    };
  }).sort((a, b) => new Date(b.last_scan || 0) - new Date(a.last_scan || 0));
};

const cancelPending = async (deviceId, pin) => {
  const { GateCommand } = master();
  const rows = (await commandsByPin([deviceId])).get(`${deviceId}:${normalizePin(pin)}`) || [];
  const ids = rows.filter((row) => row.state === 'pending').map((row) => row.id);
  if (ids.length) await GateCommand.update({ state: 'failed' }, { where: { id: { [Op.in]: ids }, state: 'pending' } });
};

/** Only faces on the unknown list can be changed, so a resident's own face ID is never touched. */
const setUnknownAccess = async (hostel, faces, access) => {
  const { GateCommand } = master();
  const { commandsForReader, ensureClosedZone } = require('./gateSync');
  const wanted = new Set((faces || []).map((row) => `${Number(row?.device_id)}:${normalizePin(row?.pin)}`));
  const done = [];
  for (const row of await listUnknown(hostel)) {
    if (!wanted.has(`${row.device_id}:${row.pin}`)) continue;
    if (access === 'hold' && (!row.can_block || ['blocked', 'waiting'].includes(row.status))) continue;
    if (access === 'open' && ['open', 'allowing'].includes(row.status)) continue;
    await cancelPending(row.device_id, row.pin);
    if (access === 'hold') await ensureClosedZone(hostel.id, row.device_id);
    await GateCommand.bulkCreate(commandsForReader(row.device_id, userCommands(row.pin, `Unknown ${row.pin}`, access)).map((body) => ({
      hostel_id: hostel.id,
      device_id: row.device_id,
      pass_id: null,
      kind: access === 'hold' ? HOLD : OPEN,
      body,
      state: 'pending',
    })));
    done.push({ device_id: row.device_id, pin: row.pin });
  }
  return done;
};

module.exports = { listUnknown, setUnknownAccess, cancelPending, statusOf };
