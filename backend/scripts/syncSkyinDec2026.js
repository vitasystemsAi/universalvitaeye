/**
 * Sync Sky In PG (hostel 16 / vitastay_skyin_001) from the December 2026 CSVs.
 * Dry-run by default. Pass --apply to write, after a timestamped backup.
 * Never prints credentials or password hashes.
 */
require('./loadEnv');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const mysql = require('mysql2/promise');
const dayjs = require('dayjs');
const { GATE_GRACE_DAYS } = require('../services/gateRules');
const { cleanTenantName } = require('../utils/tenantDisplayName');

const APPLY = process.argv.includes('--apply');
const HOSTEL_ID = 16;
const BRANCH = 'vitastay_skyin_001';
const MASTER = process.env.RDS_NAME || 'nivas_hostel';
const EMAIL_DOMAIN = 'tenants.vitastay.local';
const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_ROUNDS, 10) || 12;
const TODAY = dayjs().format('YYYY-MM-DD');
const ROOT = path.join(__dirname, '..', '..', '..');
const CSV_DIR = path.join(ROOT, 'Skyin Files');
const USER_DAT_CANDIDATES = [
  path.join(CSV_DIR, 'Skyin_Face_Data', 'user.dat'),
  path.join(__dirname, '..', '..', 'Skyin_Face_Data', 'user.dat'),
];
const FACE_CSV = path.join(__dirname, '..', '..', 'skyin_face_matched_backup.csv');
const OUT_DIR = path.join(__dirname, '..', 'tmp', `skyin-sync-${new Date().toISOString().replace(/[:.]/g, '-')}`);

const money = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const normPhone = (value) => String(value || '').replace(/\D/g, '').slice(-10);
const normName = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ddmmyyyy = (value) => {
  const text = String(value || '').trim();
  if (!text) return null;
  const match = text.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return dayjs(iso).isValid() ? iso : null;
};
const csv = (file) => {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const headers = lines[0].split(',');
  return lines.slice(1).map((line) => {
    const cols = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (ch === ',' && !quoted) {
        cols.push(cur);
        cur = '';
      } else cur += ch;
    }
    cols.push(cur);
    const row = {};
    headers.forEach((header, index) => {
      row[header.trim()] = (cols[index] || '').trim();
    });
    return row;
  });
};
const writeCsv = (file, rows, headers) => {
  const escape = (value) => {
    const text = value == null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  fs.writeFileSync(file, `${[headers.join(','), ...rows.map((row) => headers.map((key) => escape(row[key])).join(','))].join('\n')}\n`);
};
const splitName = (name) => {
  const full = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 255) || 'Tenant';
  const parts = full.split(' ').filter(Boolean);
  return { full, first: (parts.shift() || 'Tenant').slice(0, 100), last: (parts.join(' ') || '-').slice(0, 100) };
};
const dueDateFor = (monthYear, dueDay) => {
  const day = Math.min(Math.max(Number(dueDay) || 1, 1), dayjs(`${monthYear}-01`).daysInMonth());
  return `${monthYear}-${String(day).padStart(2, '0')}`;
};
const nextDueAfterPaid = (dueDay) => dueDateFor('2027-01', dueDay);
const readerUsers = () => {
  const file = USER_DAT_CANDIDATES.find((candidate) => fs.existsSync(candidate));
  if (!file) throw new Error('user.dat not found');
  const buf = fs.readFileSync(file);
  const size = 72;
  const users = [];
  for (let i = 0; i < buf.length / size; i += 1) {
    const rec = buf.subarray(i * size, (i + 1) * size);
    const name = rec.subarray(11, 35).toString('latin1').replace(/\0+$/, '').trim();
    const pin = rec.subarray(48, 72).toString('latin1').replace(/\0+$/, '').trim();
    if (/^\d+$/.test(pin)) users.push({ name, pin: Number(pin) });
  }
  return { file, users };
};
const faceRows = () => {
  if (!fs.existsSync(FACE_CSV)) return [];
  return fs.readFileSync(FACE_CSV, 'utf8').trim().split(/\r?\n/).slice(1).filter(Boolean).map((line) => {
    const [face, , name, phone, inDec, decName] = line.split(',');
    return {
      face: Number(face),
      name: (name || '').trim(),
      phone: normPhone(phone),
      inDec,
      decName: (decName || '').trim(),
    };
  }).filter((row) => Number.isInteger(row.face));
};

const connect = () => mysql.createConnection({
  host: process.env.RDS_HOST,
  port: Number(process.env.RDS_PORT || 3306),
  user: process.env.RDS_USER,
  password: process.env.RDS_PASSWORD || '',
  database: MASTER,
  ssl: { rejectUnauthorized: false },
  multipleStatements: false,
  dateStrings: true,
});

async function dumpBackup(conn, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const tables = [
    [`${BRANCH}.rooms`, `SELECT * FROM \`${BRANCH}\`.rooms WHERE hostel_id = ${HOSTEL_ID}`],
    [`${BRANCH}.beds`, `SELECT b.* FROM \`${BRANCH}\`.beds b JOIN \`${BRANCH}\`.rooms r ON r.id = b.room_id WHERE r.hostel_id = ${HOSTEL_ID}`],
    [`${BRANCH}.tenants`, `SELECT * FROM \`${BRANCH}\`.tenants WHERE hostel_id = ${HOSTEL_ID}`],
    [`${BRANCH}.rent_payments`, `SELECT * FROM \`${BRANCH}\`.rent_payments WHERE hostel_id = ${HOSTEL_ID}`],
    [`${BRANCH}.rent_payment_lines`, `SELECT l.* FROM \`${BRANCH}\`.rent_payment_lines l JOIN \`${BRANCH}\`.rent_payments p ON p.id = l.rent_payment_id WHERE p.hostel_id = ${HOSTEL_ID}`],
    [`${MASTER}.users`, `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.phone, u.is_active, u.created_at, u.updated_at, u.deleted_at FROM \`${MASTER}\`.users u JOIN \`${BRANCH}\`.tenants t ON t.user_id = u.id WHERE t.hostel_id = ${HOSTEL_ID}`],
    [`${BRANCH}.gate_passes`, `SELECT * FROM \`${BRANCH}\`.gate_passes WHERE hostel_id = ${HOSTEL_ID}`],
    [`${MASTER}.gate_passes`, `SELECT * FROM \`${MASTER}\`.gate_passes WHERE hostel_id = ${HOSTEL_ID}`],
  ];
  const manifest = [];
  for (const [name, sql] of tables) {
    const [rows] = await conn.query(sql);
    const file = path.join(dest, `${name.replace('.', '_')}.json`);
    fs.writeFileSync(file, JSON.stringify(rows));
    manifest.push(`${name}: ${rows.length} rows -> ${path.basename(file)}`);
  }
  fs.writeFileSync(path.join(dest, 'MANIFEST.txt'), `${manifest.join('\n')}\n`);
  return dest;
}

function matchTenant(csvTenant, dbTenants, usedIds) {
  const phone = normPhone(csvTenant.phone_number);
  const name = normName(cleanTenantName(csvTenant.full_name, csvTenant.room_number));
  const available = dbTenants.filter((row) => !usedIds.has(row.id));
  const phoneName = available.filter((row) => row.phone === phone && row.normName === name);
  if (phoneName.length === 1) return { tenant: phoneName[0], how: 'phone+name' };
  if (phoneName.length > 1) {
    const active = phoneName.find((row) => row.status === 'active') || phoneName[0];
    return { tenant: active, how: 'phone+name-multi' };
  }
  const phoneOnly = available.filter((row) => phone && row.phone === phone);
  if (phoneOnly.length === 1) return { tenant: phoneOnly[0], how: 'phone' };
  const nameRoom = available.filter((row) => row.normName === name && String(row.room_number) === String(csvTenant.room_number));
  if (nameRoom.length === 1) return { tenant: nameRoom[0], how: 'name+room' };
  return null;
}

function paymentTotals(row) {
  const monthly = money(row.monthly_rent);
  const previous = money(row.previous_balance);
  const paid = money(row.paid_amount);
  const decBalance = money(row.dec_balance);
  if (row.payment_category === 'extra_charge') {
    return { amount: paid, total: paid, paid, status: row.status || 'paid' };
  }
  if (row.status === 'paid') {
    const total = paid > 0 ? paid : monthly;
    return { amount: monthly, total, paid, status: 'paid' };
  }
  if (row.status === 'partial') {
    // The sheet states nothing is left, so a lower agreed rent is not a due.
    if (paid > 0 && String(row.dec_balance ?? '').trim() !== '' && decBalance === 0 && !(previous > 0)) {
      return { amount: monthly, total: paid, paid, status: 'paid' };
    }
    let remain = decBalance > 0 ? decBalance : Math.max(monthly - paid, 0);
    if (remain <= 0) remain = Math.max(monthly + previous - paid, 0.01);
    return { amount: monthly, total: Math.round((paid + remain) * 100) / 100, paid, status: 'partial' };
  }
  // The old due is never added to the rent; it gets its own invoice.
  return { amount: monthly, total: monthly, oldDue: previous, paid: 0, status: row.status === 'overdue' ? 'overdue' : 'pending' };
}

function accessFor({ tenantStatus, moveIn, dueDate, paidStatus, graceDays, today }) {
  if (tenantStatus !== 'active') {
    return { allowed: false, reason: tenantStatus === 'pending' ? 'pending_hold' : 'inactive' };
  }
  if (moveIn && dayjs(today).isBefore(dayjs(moveIn), 'day')) {
    return { allowed: false, reason: 'before_move_in' };
  }
  if (paidStatus === 'paid') return { allowed: true, reason: 'paid' };
  const graceEnd = dayjs(dueDate).add(graceDays, 'day').format('YYYY-MM-DD');
  if (!dayjs(today).isAfter(dayjs(graceEnd), 'day')) {
    return { allowed: true, reason: 'within_grace', graceEnd };
  }
  return { allowed: false, reason: 'unpaid_after_grace', graceEnd };
}

async function loadState(conn) {
  const [rooms] = await conn.query(
    `SELECT * FROM \`${BRANCH}\`.rooms WHERE hostel_id = ? AND deleted_at IS NULL`,
    [HOSTEL_ID],
  );
  const [beds] = await conn.query(
    `SELECT b.*, r.room_number FROM \`${BRANCH}\`.beds b
     JOIN \`${BRANCH}\`.rooms r ON r.id = b.room_id
     WHERE r.hostel_id = ? AND b.deleted_at IS NULL AND r.deleted_at IS NULL`,
    [HOSTEL_ID],
  );
  const [tenants] = await conn.query(
    `SELECT t.*, r.room_number, b.bed_number, u.phone, u.email
     FROM \`${BRANCH}\`.tenants t
     LEFT JOIN \`${BRANCH}\`.rooms r ON r.id = t.room_id
     LEFT JOIN \`${BRANCH}\`.beds b ON b.id = t.bed_id
     LEFT JOIN \`${MASTER}\`.users u ON u.id = t.user_id
     WHERE t.hostel_id = ? AND t.deleted_at IS NULL`,
    [HOSTEL_ID],
  );
  const [payments] = await conn.query(
    `SELECT id, tenant_id, paid_amount, status, month_year, deleted_at
     FROM \`${BRANCH}\`.rent_payments WHERE hostel_id = ?`,
    [HOSTEL_ID],
  );
  const [settings] = await conn.query(
    `SELECT hostel_id, \`group\`, \`key\`, value FROM \`${MASTER}\`.settings
     WHERE deleted_at IS NULL AND (\`key\` LIKE '%grace%' OR \`key\` LIKE '%gate%')`,
  );
  const [branchSettings] = await conn.query(
    `SELECT hostel_id, \`group\`, \`key\`, value FROM \`${BRANCH}\`.settings WHERE deleted_at IS NULL`,
  );
  return { rooms, beds, tenants, payments, settings, branchSettings };
}

function planSync(state) {
  const roomRows = csv(path.join(CSV_DIR, 'rooms_and_beds.csv'));
  const tenantRows = csv(path.join(CSV_DIR, 'tenants.csv'));
  const paymentRows = csv(path.join(CSV_DIR, 'dec_2026_payments.csv'));
  const roomsByNumber = new Map();
  for (const row of roomRows) {
    if (!roomsByNumber.has(row.room_number)) {
      roomsByNumber.set(row.room_number, {
        room_number: row.room_number,
        floor: Number(row.floor),
        room_type: row.room_type,
        sharing_type: Number(row.sharing_type),
        is_ac: Number(row.is_ac) ? 1 : 0,
        rent: money(row.room_rent),
        beds: [],
      });
    }
    roomsByNumber.get(row.room_number).beds.push({
      bed_number: row.bed_number,
      status: row.bed_status,
      rent: money(row.bed_rent),
    });
  }

  const dbRoomByNumber = new Map(state.rooms.map((row) => [String(row.room_number), row]));
  const roomUpdates = [];
  const roomCreates = [];
  for (const room of roomsByNumber.values()) {
    const existing = dbRoomByNumber.get(room.room_number);
    const occupied = room.beds.some((bed) => bed.status === 'occupied' || bed.status === 'reserved');
    const status = occupied ? 'occupied' : 'vacant';
    if (!existing) {
      roomCreates.push({ ...room, status });
      continue;
    }
    const changes = {};
    if (Number(existing.floor) !== room.floor) changes.floor = room.floor;
    if (existing.room_type !== room.room_type) changes.room_type = room.room_type;
    if (Number(existing.sharing_type) !== room.sharing_type) changes.sharing_type = room.sharing_type;
    if (Number(existing.is_ac) !== room.is_ac) changes.is_ac = room.is_ac;
    if (money(existing.rent) !== room.rent) changes.rent = room.rent;
    if (existing.status !== status) changes.status = status;
    if (Object.keys(changes).length) roomUpdates.push({ id: existing.id, room_number: room.room_number, changes });
  }
  const extraRooms = state.rooms.filter((row) => !roomsByNumber.has(String(row.room_number)));

  const dbBedsByKey = new Map(state.beds.map((row) => [`${row.room_number}|${row.bed_number}`, row]));
  const bedCreates = [];
  const bedUpdates = [];
  const csvBedKeys = new Set();
  for (const room of roomsByNumber.values()) {
    for (const bed of room.beds) {
      const key = `${room.room_number}|${bed.bed_number}`;
      csvBedKeys.add(key);
      const existing = dbBedsByKey.get(key);
      if (!existing) bedCreates.push({ room_number: room.room_number, ...bed });
      else if (existing.status !== bed.status) {
        bedUpdates.push({ id: existing.id, room_number: room.room_number, bed_number: bed.bed_number, from: existing.status, to: bed.status });
      }
    }
  }
  const extraBeds = state.beds.filter((row) => !csvBedKeys.has(`${row.room_number}|${row.bed_number}`));

  const dbTenants = state.tenants.map((row) => ({
    ...row,
    phone: normPhone(row.phone),
    normName: normName(cleanTenantName(row.full_name, row.room_number)),
  }));
  const usedIds = new Set();
  const matched = [];
  const created = [];
  const unmatchedCsv = [];
  for (const row of tenantRows) {
    const hit = matchTenant(row, dbTenants, usedIds);
    const moveIn = row.status === 'pending' ? '2027-01-04' : ddmmyyyy(row.move_in_date);
    if (row.status === 'active' && !moveIn) unmatchedCsv.push({ ...row, error: 'invalid_move_in' });
    const planned = {
      csv: row,
      moveIn,
      dueDay: row.rent_due_day ? Number(row.rent_due_day) : (moveIn ? dayjs(moveIn).date() : null),
      cleanName: cleanTenantName(row.full_name, row.room_number) || row.full_name,
    };
    if (hit) {
      usedIds.add(hit.tenant.id);
      matched.push({ ...planned, db: hit.tenant, how: hit.how });
    } else created.push(planned);
  }
  const missingActive = dbTenants.filter((row) => row.status === 'active' && !usedIds.has(row.id));

  const invalidActiveDates = tenantRows.filter((row) => row.status === 'active' && !ddmmyyyy(row.move_in_date));

  const reader = readerUsers();
  const pins = new Set(reader.users.map((row) => row.pin));
  const sequential = reader.users.map((row) => row.pin).filter((pin) => pin > 0 && pin < 5000);
  const maxPin = Math.max(0, ...sequential, ...dbTenants.map((row) => Number(row.bio_id) || 0));
  const faces = faceRows().filter((row) => pins.has(row.face));
  const faceByPhone = new Map();
  faces.forEach((face) => {
    if (face.phone) {
      if (!faceByPhone.has(face.phone)) faceByPhone.set(face.phone, []);
      faceByPhone.get(face.phone).push(face);
    }
  });

  const bioPlan = [];
  const usedBio = new Set();
  const staying = [
    ...matched.map((row) => ({
      key: `db:${row.db.id}`,
      tenantId: row.db.id,
      name: row.cleanName,
      room: row.csv.room_number,
      phone: normPhone(row.csv.phone_number),
      status: row.csv.status,
      moveIn: row.moveIn,
      existingBio: row.db.bio_id == null ? null : Number(row.db.bio_id),
    })),
    ...created.map((row, index) => ({
      key: `new:${index}`,
      tenantId: null,
      name: row.cleanName,
      room: row.csv.room_number,
      phone: normPhone(row.csv.phone_number),
      status: row.csv.status,
      moveIn: row.moveIn,
      existingBio: null,
      newIndex: index,
    })),
  ];

  for (const person of staying) {
    if (person.existingBio) {
      usedBio.add(person.existingBio);
      bioPlan.push({ ...person, bio_id: person.existingBio, source: 'matched_existing' });
    }
  }
  for (const person of staying) {
    if (person.existingBio) continue;
    const faceHits = faceByPhone.get(person.phone) || [];
    const face = faceHits.find((row) => !usedBio.has(row.face));
    if (face) {
      usedBio.add(face.face);
      bioPlan.push({ ...person, bio_id: face.face, source: 'matched_existing' });
    }
  }
  let nextBio = maxPin + 1;
  const needNew = staying
    .filter((person) => !bioPlan.some((row) => row.key === person.key))
    .sort((a, b) => String(a.moveIn || '9999').localeCompare(String(b.moveIn || '9999')) || String(a.name).localeCompare(b.name));
  for (const person of needNew) {
    while (usedBio.has(nextBio) || pins.has(nextBio)) nextBio += 1;
    usedBio.add(nextBio);
    bioPlan.push({ ...person, bio_id: nextBio, source: 'newly_assigned' });
    nextBio += 1;
  }

  const bioDupes = [...bioPlan.filter((row) => row.bio_id).reduce((map, row) => {
    map.set(row.bio_id, (map.get(row.bio_id) || 0) + 1);
    return map;
  }, new Map()).entries()].filter(([, n]) => n > 1);

  const paySum = paymentRows.reduce((sum, row) => sum + money(row.paid_amount), 0);
  const graceSetting = [...state.settings, ...state.branchSettings].find((row) => /grace_period|gate_grace/i.test(row.key));
  const graceDays = graceSetting && Number.isFinite(Number(graceSetting.value))
    ? Number(graceSetting.value)
    : GATE_GRACE_DAYS;

  const payByBed = new Map(paymentRows.filter((row) => row.payment_category === 'rent').map((row) => [`${row.room_number}|${row.bed_number}`, row]));
  const accessRows = staying.filter((row) => row.status === 'active' || row.status === 'pending').map((person) => {
    const csvTenant = tenantRows.find((row) => row.room_number === person.room && normPhone(row.phone_number) === person.phone);
    const pay = payByBed.get(`${person.room}|${csvTenant?.bed_number}`);
    const dueDate = person.status === 'pending'
      ? '2027-01-04'
      : dueDateFor('2026-12', csvTenant?.rent_due_day || dayjs(person.moveIn).date());
    const paidStatus = pay ? pay.status : 'pending';
    const decision = accessFor({
      tenantStatus: person.status,
      moveIn: person.moveIn,
      dueDate,
      paidStatus,
      graceDays,
      today: TODAY,
    });
    const bio = bioPlan.find((row) => row.key === person.key);
    return {
      name: person.name,
      room: person.room,
      bio_id: bio?.bio_id || '',
      due_date: dueDate,
      grace_end_date: dayjs(dueDate).add(graceDays, 'day').format('YYYY-MM-DD'),
      paid_status: pay ? pay.status : 'no_december_row',
      previous_balance: pay ? pay.previous_balance : (csvTenant?.previous_balance || 0),
      allowed: decision.allowed,
      reason: decision.reason,
      status: person.status,
    };
  });

  return {
    roomRows,
    tenantRows,
    paymentRows,
    roomsByNumber,
    roomUpdates,
    roomCreates,
    extraRooms,
    bedCreates,
    bedUpdates,
    extraBeds,
    matched,
    created,
    missingActive,
    invalidActiveDates,
    unmatchedCsv,
    bioPlan,
    bioDupes,
    maxPin,
    readerFile: reader.file,
    readerCount: reader.users.length,
    paySum,
    graceDays,
    graceSource: graceSetting
      ? `settings.${graceSetting.key}=${graceSetting.value}`
      : `gateRules.GATE_GRACE_DAYS=${GATE_GRACE_DAYS} (no hostel/settings grace_period key found)`,
    accessRows,
    oldPaymentCount: state.payments.length,
    oldPaymentLive: state.payments.filter((row) => !row.deleted_at).length,
  };
}

function printReport(plan) {
  const occupied = [...plan.roomsByNumber.values()].flatMap((room) => room.beds).filter((bed) => bed.status === 'occupied').length;
  const reserved = [...plan.roomsByNumber.values()].flatMap((room) => room.beds).filter((bed) => bed.status === 'reserved').length;
  const vacant = [...plan.roomsByNumber.values()].flatMap((room) => room.beds).filter((bed) => bed.status === 'vacant').length;
  const allowed = plan.accessRows.filter((row) => row.allowed).length;
  const restricted = plan.accessRows.filter((row) => !row.allowed).length;
  const report = {
    mode: APPLY ? 'apply' : 'dry-run',
    today: TODAY,
    rooms: {
      csv: plan.roomsByNumber.size,
      update: plan.roomUpdates.length,
      create: plan.roomCreates.length,
      extraInDb: plan.extraRooms.map((row) => row.room_number),
      special: ['127', '202', '530', '519'].map((num) => {
        const room = plan.roomsByNumber.get(num);
        return room ? { room: num, sharing: room.sharing_type, is_ac: room.is_ac, rent: room.rent, beds: room.beds.map((bed) => `${bed.bed_number}:${bed.status}`) } : null;
      }),
    },
    beds: {
      csv: plan.roomRows.length,
      create: plan.bedCreates.length,
      statusUpdates: plan.bedUpdates.length,
      occupied,
      reserved,
      vacant,
      extraInDb: plan.extraBeds.map((row) => `${row.room_number}-${row.bed_number}`),
    },
    tenants: {
      csv: plan.tenantRows.length,
      matched: plan.matched.length,
      created: plan.created.length,
      missingActive: plan.missingActive.map((row) => ({ id: row.id, name: row.full_name, phone: row.phone, room: row.room_number, bio_id: row.bio_id })),
      invalidActiveDates: plan.invalidActiveDates.length,
      matchHow: plan.matched.reduce((acc, row) => {
        acc[row.how] = (acc[row.how] || 0) + 1;
        return acc;
      }, {}),
    },
    bio: {
      preserved: plan.bioPlan.filter((row) => row.source === 'matched_existing').length,
      newlyAssigned: plan.bioPlan.filter((row) => row.source === 'newly_assigned').length,
      duplicates: plan.bioDupes,
      maxExistingPin: plan.maxPin,
      readerUsers: plan.readerCount,
    },
    payments: {
      oldRows: plan.oldPaymentCount,
      oldLiveRows: plan.oldPaymentLive,
      insert: plan.paymentRows.length,
      rent: plan.paymentRows.filter((row) => row.payment_category === 'rent').length,
      extra: plan.paymentRows.filter((row) => row.payment_category === 'extra_charge').length,
      paidSum: plan.paySum,
    },
    gate: {
      graceDays: plan.graceDays,
      graceSource: plan.graceSource,
      partialPolicy: 'partial counts as unpaid when paid_amount < total; access stays open through due_date + grace_period',
      allowed,
      restricted,
      pendingHolds: plan.accessRows.filter((row) => row.status === 'pending').length,
    },
  };
  console.log(JSON.stringify(report, null, 2));
  return report;
}

async function applyPlan(conn, plan) {
  const now = new Date();
  const [roomRows] = await conn.query(
    `SELECT id, room_number FROM \`${BRANCH}\`.rooms WHERE hostel_id = ? AND deleted_at IS NULL`,
    [HOSTEL_ID],
  );
  const roomIdByNumber = new Map(roomRows.map((row) => [String(row.room_number), row.id]));

  for (const room of plan.roomCreates) {
    const [result] = await conn.query(
      `INSERT INTO \`${BRANCH}\`.rooms
        (hostel_id, room_number, floor, room_type, sharing_type, is_ac, has_attached_bath, rent, status,
         cleaning_status, maintenance_status, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'clean', 'none', 1, ?, ?)`,
      [HOSTEL_ID, room.room_number, room.floor, room.room_type, room.sharing_type, room.is_ac, room.rent, room.status, now, now],
    );
    roomIdByNumber.set(room.room_number, result.insertId);
  }
  for (const room of plan.roomUpdates) {
    const fields = Object.keys(room.changes);
    await conn.query(
      `UPDATE \`${BRANCH}\`.rooms SET ${fields.map((key) => `\`${key}\` = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      [...fields.map((key) => room.changes[key]), now, room.id],
    );
  }

  for (const bed of plan.bedCreates) {
    const roomId = roomIdByNumber.get(bed.room_number);
    if (!roomId) throw new Error(`Missing room ${bed.room_number} for bed ${bed.bed_number}`);
    await conn.query(
      `INSERT INTO \`${BRANCH}\`.beds (room_id, bed_number, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [roomId, bed.bed_number, bed.status, now, now],
    );
  }
  for (const bed of plan.bedUpdates) {
    await conn.query(
      `UPDATE \`${BRANCH}\`.beds SET status = ?, updated_at = ? WHERE id = ?`,
      [bed.to, now, bed.id],
    );
  }

  const [bedRows] = await conn.query(
    `SELECT b.id, b.bed_number, r.room_number FROM \`${BRANCH}\`.beds b
     JOIN \`${BRANCH}\`.rooms r ON r.id = b.room_id
     WHERE r.hostel_id = ? AND b.deleted_at IS NULL AND r.deleted_at IS NULL`,
    [HOSTEL_ID],
  );
  const bedIdByKey = new Map(bedRows.map((row) => [`${row.room_number}|${row.bed_number}`, row.id]));

  const bioByKey = new Map(plan.bioPlan.map((row) => [row.key, row]));
  const tenantIdByBed = new Map();

  for (const row of plan.matched) {
    const roomId = roomIdByNumber.get(row.csv.room_number);
    const bedId = bedIdByKey.get(`${row.csv.room_number}|${row.csv.bed_number}`);
    if (!roomId || !bedId) throw new Error(`Bed missing for ${row.csv.full_name} ${row.csv.room_number}-${row.csv.bed_number}`);
    const bio = bioByKey.get(`db:${row.db.id}`);
    const paid = plan.paymentRows.find((pay) => pay.payment_category === 'rent' && pay.room_number === row.csv.room_number && pay.bed_number === row.csv.bed_number);
    const nextDue = row.csv.status === 'pending'
      ? '2027-01-04'
      : (paid?.status === 'paid' ? nextDueAfterPaid(row.dueDay) : dueDateFor('2026-12', row.dueDay));
    await conn.query(
      `UPDATE \`${BRANCH}\`.tenants
       SET room_id = ?, bed_id = ?, full_name = ?, move_in_date = ?, monthly_rent = ?, advance_amount = ?,
           rent_due_day = ?, next_rent_due_date = ?, status = ?, bio_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        roomId, bedId, row.cleanName, row.moveIn, money(row.csv.monthly_rent), money(row.csv.advance_amount),
        row.dueDay, nextDue, row.csv.status, bio?.bio_id || row.db.bio_id, now, row.db.id,
      ],
    );
    await conn.query(
      `UPDATE \`${MASTER}\`.users SET phone = ?, first_name = ?, last_name = ?, updated_at = ? WHERE id = ?`,
      [normPhone(row.csv.phone_number), splitName(row.cleanName).first, splitName(row.cleanName).last, now, row.db.user_id],
    );
    tenantIdByBed.set(`${row.csv.room_number}|${row.csv.bed_number}`, { id: row.db.id, roomId, dueDay: row.dueDay, status: row.csv.status });
  }

  for (let index = 0; index < plan.created.length; index += 1) {
    const row = plan.created[index];
    const phone = normPhone(row.csv.phone_number);
    const email = `skyin.${phone}@${EMAIL_DOMAIN}`;
    const names = splitName(row.cleanName);
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), BCRYPT_ROUNDS);
    const [existingEmail] = await conn.query(`SELECT id FROM \`${MASTER}\`.users WHERE email = ? LIMIT 1`, [email]);
    let userId = existingEmail[0]?.id;
    if (!userId) {
      const [inserted] = await conn.query(
        `INSERT INTO \`${MASTER}\`.users
          (email, password, role, first_name, last_name, phone, wa_opt_in, is_active, is_locked, email_verified, created_at, updated_at)
         VALUES (?, ?, 'tenant', ?, ?, ?, 0, 1, 0, 0, ?, ?)`,
        [email, hash, names.first, names.last, phone, now, now],
      );
      userId = inserted.insertId;
    }
    const roomId = roomIdByNumber.get(row.csv.room_number);
    const bedId = bedIdByKey.get(`${row.csv.room_number}|${row.csv.bed_number}`);
    if (!roomId || !bedId) throw new Error(`Bed missing for new tenant ${row.csv.full_name}`);
    const bio = bioByKey.get(`new:${index}`);
    const paid = plan.paymentRows.find((pay) => pay.payment_category === 'rent' && pay.room_number === row.csv.room_number && pay.bed_number === row.csv.bed_number);
    const nextDue = row.csv.status === 'pending'
      ? '2027-01-04'
      : (paid?.status === 'paid' ? nextDueAfterPaid(row.dueDay) : dueDateFor('2026-12', row.dueDay));
    const [tenantInsert] = await conn.query(
      `INSERT INTO \`${BRANCH}\`.tenants
        (user_id, hostel_id, room_id, bed_id, bio_id, full_name, move_in_date, advance_amount, monthly_rent,
         rent_due_day, next_rent_due_date, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        userId, HOSTEL_ID, roomId, bedId, bio?.bio_id || null, row.cleanName, row.moveIn,
        money(row.csv.advance_amount), money(row.csv.monthly_rent), row.dueDay, nextDue, row.csv.status, now, now,
      ],
    );
    tenantIdByBed.set(`${row.csv.room_number}|${row.csv.bed_number}`, {
      id: tenantInsert.insertId, roomId, dueDay: row.dueDay, status: row.csv.status,
    });
  }

  await conn.query(
    `DELETE l FROM \`${BRANCH}\`.rent_payment_lines l
     JOIN \`${BRANCH}\`.rent_payments p ON p.id = l.rent_payment_id
     WHERE p.hostel_id = ?`,
    [HOSTEL_ID],
  );
  const [deleted] = await conn.query(
    `DELETE FROM \`${BRANCH}\`.rent_payments WHERE hostel_id = ?`,
    [HOSTEL_ID],
  );

  let insertedPay = 0;
  let insertedOldDues = 0;
  let insertedPaid = 0;
  let seq = 1;
  for (const row of plan.paymentRows) {
    const tenant = tenantIdByBed.get(`${row.room_number}|${row.bed_number}`);
    if (!tenant) throw new Error(`Payment tenant missing for ${row.room_number}-${row.bed_number} ${row.full_name}`);
    const totals = paymentTotals(row);
    const due = row.payment_category === 'extra_charge'
      ? (ddmmyyyy(row.paid_date) || dueDateFor('2026-12', tenant.dueDay))
      : dueDateFor('2026-12', tenant.dueDay);
    const paidDate = ddmmyyyy(row.paid_date);
    const method = ['cash', 'upi', 'card', 'bank', 'online'].includes(row.payment_method) ? row.payment_method : 'cash';
    const noteParts = [];
    if (row.payment_category === 'extra_charge') noteParts.push('extra_charge');
    if (row.previous_balance && money(row.previous_balance) > 0) noteParts.push(`previous_balance=${row.previous_balance}`);
    if (row.dec_balance !== '') noteParts.push(`dec_balance=${row.dec_balance}`);
    if (row.notes) noteParts.push(row.notes);
    const notes = noteParts.join(' | ') || null;
    const invoice = `SKYIN-202612-${String(seq).padStart(4, '0')}`;
    const receipt = totals.paid > 0 ? `SKYRC-202612-${String(seq).padStart(4, '0')}` : null;
    seq += 1;
    const [payInsert] = await conn.query(
      `INSERT INTO \`${BRANCH}\`.rent_payments
        (tenant_id, hostel_id, room_id, amount, total_amount, paid_amount, due_date, original_due_date,
         paid_date, payment_method, payment_reference, status, receipt_number, invoice_number, month_year,
         notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-12', ?, ?, ?)`,
      [
        tenant.id, HOSTEL_ID, tenant.roomId, totals.amount, totals.total, totals.paid, due, due,
        paidDate, method, row.payment_reference || null, totals.status, receipt, invoice, notes, now, now,
      ],
    );
    if (row.payment_category === 'extra_charge') {
      await conn.query(
        `INSERT INTO \`${BRANCH}\`.rent_payment_lines
          (rent_payment_id, category, label, amount, sort_order, created_at, updated_at)
         VALUES (?, 'other', 'Extra charge', ?, 0, ?, ?)`,
        [payInsert.insertId, totals.paid, now, now],
      );
    } else {
      await conn.query(
        `INSERT INTO \`${BRANCH}\`.rent_payment_lines
          (rent_payment_id, category, label, amount, sort_order, created_at, updated_at)
         VALUES (?, 'rent', 'Room rent', ?, 0, ?, ?)`,
        [payInsert.insertId, totals.amount, now, now],
      );
    }
    if (totals.oldDue > 0) {
      await conn.query(
        `INSERT INTO \`${BRANCH}\`.rent_payments
          (tenant_id, hostel_id, room_id, amount, total_amount, paid_amount, due_date,
           status, invoice_number, month_year, late_fee_waived, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, '2026-11', 1, 'Old due carried from before Dec 2026', ?, ?)`,
        [
          tenant.id, HOSTEL_ID, tenant.roomId, totals.oldDue, totals.oldDue, due,
          totals.status, `${invoice}-OLD`, now, now,
        ],
      );
      insertedOldDues += 1;
    }
    insertedPay += 1;
    insertedPaid += totals.paid;
  }

  const [devices] = await conn.query(`SELECT id FROM \`${BRANCH}\`.gate_passes WHERE hostel_id = ? LIMIT 1`, [HOSTEL_ID]);
  const branchDevice = (await conn.query(`SELECT id FROM \`${BRANCH}\`.gate_devices WHERE hostel_id = ? LIMIT 1`, [HOSTEL_ID]))[0][0];
  const masterDevice = (await conn.query(`SELECT id FROM \`${MASTER}\`.gate_devices WHERE hostel_id = ? LIMIT 1`, [HOSTEL_ID]))[0][0];

  const accessByNameRoom = new Map(plan.accessRows.map((row) => [`${normName(row.name)}|${row.room}`, row]));
  const [liveTenants] = await conn.query(
    `SELECT t.id, t.full_name, t.status, t.bio_id, t.move_in_date, r.room_number
     FROM \`${BRANCH}\`.tenants t
     LEFT JOIN \`${BRANCH}\`.rooms r ON r.id = t.room_id
     WHERE t.hostel_id = ? AND t.deleted_at IS NULL AND t.status IN ('active','pending')`,
    [HOSTEL_ID],
  );

  await conn.query(
    `UPDATE \`${BRANCH}\`.gate_passes SET pin = CONCAT('t', id), updated_at = ? WHERE hostel_id = ? AND person_type = 'resident'`,
    [now, HOSTEL_ID],
  );
  await conn.query(
    `UPDATE \`${MASTER}\`.gate_passes SET pin = CONCAT('t', id), updated_at = ? WHERE hostel_id = ? AND person_type = 'resident'`,
    [now, HOSTEL_ID],
  );

  const upsertPass = async (dbName, deviceId, tenant, access, pin) => {
    if (!deviceId) return;
    const [existing] = await conn.query(
      `SELECT id FROM \`${dbName}\`.gate_passes WHERE hostel_id = ? AND person_type = 'resident' AND person_id = ? LIMIT 1`,
      [HOSTEL_ID, tenant.id],
    );
    const holdReason = access === 'hold' ? 'Rent unpaid after grace period' : (access === 'removed' ? 'Resident is not active at this PG' : null);
    if (existing.length) {
      await conn.query(
        `UPDATE \`${dbName}\`.gate_passes SET pin = ?, access = ?, hold_reason = ?, sync_state = 'pending', updated_at = ? WHERE id = ?`,
        [pin, access, holdReason, now, existing[0].id],
      );
    } else if (pin) {
      await conn.query(
        `INSERT INTO \`${dbName}\`.gate_passes
          (hostel_id, device_id, person_type, person_id, pin, access, sync_state, hold_reason, created_at, updated_at)
         VALUES (?, ?, 'resident', ?, ?, ?, 'pending', ?, ?, ?)`,
        [HOSTEL_ID, deviceId, tenant.id, pin, access, holdReason, now, now],
      );
    }
  };

  for (const tenant of liveTenants) {
    const accessRow = accessByNameRoom.get(`${normName(cleanTenantName(tenant.full_name, tenant.room_number))}|${tenant.room_number}`);
    let access = 'removed';
    if (tenant.status === 'pending') access = 'removed';
    else if (accessRow?.allowed) access = 'open';
    else access = 'hold';
    const pin = tenant.bio_id != null ? String(tenant.bio_id) : null;
    await upsertPass(BRANCH, branchDevice?.id, tenant, access, pin);
    await upsertPass(MASTER, masterDevice?.id, tenant, access, pin);
  }

  const restorePins = async (dbName) => {
    await conn.query(
      `UPDATE \`${dbName}\`.gate_passes p
       JOIN \`${BRANCH}\`.tenants t ON t.id = p.person_id
       SET p.pin = CAST(t.bio_id AS CHAR), p.updated_at = ?
       WHERE p.hostel_id = ? AND p.person_type = 'resident' AND p.pin LIKE 't%' AND t.bio_id IS NOT NULL`,
      [now, HOSTEL_ID],
    );
  };
  await restorePins(BRANCH);
  await restorePins(MASTER);

  const [payCheck] = await conn.query(
    `SELECT COUNT(*) AS n, ROUND(SUM(paid_amount),2) AS paid FROM \`${BRANCH}\`.rent_payments WHERE hostel_id = ? AND deleted_at IS NULL`,
    [HOSTEL_ID],
  );
  const [bioDup] = await conn.query(
    `SELECT bio_id, COUNT(*) n FROM \`${BRANCH}\`.tenants
     WHERE hostel_id = ? AND deleted_at IS NULL AND status = 'active' AND bio_id IS NOT NULL
     GROUP BY bio_id HAVING n > 1`,
    [HOSTEL_ID],
  );
  if (Number(payCheck[0].n) !== plan.paymentRows.length + insertedOldDues) {
    throw new Error(`Payment count ${payCheck[0].n} != ${plan.paymentRows.length + insertedOldDues}`);
  }
  if (Math.abs(Number(payCheck[0].paid) - plan.paySum) > 0.01) {
    throw new Error(`Paid sum ${payCheck[0].paid} != ${plan.paySum}`);
  }
  if (bioDup.length) throw new Error(`Duplicate bio_id values remain: ${bioDup.length}`);

  return {
    paymentsDeleted: deleted.affectedRows,
    paymentsInserted: insertedPay,
    paidInserted: insertedPaid,
    unusedDeviceHint: Boolean(devices),
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const conn = await connect();
  try {
    const state = await loadState(conn);
    const plan = planSync(state);
    const report = printReport(plan);
    fs.writeFileSync(path.join(OUT_DIR, 'dry-run-report.json'), JSON.stringify(report, null, 2));
    writeCsv(
      path.join(OUT_DIR, 'bio_id_map.csv'),
      plan.bioPlan.map((row) => ({
        tenant_id: row.tenantId || '',
        full_name: row.name,
        room_number: row.room,
        phone: row.phone,
        bio_id: row.bio_id || '',
        source: row.source,
      })),
      ['tenant_id', 'full_name', 'room_number', 'phone', 'bio_id', 'source'],
    );
    writeCsv(
      path.join(OUT_DIR, 'restricted_tenants.csv'),
      plan.accessRows.filter((row) => !row.allowed),
      ['name', 'room', 'bio_id', 'due_date', 'grace_end_date', 'paid_status', 'previous_balance', 'reason'],
    );
    writeCsv(
      path.join(OUT_DIR, 'missing_active_tenants.csv'),
      plan.missingActive.map((row) => ({
        tenant_id: row.id, full_name: row.full_name, phone: row.phone, room_number: row.room_number, bio_id: row.bio_id, status: row.status,
      })),
      ['tenant_id', 'full_name', 'phone', 'room_number', 'bio_id', 'status'],
    );
    console.log('reports', OUT_DIR);

    if (!APPLY) {
      console.log('Dry run only. Re-run with --apply to write.');
      return;
    }
    if (plan.invalidActiveDates.length) throw new Error('Active tenants have invalid move-in dates');
    if (plan.bioDupes.length) throw new Error('Planned bio_id values are not unique');

    const backupDir = path.join(__dirname, '..', 'backups', `skyin-pre-sync-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    await dumpBackup(conn, backupDir);
    console.log('backup', backupDir);

    const [openMonth] = await conn.query(`SHOW COLUMNS FROM \`${BRANCH}\`.rent_payments LIKE 'open_month'`);
    const extraChargeSlot = String(openMonth[0]?.Extra || '').includes('GENERATED')
      && String((await conn.query(`SHOW CREATE TABLE \`${BRANCH}\`.rent_payments`))[0][0]['Create Table']).includes('extra_charge%');
    if (!extraChargeSlot) {
      const [tenantIndexes] = await conn.query(`SHOW INDEX FROM \`${BRANCH}\`.rent_payments WHERE Column_name = 'tenant_id'`);
      if (!tenantIndexes.some((row) => row.Key_name === 'idx_rent_tenant_id')) {
        await conn.query(`ALTER TABLE \`${BRANCH}\`.rent_payments ADD INDEX idx_rent_tenant_id (tenant_id)`);
      }
      await conn.query(`ALTER TABLE \`${BRANCH}\`.rent_payments DROP INDEX uq_rent_tenant_month`);
      await conn.query(
        `ALTER TABLE \`${BRANCH}\`.rent_payments
         MODIFY open_month varchar(7) GENERATED ALWAYS AS (
           IF(status = 'cancelled' OR notes LIKE 'extra_charge%', NULL, month_year)
         ) VIRTUAL`,
      );
      await conn.query(
        `ALTER TABLE \`${BRANCH}\`.rent_payments ADD UNIQUE KEY uq_rent_tenant_month (tenant_id, open_month)`,
      );
    }

    await conn.beginTransaction();
    try {
      const applied = await applyPlan(conn, plan);
      await conn.commit();
      console.log('applied', JSON.stringify({ backupDir, ...applied, paidSum: plan.paySum }));
    } catch (error) {
      await conn.rollback();
      throw error;
    }
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error('SYNC_FAILED', error.message);
  if (error.sql) console.error('SQL', String(error.sql).slice(0, 240));
  process.exit(1);
});
