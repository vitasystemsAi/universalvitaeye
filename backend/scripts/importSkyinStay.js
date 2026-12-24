/**
 * One-shot import of SKY IN staying tenants into vitastay_skyin_001.
 * Aborts if that branch already has rooms. Does not print secrets.
 */
require('dotenv').config();
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const mysql = require('mysql2/promise');

const JSON_PATH = require('path').join(__dirname, '..', '..', 'pgms_backup_user15_2026-11-05_073107.json');
const BRANCH = 'vitastay_skyin_001';
const HOSTEL_ID = 16;
const EMAIL_DOMAIN = 'tenants.vitastay.local';
const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_ROUNDS, 10) || 12;

const FLOOR = {
  'GROUND FLOOR': 0,
  'FIRST FLOOR': 1,
  'SECOND FLOOR': 2,
  'THIRD FLOOR': 3,
  'FOURTH FLOOR': 4,
  'FIFTH FLOOR': 5,
};

const roomType = (sharing) => {
  if (sharing <= 1) return 'single';
  if (sharing === 2) return 'double';
  if (sharing === 3) return 'triple';
  return 'dormitory';
};

const normalizeRoom = (raw) => {
  const s = String(raw || '').trim().replace(/\s+/g, ' ');
  const match = s.match(/^(.*?)(?:\s+)(a\/c|ac)$/i);
  if (!match || !match[1].trim()) return { roomNumber: s, isAc: false };
  return { roomNumber: match[1].trim(), isAc: true };
};

const dateOnly = (value) => {
  if (!value) return null;
  const text = String(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
};

const money = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const splitName = (name) => {
  const full = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 255);
  const parts = full.split(' ').filter(Boolean);
  const first = (parts.shift() || 'Tenant').slice(0, 100);
  const last = (parts.join(' ') || '-').slice(0, 100);
  return { full, first, last };
};

const isPrasad = (tenant) => {
  const name = String(tenant.name || '').trim().toLowerCase();
  const digits = String(tenant.mobile || '').replace(/\D/g, '');
  return tenant.tenant_id === 19 || name === 'prasad kitchen' || digits === '0000000000';
};

const phoneOf = (mobile) => {
  const phone = String(mobile || '').trim();
  if (!phone || phone.length > 20) {
    throw new Error(`Phone does not fit users.phone: ${phone}`);
  }
  return phone;
};

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

async function insertChunks(conn, sqlPrefix, rows, size = 100) {
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    await conn.query(`${sqlPrefix} ?`, [chunk]);
  }
}

async function main() {
  const backup = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  const tables = backup.tables;
  const floors = new Map(tables.floors.data.map((row) => [row.floor_id, row]));
  const rooms = tables.rooms.data;
  const beds = tables.beds.data;
  const tenants = tables.tenants.data;

  const roomById = new Map();
  const normalized = [];
  for (const room of rooms) {
    const floor = floors.get(room.floor_id);
    if (!floor || FLOOR[floor.floor_name] === undefined) {
      throw new Error(`Unknown floor for room ${room.room_id}`);
    }
    const { roomNumber, isAc } = normalizeRoom(room.room_number);
    if (!roomNumber || roomNumber.length > 20) throw new Error(`Bad room number ${room.room_number}`);
    normalized.push({
      sourceId: room.room_id,
      roomNumber,
      isAc,
      floor: FLOOR[floor.floor_name],
      sharing: Number(room.sharing_capacity) || 1,
      baseRent: money(room.base_rent) || 0,
    });
    roomById.set(room.room_id, normalized[normalized.length - 1]);
  }
  const numbers = normalized.map((room) => room.roomNumber);
  if (new Set(numbers).size !== numbers.length) throw new Error('Normalized room numbers collide');

  const bedById = new Map();
  const bedsByRoom = new Map();
  for (const bed of beds) {
    const room = roomById.get(bed.room_id);
    if (!room) throw new Error(`Bed ${bed.bed_id} has no room`);
    const bedNumber = String(bed.bed_number || '').trim();
    if (!bedNumber || bedNumber.length > 10) throw new Error(`Bad bed number ${bed.bed_number}`);
    const row = {
      sourceId: bed.bed_id,
      roomSourceId: bed.room_id,
      bedNumber,
      cost: money(bed.bed_cost) || 0,
      advance: money(bed.advance_amount) || 0,
    };
    bedById.set(bed.bed_id, row);
    if (!bedsByRoom.has(bed.room_id)) bedsByRoom.set(bed.room_id, []);
    bedsByRoom.get(bed.room_id).push(row);
  }
  for (const [roomId, list] of bedsByRoom) {
    const labels = list.map((bed) => bed.bedNumber);
    if (new Set(labels).size !== labels.length) throw new Error(`Duplicate bed labels in room ${roomId}`);
  }

  const staying = [];
  let skippedVacated = 0;
  let skippedPrasad = 0;
  let skippedOther = 0;
  for (const tenant of tenants) {
    if (isPrasad(tenant)) {
      skippedPrasad += 1;
      continue;
    }
    if (tenant.status === 'Vacated') {
      skippedVacated += 1;
      continue;
    }
    if (tenant.status !== 'Staying') {
      skippedOther += 1;
      continue;
    }
    if (!tenant.bed_id || !bedById.has(tenant.bed_id)) {
      throw new Error(`Staying tenant ${tenant.tenant_id} has no bed`);
    }
    staying.push(tenant);
  }
  const usedBeds = new Set(staying.map((tenant) => tenant.bed_id));
  if (usedBeds.size !== staying.length) throw new Error('Two staying tenants share a bed');

  const people = staying.map((tenant) => {
    const bed = bedById.get(tenant.bed_id);
    const names = splitName(tenant.name);
    const phone = phoneOf(tenant.mobile);
    const digits = phone.replace(/\D/g, '');
    if (!digits) throw new Error(`Tenant ${tenant.tenant_id} has no phone digits`);
    const gender = tenant.gender === 'Male' ? 'male' : tenant.gender === 'Female' ? 'female' : null;
    const due = Number(tenant.rent_cycle_day);
    return {
      sourceId: tenant.tenant_id,
      email: `skyin.${digits}@${EMAIL_DOMAIN}`,
      phone,
      ...names,
      gender,
      bed,
      room: roomById.get(bed.roomSourceId),
      monthlyRent: money(tenant.custom_rent) ?? bed.cost,
      advance: money(tenant.custom_advance) ?? bed.advance,
      moveIn: dateOnly(tenant.joining_date),
      nextDue: dateOnly(tenant.expiry_date),
      dueDay: due >= 1 && due <= 31 ? due : null,
      company: tenant.occupation ? String(tenant.occupation).slice(0, 255) : null,
    };
  });
  const emails = people.map((person) => person.email);
  if (new Set(emails).size !== emails.length) throw new Error('Duplicate tenant emails after phone normalization');

  console.log(JSON.stringify({
    rooms: normalized.length,
    acRooms: normalized.filter((room) => room.isAc).length,
    beds: beds.length,
    staying: people.length,
    occupiedBeds: usedBeds.size,
    vacantBeds: beds.length - usedBeds.size,
    skippedPrasad,
    skippedVacated,
    skippedOther,
  }));

  const conn = await mysql.createConnection({
    host: process.env.RDS_HOST,
    port: Number(process.env.RDS_PORT || 3306),
    user: process.env.RDS_USER,
    password: process.env.RDS_PASSWORD || '',
    database: process.env.RDS_NAME || 'nivas_hostel',
    ssl: { rejectUnauthorized: false },
    multipleStatements: false,
  });

  const [existingRooms] = await conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.rooms`);
  const [existingBeds] = await conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.beds`);
  const [existingTenants] = await conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.tenants`);
  if (existingRooms[0].n || existingBeds[0].n || existingTenants[0].n) {
    throw new Error(`Branch already has data rooms=${existingRooms[0].n} beds=${existingBeds[0].n} tenants=${existingTenants[0].n}`);
  }
  const [hostel] = await conn.query(
    `SELECT id, name FROM \`${BRANCH}\`.hostels WHERE id = ?`,
    [HOSTEL_ID]
  );
  if (!hostel.length) throw new Error('SkyIn hostel row missing in branch database');

  const [emailHits] = await conn.query(
    `SELECT email FROM users WHERE email IN (?)`,
    [emails]
  );
  if (emailHits.length) throw new Error(`Email already used: ${emailHits.length}`);

  console.log('hashing login passwords');
  let hashed = 0;
  const hashes = await mapPool(people, 8, async () => {
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), BCRYPT_ROUNDS);
    hashed += 1;
    if (hashed % 100 === 0) console.log(`hashed ${hashed}`);
    return hash;
  });

  await conn.beginTransaction();
  try {
    await insertChunks(
      conn,
      `INSERT INTO users
        (email, password, role, first_name, last_name, phone, wa_opt_in, is_active, is_locked, email_verified, created_at, updated_at)
       VALUES`,
      people.map((person, index) => [
        person.email,
        hashes[index],
        'tenant',
        person.first,
        person.last,
        person.phone,
        0,
        1,
        0,
        0,
        new Date(),
        new Date(),
      ])
    );
    const [userRows] = await conn.query(
      `SELECT id, email FROM users WHERE email IN (?)`,
      [emails]
    );
    if (userRows.length !== people.length) throw new Error('User insert count mismatch');
    const userIdByEmail = new Map(userRows.map((row) => [row.email, row.id]));

    const now = new Date();
    await insertChunks(
      conn,
      `INSERT INTO \`${BRANCH}\`.rooms
        (hostel_id, room_number, floor, room_type, sharing_type, is_ac, has_attached_bath, rent, status,
         cleaning_status, maintenance_status, is_active, created_at, updated_at)
       VALUES`,
      normalized.map((room) => {
        const roomBeds = bedsByRoom.get(room.sourceId) || [];
        const listed = room.baseRent > 0 ? room.baseRent : Math.max(0, ...roomBeds.map((bed) => bed.cost));
        const occupied = roomBeds.some((bed) => usedBeds.has(bed.sourceId));
        return [
          HOSTEL_ID,
          room.roomNumber,
          room.floor,
          roomType(room.sharing),
          room.sharing,
          room.isAc ? 1 : 0,
          0,
          listed,
          occupied ? 'occupied' : 'vacant',
          'clean',
          'none',
          1,
          now,
          now,
        ];
      })
    );
    const [roomRows] = await conn.query(
      `SELECT id, room_number FROM \`${BRANCH}\`.rooms WHERE hostel_id = ?`,
      [HOSTEL_ID]
    );
    if (roomRows.length !== normalized.length) throw new Error('Room insert count mismatch');
    const roomIdByNumber = new Map(roomRows.map((row) => [row.room_number, row.id]));

    await insertChunks(
      conn,
      `INSERT INTO \`${BRANCH}\`.beds (room_id, bed_number, status, created_at, updated_at) VALUES`,
      beds.map((bed) => {
        const room = roomById.get(bed.room_id);
        const roomId = roomIdByNumber.get(room.roomNumber);
        if (!roomId) throw new Error(`Missing inserted room ${room.roomNumber}`);
        return [
          roomId,
          String(bed.bed_number).trim(),
          usedBeds.has(bed.bed_id) ? 'occupied' : 'vacant',
          now,
          now,
        ];
      })
    );
    const [bedRows] = await conn.query(
      `SELECT b.id, b.room_id, b.bed_number
       FROM \`${BRANCH}\`.beds b
       JOIN \`${BRANCH}\`.rooms r ON r.id = b.room_id
       WHERE r.hostel_id = ?`,
      [HOSTEL_ID]
    );
    if (bedRows.length !== beds.length) throw new Error('Bed insert count mismatch');
    const bedIdByKey = new Map(bedRows.map((row) => [`${row.room_id}|${row.bed_number}`, row.id]));

    await insertChunks(
      conn,
      `INSERT INTO \`${BRANCH}\`.tenants
        (user_id, hostel_id, room_id, bed_id, employee_id, full_name, gender, company,
         move_in_date, advance_amount, monthly_rent, rent_due_day, next_rent_due_date,
         status, created_at, updated_at)
       VALUES`,
      people.map((person) => {
        const roomId = roomIdByNumber.get(person.room.roomNumber);
        const bedId = bedIdByKey.get(`${roomId}|${person.bed.bedNumber}`);
        const userId = userIdByEmail.get(person.email);
        if (!roomId || !bedId || !userId) throw new Error(`Link missing for tenant ${person.sourceId}`);
        return [
          userId,
          HOSTEL_ID,
          roomId,
          bedId,
          `pgms-${person.sourceId}`,
          person.full,
          person.gender,
          person.company,
          person.moveIn,
          person.advance,
          person.monthlyRent,
          person.dueDay,
          person.nextDue,
          'active',
          now,
          now,
        ];
      })
    );

    const [[roomCount], [acCount], [bedCount], [occBeds], [tenantCount], [prasadCount]] = await Promise.all([
      conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.rooms WHERE hostel_id = ?`, [HOSTEL_ID]),
      conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.rooms WHERE hostel_id = ? AND is_ac = 1`, [HOSTEL_ID]),
      conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.beds b JOIN \`${BRANCH}\`.rooms r ON r.id = b.room_id WHERE r.hostel_id = ?`, [HOSTEL_ID]),
      conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.beds b JOIN \`${BRANCH}\`.rooms r ON r.id = b.room_id WHERE r.hostel_id = ? AND b.status = 'occupied'`, [HOSTEL_ID]),
      conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.tenants WHERE hostel_id = ? AND status = 'active'`, [HOSTEL_ID]),
      conn.query(`SELECT COUNT(*) AS n FROM \`${BRANCH}\`.tenants WHERE full_name LIKE '%prasad kitchen%'`),
    ]);
    const check = {
      rooms: roomCount[0].n,
      acRooms: acCount[0].n,
      beds: bedCount[0].n,
      occupiedBeds: occBeds[0].n,
      tenants: tenantCount[0].n,
      prasad: prasadCount[0].n,
    };
    console.log('verify', JSON.stringify(check));
    if (check.rooms !== 161 || check.acRooms !== 26 || check.beds !== 598 || check.occupiedBeds !== 540 || check.tenants !== 540 || check.prasad !== 0) {
      throw new Error(`Verification failed ${JSON.stringify(check)}`);
    }
    const [sample] = await conn.query(
      `SELECT room_number, is_ac FROM \`${BRANCH}\`.rooms
       WHERE hostel_id = ? AND room_number IN ('312','119','101','G1','330')
       ORDER BY room_number`,
      [HOSTEL_ID]
    );
    console.log('sample_rooms', JSON.stringify(sample));
    const acByNumber = new Map(sample.map((row) => [row.room_number, Number(row.is_ac)]));
    if (acByNumber.get('312') !== 1 || acByNumber.get('119') !== 1 || acByNumber.get('330') !== 1) {
      throw new Error('AC rooms were not marked air-conditioned');
    }
    if (acByNumber.get('101') !== 0 || acByNumber.get('G1') !== 0) {
      throw new Error('Non-AC rooms were marked air-conditioned');
    }

    await conn.commit();
    console.log('committed');
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    await conn.end();
  }
}

main().catch((error) => {
  console.error('IMPORT_FAILED', error.message);
  process.exit(1);
});
