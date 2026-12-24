/**
 * Seed realistic QA data into Lakeview Co-Living (QA Test) only.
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
const { GATE_GRACE_DAYS, rentStanding } = require('../services/gateRules');
const { displayTenantName } = require('../utils/tenantDisplayName');

const APPLY = process.argv.includes('--apply');
const VERIFY = process.argv.includes('--verify');
const MASTER = process.env.RDS_NAME || 'nivas_hostel';
const SKYIN_ID = 16;
const SKYIN_DB = 'vitastay_skyin_001';
const EMAIL_DOMAIN = 'tenants.vitastay.local';
const BCRYPT_ROUNDS = parseInt(process.env.BCRYPT_ROUNDS, 10) || 12;
const TODAY = dayjs().format('YYYY-MM-DD');
const MONTH = '2026-12';
const DEVICE_SERIAL = 'QA-LVCLQA03-GATE';
const QA_TAG = 'lakeview-qa-seed';

const ROOMS = [
  { room_number: 'G1', floor: 0, room_type: 'double', sharing_type: 2, is_ac: 0, rent: 8000, beds: ['A', 'B'] },
  { room_number: 'G2', floor: 0, room_type: 'triple', sharing_type: 3, is_ac: 0, rent: 7500, beds: ['A', 'B', 'C'] },
  { room_number: '101', floor: 1, room_type: 'dormitory', sharing_type: 4, is_ac: 0, rent: 7000, beds: ['A', 'B', 'C', 'D'] },
  { room_number: '102', floor: 1, room_type: 'dormitory', sharing_type: 5, is_ac: 0, rent: 6500, beds: ['A', 'B', 'C', 'D', 'E'] },
  { room_number: '103', floor: 1, room_type: 'double', sharing_type: 2, is_ac: 0, rent: 8000, beds: ['A', 'B'] },
  { room_number: '201', floor: 2, room_type: 'single', sharing_type: 1, is_ac: 1, rent: 14000, beds: ['A'] },
  { room_number: '202', floor: 2, room_type: 'double', sharing_type: 2, is_ac: 1, rent: 11000, beds: ['A', 'B'] },
  { room_number: '203', floor: 2, room_type: 'triple', sharing_type: 3, is_ac: 1, rent: 9500, beds: ['A', 'B', 'C'] },
  { room_number: '204', floor: 2, room_type: 'dormitory', sharing_type: 4, is_ac: 1, rent: 8500, beds: ['A', 'B', 'C', 'D'] },
];

const TENANTS = [
  { n: '01', room: 'G1', bed: 'A', status: 'active', dueDay: 5, moveIn: '2026-03-05', rent: 8000, pay: { status: 'paid', method: 'upi', paid: 8000, ref: 'QAUTR000001', paidDate: '2026-12-04' }, case: 'paid_upi' },
  { n: '02', room: 'G1', bed: 'B', status: 'active', dueDay: 12, moveIn: '2026-04-12', rent: 8000, pay: { status: 'paid', method: 'cash', paid: 8000, ref: 'QACASH000002', paidDate: '2026-12-11' }, case: 'paid_cash' },
  { n: '03', room: 'G2', bed: 'A', status: 'active', dueDay: 18, moveIn: '2026-05-18', rent: 7500, pay: { status: 'paid', method: 'card', paid: 7500, ref: 'QACARD000003', paidDate: '2026-12-17' }, case: 'paid_card' },
  { n: '04', room: 'G2', bed: 'B', status: 'active', dueDay: 8, moveIn: '2026-06-08', rent: 7500, pay: { status: 'paid', method: 'upi', paid: 7500, ref: 'QAUTR000004', paidDate: '2026-12-07', notes: 'split: UPI 4000 QAUTR000004 + Cash 3500 QACASH000004', split: true }, case: 'split_upi_cash' },
  { n: '05', room: '101', bed: 'A', status: 'active', dueDay: 22, moveIn: '2026-07-22', rent: 7000, pay: { status: 'partial', method: 'upi', paid: 3000, ref: 'QAUTR000005', paidDate: '2026-12-22', notes: 'partial payment remaining 4000' }, case: 'partial_in_grace' },
  { n: '06', room: '101', bed: 'B', status: 'active', dueDay: 28, moveIn: '2026-08-28', rent: 7000, pay: { status: 'pending', method: 'cash', paid: 0, previous: 4500, notes: 'previous_balance=4500' }, case: 'previous_balance' },
  { n: '07', room: '101', bed: 'C', status: 'pending', dueDay: 4, moveIn: '2027-01-04', rent: 7000, pay: null, case: 'pending_hold' },
  { n: '08', room: '102', bed: 'A', status: 'active', dueDay: 28, moveIn: '2026-02-28', rent: 6500, pay: { status: 'pending', method: 'cash', paid: 0 }, case: 'unpaid_before_due' },
  { n: '09', room: '102', bed: 'B', status: 'active', dueDay: 10, moveIn: '2026-01-10', rent: 6500, pay: { status: 'overdue', method: 'cash', paid: 0 }, case: 'overdue_past_grace' },
  { n: '10', room: '102', bed: 'C', status: 'active', dueDay: 22, moveIn: '2026-09-22', rent: 6500, pay: { status: 'pending', method: 'cash', paid: 0 }, case: 'unpaid_in_grace' },
  { n: '11', room: '201', bed: 'A', status: 'active', dueDay: 1, moveIn: '2026-03-01', rent: 14000, pay: { status: 'paid', method: 'upi', paid: 14000, ref: 'QAUTR000011', paidDate: '2026-12-01' }, case: 'paid_ac_single' },
  { n: '12', room: '202', bed: 'A', status: 'active', dueDay: 15, moveIn: '2026-04-15', rent: 11000, pay: { status: 'paid', method: 'cash', paid: 11000, ref: 'QACASH000012', paidDate: '2026-12-14' }, case: 'paid_ac_double' },
  { n: '13', room: '203', bed: 'A', status: 'active', dueDay: 7, moveIn: '2026-05-07', rent: 9500, pay: { status: 'paid', method: 'upi', paid: 9500, ref: 'QAUTR000013', paidDate: '2026-12-06' }, extra: { amount: 178, method: 'cash', ref: 'QACASH000178', paidDate: '2026-12-18' }, case: 'extra_charge' },
  { n: '14', room: '203', bed: 'B', status: 'active', dueDay: 22, moveIn: '2026-10-22', rent: 9500, pay: { status: 'pending', method: 'cash', paid: 0 }, case: 'unpaid_in_grace' },
  { n: '15', room: '204', bed: 'A', status: 'active', dueDay: 3, moveIn: '2026-06-03', rent: 8500, pay: { status: 'paid', method: 'card', paid: 8500, ref: 'QACARD000015', paidDate: '2026-12-02' }, case: 'paid_ac_four' },
  { n: '16', room: '204', bed: 'B', status: 'active', dueDay: 16, moveIn: '2026-07-16', rent: 8500, pay: { status: 'paid', method: 'upi', paid: 8500, ref: 'QAUTR000016', paidDate: '2026-12-15' }, case: 'paid_ac_four' },
  { n: '17', room: '204', bed: 'C', status: 'pending', dueDay: 4, moveIn: '2027-01-04', rent: 8500, pay: null, case: 'pending_hold' },
  { n: '18', room: null, bed: null, status: 'moved_out', dueDay: 9, moveIn: '2026-01-09', moveOut: '2026-11-30', rent: 8000, pay: { status: 'paid', method: 'cash', paid: 8000, ref: 'QACASH000018', paidDate: '2026-11-08', month: '2026-11' }, case: 'moved_out', lastRoom: '103' },
].map((row) => ({
  ...row,
  name: `QA Tenant ${row.n}`,
  phone: `90000001${row.n}`,
  email: `qa.lakeview.90000001${row.n}@${EMAIL_DOMAIN}`,
  bio_id: 9000 + Number(row.n),
}));

const connect = () => mysql.createConnection({
  host: process.env.RDS_HOST,
  port: Number(process.env.RDS_PORT || 3306),
  user: process.env.RDS_USER,
  password: process.env.RDS_PASSWORD || '',
  database: MASTER,
  ssl: { rejectUnauthorized: false },
  dateStrings: true,
});

const dueDateFor = (monthYear, dueDay) => {
  const day = Math.min(Math.max(Number(dueDay) || 1, 1), dayjs(`${monthYear}-01`).daysInMonth());
  return `${monthYear}-${String(day).padStart(2, '0')}`;
};

const expectedAccess = (tenant) => {
  if (tenant.status !== 'active') return { access: 'removed', label: 'not_active', reason: tenant.status };
  const invoices = [];
  if (tenant.pay) {
    const previous = Number(tenant.pay.previous || 0);
    const total = tenant.rent + previous;
    invoices.push({
      status: tenant.pay.status,
      due_date: dueDateFor(tenant.pay.month || MONTH, tenant.dueDay),
      total_amount: total,
      paid_amount: tenant.pay.paid,
    });
  }
  if (tenant.extra) {
    invoices.push({
      status: 'paid',
      due_date: tenant.extra.paidDate,
      total_amount: tenant.extra.amount,
      paid_amount: tenant.extra.amount,
    });
  }
  const standing = rentStanding(invoices, TODAY);
  if (standing.state === 'hold') return { access: 'hold', label: 'Restricted', reason: standing.state, standing };
  return { access: 'open', label: 'Allowed', reason: standing.state, standing };
};

async function resolveTarget(conn) {
  const [rows] = await conn.query(
    `SELECT id, name, code, status, database_name
     FROM hostels
     WHERE deleted_at IS NULL
       AND (name LIKE '%Lake%' OR database_name LIKE '%lake%' OR code LIKE '%LVCL%' OR name LIKE '%Lakeview%')`,
  );
  if (rows.length !== 1) {
    throw new Error(`Lake View QA lookup is ambiguous or missing (${rows.length} matches)`);
  }
  const hostel = rows[0];
  const db = String(hostel.database_name || '');
  if (Number(hostel.id) === SKYIN_ID || db === SKYIN_DB) {
    throw new Error('Refusing to seed Sky In PG');
  }
  if (!/^vitastay_[a-z0-9_]+$/.test(db)) throw new Error('Unsafe or missing branch database name');
  if (!/qa/i.test(`${hostel.name} ${hostel.code} ${db}`)) {
    throw new Error('Resolved hostel is not marked as QA');
  }
  const [sky] = await conn.query(`SELECT id, database_name FROM hostels WHERE id = ?`, [SKYIN_ID]);
  if (!sky[0] || sky[0].database_name !== SKYIN_DB) throw new Error('Sky In identity check failed');
  const [dbExists] = await conn.query(`SHOW DATABASES LIKE ?`, [db]);
  if (!dbExists.length) throw new Error(`Branch database ${db} is missing`);
  return hostel;
}

async function skyinSnapshot(conn) {
  const [rows] = await conn.query(`
    SELECT
      (SELECT COUNT(*) FROM \`${SKYIN_DB}\`.rooms WHERE hostel_id = ? AND deleted_at IS NULL) AS rooms,
      (SELECT COUNT(*) FROM \`${SKYIN_DB}\`.beds b JOIN \`${SKYIN_DB}\`.rooms r ON r.id = b.room_id
        WHERE r.hostel_id = ? AND b.deleted_at IS NULL AND r.deleted_at IS NULL) AS beds,
      (SELECT COUNT(*) FROM \`${SKYIN_DB}\`.tenants WHERE hostel_id = ? AND deleted_at IS NULL AND status IN ('active','pending')) AS live_tenants,
      (SELECT COUNT(*) FROM \`${SKYIN_DB}\`.rent_payments WHERE hostel_id = ? AND deleted_at IS NULL) AS payments
  `, [SKYIN_ID, SKYIN_ID, SKYIN_ID, SKYIN_ID]);
  return rows[0];
}

async function dumpBackup(conn, branch, hostelId, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const dumps = {
    master_hostel: [`SELECT id, name, status, capacity, total_floors, database_name FROM hostels WHERE id = ?`, [hostelId]],
    branch_hostel: [`SELECT id, name, status, capacity, total_floors FROM \`${branch}\`.hostels WHERE id = ?`, [hostelId]],
    rooms: [`SELECT * FROM \`${branch}\`.rooms WHERE hostel_id = ?`, [hostelId]],
    beds: [`SELECT b.* FROM \`${branch}\`.beds b JOIN \`${branch}\`.rooms r ON r.id = b.room_id WHERE r.hostel_id = ?`, [hostelId]],
    tenants: [`SELECT * FROM \`${branch}\`.tenants WHERE hostel_id = ?`, [hostelId]],
    payments: [`SELECT * FROM \`${branch}\`.rent_payments WHERE hostel_id = ?`, [hostelId]],
    assignments: [`SELECT a.* FROM \`${branch}\`.bed_assignments a JOIN \`${branch}\`.tenants t ON t.id = a.tenant_id WHERE t.hostel_id = ?`, [hostelId]],
    branch_devices: [`SELECT * FROM \`${branch}\`.gate_devices WHERE hostel_id = ?`, [hostelId]],
    branch_passes: [`SELECT * FROM \`${branch}\`.gate_passes WHERE hostel_id = ?`, [hostelId]],
    master_devices: [`SELECT * FROM gate_devices WHERE hostel_id = ?`, [hostelId]],
    master_passes: [`SELECT * FROM gate_passes WHERE hostel_id = ?`, [hostelId]],
  };
  const manifest = [];
  for (const [name, [sql, params]] of Object.entries(dumps)) {
    const [rows] = await conn.query(sql, params);
    fs.writeFileSync(path.join(dest, `${name}.json`), JSON.stringify(rows));
    manifest.push(`${name}: ${rows.length}`);
  }
  fs.writeFileSync(path.join(dest, 'MANIFEST.txt'), `${manifest.join('\n')}\n`);
}

async function ensureExtraChargeSlot(conn, branch) {
  const [openMonth] = await conn.query(`SHOW COLUMNS FROM \`${branch}\`.rent_payments LIKE 'open_month'`);
  const createSql = String((await conn.query(`SHOW CREATE TABLE \`${branch}\`.rent_payments`))[0][0]['Create Table']);
  const ready = String(openMonth[0]?.Extra || '').includes('GENERATED') && createSql.includes('extra_charge%');
  if (ready) return false;
  const [tenantIndexes] = await conn.query(`SHOW INDEX FROM \`${branch}\`.rent_payments WHERE Column_name = 'tenant_id'`);
  if (!tenantIndexes.some((row) => row.Key_name === 'idx_rent_tenant_id')) {
    await conn.query(`ALTER TABLE \`${branch}\`.rent_payments ADD INDEX idx_rent_tenant_id (tenant_id)`);
  }
  const [unique] = await conn.query(`SHOW INDEX FROM \`${branch}\`.rent_payments WHERE Key_name = 'uq_rent_tenant_month'`);
  if (unique.length) await conn.query(`ALTER TABLE \`${branch}\`.rent_payments DROP INDEX uq_rent_tenant_month`);
  await conn.query(
    `ALTER TABLE \`${branch}\`.rent_payments
     MODIFY open_month varchar(7) GENERATED ALWAYS AS (
       IF(status = 'cancelled' OR notes LIKE 'extra_charge%', NULL, month_year)
     ) VIRTUAL`,
  );
  await conn.query(`ALTER TABLE \`${branch}\`.rent_payments ADD UNIQUE KEY uq_rent_tenant_month (tenant_id, open_month)`);
  return true;
}

async function upsertDevice(conn, dbName, hostelId, now) {
  const [existing] = await conn.query(
    `SELECT id FROM \`${dbName}\`.gate_devices WHERE hostel_id = ? AND serial = ? LIMIT 1`,
    [hostelId, DEVICE_SERIAL],
  );
  if (existing[0]) return existing[0].id;
  const [inserted] = await conn.query(
    `INSERT INTO \`${dbName}\`.gate_devices (hostel_id, name, serial, device_key, created_at, updated_at)
     VALUES (?, 'QA dummy gate', ?, NULL, ?, ?)`,
    [hostelId, DEVICE_SERIAL, now, now],
  );
  return inserted.insertId;
}

async function upsertPass(conn, dbName, hostelId, deviceId, tenantId, pin, access, now) {
  const holdReason = access === 'hold'
    ? 'Rent due is unpaid after the 3-day grace'
    : (access === 'removed' ? 'Resident is not active at this PG' : null);
  const [existing] = await conn.query(
    `SELECT id FROM \`${dbName}\`.gate_passes WHERE hostel_id = ? AND person_type = 'resident' AND person_id = ? LIMIT 1`,
    [hostelId, tenantId],
  );
  if (existing[0]) {
    await conn.query(
      `UPDATE \`${dbName}\`.gate_passes
       SET device_id = ?, pin = ?, access = ?, hold_reason = ?, sync_state = 'acked', updated_at = ?
       WHERE id = ?`,
      [deviceId, pin, access, holdReason, now, existing[0].id],
    );
    return;
  }
  await conn.query(
    `INSERT INTO \`${dbName}\`.gate_passes
      (hostel_id, device_id, person_type, person_id, pin, access, sync_state, hold_reason, created_at, updated_at)
     VALUES (?, ?, 'resident', ?, ?, ?, 'acked', ?, ?, ?)`,
    [hostelId, deviceId, tenantId, pin, access, holdReason, now, now],
  );
}

async function applySeed(conn, hostel) {
  const branch = hostel.database_name;
  const hostelId = hostel.id;
  const now = new Date();
  const keepRooms = new Set(ROOMS.map((room) => room.room_number));
  const qaPhones = new Set(TENANTS.map((row) => row.phone));

  await conn.query(
    `UPDATE hostels SET status = 'active', capacity = 26, total_floors = 3, updated_at = ? WHERE id = ?`,
    [now, hostelId],
  );
  await conn.query(
    `UPDATE \`${branch}\`.hostels SET status = 'active', capacity = 26, total_floors = 3, updated_at = ? WHERE id = ?`,
    [now, hostelId],
  );

  const [oldTenants] = await conn.query(
    `SELECT t.id, t.user_id, t.status, t.bed_id, u.phone
     FROM \`${branch}\`.tenants t
     LEFT JOIN users u ON u.id = t.user_id
     WHERE t.hostel_id = ? AND t.deleted_at IS NULL`,
    [hostelId],
  );
  for (const tenant of oldTenants) {
    if (qaPhones.has(String(tenant.phone || ''))) continue;
    if (tenant.bed_id) {
      await conn.query(`UPDATE \`${branch}\`.beds SET status = 'vacant', updated_at = ? WHERE id = ?`, [now, tenant.bed_id]);
    }
    await conn.query(
      `UPDATE \`${branch}\`.bed_assignments SET status = 'vacated', vacated_at = ?
       WHERE tenant_id = ? AND status = 'active'`,
      [now, tenant.id],
    );
    await conn.query(
      `UPDATE \`${branch}\`.tenants
       SET status = 'moved_out', room_id = NULL, bed_id = NULL, move_out_date = COALESCE(move_out_date, ?), updated_at = ?
       WHERE id = ?`,
      [TODAY, now, tenant.id],
    );
  }

  const roomIdByNumber = new Map();
  for (const room of ROOMS) {
    const [existing] = await conn.query(
      `SELECT id FROM \`${branch}\`.rooms WHERE hostel_id = ? AND room_number = ? LIMIT 1`,
      [hostelId, room.room_number],
    );
    const occupiedBeds = TENANTS.filter((tenant) => tenant.room === room.room_number && tenant.status === 'active').length;
    const reservedBeds = TENANTS.filter((tenant) => tenant.room === room.room_number && tenant.status === 'pending').length;
    const status = occupiedBeds || reservedBeds ? 'occupied' : 'vacant';
    if (existing[0]) {
      await conn.query(
        `UPDATE \`${branch}\`.rooms
         SET floor = ?, room_type = ?, sharing_type = ?, is_ac = ?, rent = ?, status = ?,
             is_active = 1, deleted_at = NULL, updated_at = ?
         WHERE id = ?`,
        [room.floor, room.room_type, room.sharing_type, room.is_ac, room.rent, status, now, existing[0].id],
      );
      roomIdByNumber.set(room.room_number, existing[0].id);
    } else {
      const [inserted] = await conn.query(
        `INSERT INTO \`${branch}\`.rooms
          (hostel_id, room_number, floor, room_type, sharing_type, is_ac, has_attached_bath, rent, status,
           cleaning_status, maintenance_status, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 'clean', 'none', 1, ?, ?)`,
        [hostelId, room.room_number, room.floor, room.room_type, room.sharing_type, room.is_ac, room.rent, status, now, now],
      );
      roomIdByNumber.set(room.room_number, inserted.insertId);
    }
  }

  const [allRooms] = await conn.query(
    `SELECT id, room_number FROM \`${branch}\`.rooms WHERE hostel_id = ? AND deleted_at IS NULL`,
    [hostelId],
  );
  for (const room of allRooms) {
    if (keepRooms.has(String(room.room_number))) continue;
    await conn.query(
      `UPDATE \`${branch}\`.beds SET deleted_at = ?, status = 'vacant', updated_at = ? WHERE room_id = ? AND deleted_at IS NULL`,
      [now, now, room.id],
    );
    await conn.query(
      `UPDATE \`${branch}\`.rooms SET deleted_at = ?, is_active = 0, status = 'vacant', updated_at = ? WHERE id = ?`,
      [now, now, room.id],
    );
  }

  const bedIdByKey = new Map();
  for (const room of ROOMS) {
    const roomId = roomIdByNumber.get(room.room_number);
    const [beds] = await conn.query(
      `SELECT id, bed_number FROM \`${branch}\`.beds WHERE room_id = ?`,
      [roomId],
    );
    for (const bed of beds) {
      if (!room.beds.includes(String(bed.bed_number))) {
        await conn.query(
          `UPDATE \`${branch}\`.beds SET deleted_at = ?, status = 'vacant', updated_at = ? WHERE id = ?`,
          [now, now, bed.id],
        );
      }
    }
    for (const letter of room.beds) {
      const occupant = TENANTS.find((tenant) => tenant.room === room.room_number && tenant.bed === letter);
      const status = occupant?.status === 'pending' ? 'reserved' : (occupant?.status === 'active' ? 'occupied' : 'vacant');
      const live = beds.find((bed) => String(bed.bed_number) === letter);
      if (live) {
        await conn.query(
          `UPDATE \`${branch}\`.beds SET status = ?, deleted_at = NULL, updated_at = ? WHERE id = ?`,
          [status, now, live.id],
        );
        bedIdByKey.set(`${room.room_number}|${letter}`, live.id);
      } else {
        const [inserted] = await conn.query(
          `INSERT INTO \`${branch}\`.beds (room_id, bed_number, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
          [roomId, letter, status, now, now],
        );
        bedIdByKey.set(`${room.room_number}|${letter}`, inserted.insertId);
      }
    }
  }

  const tenantIdByPhone = new Map();
  for (const tenant of TENANTS) {
    const roomId = tenant.room ? roomIdByNumber.get(tenant.room) : null;
    const bedId = tenant.room && tenant.bed ? bedIdByKey.get(`${tenant.room}|${tenant.bed}`) : null;
    const nextDue = tenant.status === 'pending'
      ? tenant.moveIn
      : (tenant.status === 'moved_out'
        ? null
        : (tenant.pay?.status === 'paid' ? dueDateFor('2027-01', tenant.dueDay) : dueDateFor(MONTH, tenant.dueDay)));
    const [userRows] = await conn.query(`SELECT id FROM users WHERE email = ? LIMIT 1`, [tenant.email]);
    let userId = userRows[0]?.id;
    if (!userId) {
      const hash = await bcrypt.hash(crypto.randomBytes(24).toString('base64url'), BCRYPT_ROUNDS);
      const [inserted] = await conn.query(
        `INSERT INTO users
          (email, password, role, first_name, last_name, phone, wa_opt_in, is_active, is_locked, email_verified, created_at, updated_at)
         VALUES (?, ?, 'tenant', 'QA Tenant', ?, ?, 0, 1, 0, 0, ?, ?)`,
        [tenant.email, hash, tenant.n, tenant.phone, now, now],
      );
      userId = inserted.insertId;
    } else {
      await conn.query(
        `UPDATE users SET phone = ?, first_name = 'QA Tenant', last_name = ?, role = 'tenant', is_active = 1, deleted_at = NULL, updated_at = ? WHERE id = ?`,
        [tenant.phone, tenant.n, now, userId],
      );
    }

    const [existingTenant] = await conn.query(
      `SELECT id FROM \`${branch}\`.tenants WHERE user_id = ? LIMIT 1`,
      [userId],
    );
    let tenantId = existingTenant[0]?.id;
    if (tenantId) {
      await conn.query(
        `UPDATE \`${branch}\`.tenants
         SET hostel_id = ?, room_id = ?, bed_id = ?, bio_id = ?, full_name = ?, gender = 'other',
             move_in_date = ?, move_out_date = ?, monthly_rent = ?, advance_amount = 3000, deposit_amount = 3000,
             rent_due_day = ?, next_rent_due_date = ?, status = ?, deleted_at = NULL, updated_at = ?
         WHERE id = ?`,
        [hostelId, roomId, bedId, tenant.bio_id, tenant.name, tenant.moveIn, tenant.moveOut || null, tenant.rent, tenant.dueDay, nextDue, tenant.status, now, tenantId],
      );
    } else {
      const [inserted] = await conn.query(
        `INSERT INTO \`${branch}\`.tenants
          (user_id, hostel_id, room_id, bed_id, bio_id, full_name, gender, move_in_date, move_out_date,
           monthly_rent, advance_amount, deposit_amount, rent_due_day, next_rent_due_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'other', ?, ?, ?, 3000, 3000, ?, ?, ?, ?, ?)`,
        [userId, hostelId, roomId, bedId, tenant.bio_id, tenant.name, tenant.moveIn, tenant.moveOut || null, tenant.rent, tenant.dueDay, nextDue, tenant.status, now, now],
      );
      tenantId = inserted.insertId;
    }
    tenantIdByPhone.set(tenant.phone, tenantId);

    await conn.query(
      `UPDATE \`${branch}\`.bed_assignments SET status = 'vacated', vacated_at = ?
       WHERE tenant_id = ? AND status = 'active'`,
      [now, tenantId],
    );
    if (bedId && (tenant.status === 'active' || tenant.status === 'pending')) {
      await conn.query(
        `INSERT INTO \`${branch}\`.bed_assignments
          (bed_id, tenant_id, assigned_at, status, notes, created_at)
         VALUES (?, ?, ?, 'active', ?, ?)`,
        [bedId, tenantId, now, QA_TAG, now],
      );
    }
  }

  const qaTenantIds = [...tenantIdByPhone.values()];
  if (qaTenantIds.length) {
    await conn.query(
      `DELETE l FROM \`${branch}\`.rent_payment_lines l
       JOIN \`${branch}\`.rent_payments p ON p.id = l.rent_payment_id
       WHERE p.tenant_id IN (${qaTenantIds.map(() => '?').join(',')})`,
      qaTenantIds,
    );
    await conn.query(
      `DELETE FROM \`${branch}\`.rent_payments WHERE tenant_id IN (${qaTenantIds.map(() => '?').join(',')})`,
      qaTenantIds,
    );
  }

  let seq = 1;
  for (const tenant of TENANTS) {
    const tenantId = tenantIdByPhone.get(tenant.phone);
    const roomId = tenant.room ? roomIdByNumber.get(tenant.room) : (tenant.lastRoom ? roomIdByNumber.get(tenant.lastRoom) : null);
    if (tenant.pay) {
      const month = tenant.pay.month || MONTH;
      const previous = Number(tenant.pay.previous || 0);
      const total = tenant.rent + previous;
      const due = dueDateFor(month, tenant.dueDay);
      const invoice = `LVQA-${month.replace('-', '')}-${String(seq).padStart(4, '0')}`;
      const receipt = tenant.pay.paid > 0 ? `LVRC-${month.replace('-', '')}-${String(seq).padStart(4, '0')}` : `LVRC-PEND-${String(seq).padStart(4, '0')}`;
      seq += 1;
      const notes = [QA_TAG, tenant.pay.notes, previous ? `previous_balance=${previous}` : null].filter(Boolean).join(' | ');
      const [payInsert] = await conn.query(
        `INSERT INTO \`${branch}\`.rent_payments
          (tenant_id, hostel_id, room_id, amount, total_amount, paid_amount, due_date, original_due_date,
           paid_date, payment_method, payment_reference, status, receipt_number, invoice_number, month_year,
           notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tenantId, hostelId, roomId, tenant.rent, total, tenant.pay.paid, due, due,
          tenant.pay.paidDate || null, tenant.pay.method, tenant.pay.ref || null, tenant.pay.status,
          receipt, invoice, month, notes, now, now,
        ],
      );
      if (tenant.pay.split) {
        await conn.query(
          `INSERT INTO \`${branch}\`.rent_payment_lines (rent_payment_id, category, label, amount, sort_order, created_at, updated_at)
           VALUES (?, 'rent', 'UPI portion', 4000, 0, ?, ?), (?, 'rent', 'Cash portion', 3500, 1, ?, ?)`,
          [payInsert.insertId, now, now, payInsert.insertId, now, now],
        );
      } else {
        await conn.query(
          `INSERT INTO \`${branch}\`.rent_payment_lines (rent_payment_id, category, label, amount, sort_order, created_at, updated_at)
           VALUES (?, 'rent', 'Room rent', ?, 0, ?, ?)`,
          [payInsert.insertId, tenant.rent, now, now],
        );
        if (previous) {
          await conn.query(
            `INSERT INTO \`${branch}\`.rent_payment_lines (rent_payment_id, category, label, amount, sort_order, created_at, updated_at)
             VALUES (?, 'other', 'Previous balance', ?, 1, ?, ?)`,
            [payInsert.insertId, previous, now, now],
          );
        }
      }
    }
    if (tenant.extra) {
      const invoice = `LVQA-${MONTH.replace('-', '')}-${String(seq).padStart(4, '0')}`;
      const receipt = `LVRC-${MONTH.replace('-', '')}-${String(seq).padStart(4, '0')}`;
      seq += 1;
      const [extraInsert] = await conn.query(
        `INSERT INTO \`${branch}\`.rent_payments
          (tenant_id, hostel_id, room_id, amount, total_amount, paid_amount, due_date, original_due_date,
           paid_date, payment_method, payment_reference, status, receipt_number, invoice_number, month_year,
           notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?)`,
        [
          tenantId, hostelId, roomId, tenant.extra.amount, tenant.extra.amount, tenant.extra.amount,
          tenant.extra.paidDate, tenant.extra.paidDate, tenant.extra.paidDate, tenant.extra.method,
          tenant.extra.ref, receipt, invoice, MONTH, `extra_charge | ${QA_TAG} | laundry`, now, now,
        ],
      );
      await conn.query(
        `INSERT INTO \`${branch}\`.rent_payment_lines (rent_payment_id, category, label, amount, sort_order, created_at, updated_at)
         VALUES (?, 'other', 'Extra charge', ?, 0, ?, ?)`,
        [extraInsert.insertId, tenant.extra.amount, now, now],
      );
    }
  }

  const masterDevice = await upsertDevice(conn, MASTER, hostelId, now);
  const branchDevice = await upsertDevice(conn, branch, hostelId, now);
  for (const tenant of TENANTS) {
    const tenantId = tenantIdByPhone.get(tenant.phone);
    const decision = expectedAccess(tenant);
    const pin = String(tenant.bio_id);
    await upsertPass(conn, MASTER, hostelId, masterDevice, tenantId, pin, decision.access, now);
    await upsertPass(conn, branch, hostelId, branchDevice, tenantId, pin, decision.access, now);
  }
}

async function verify(conn, hostel, skyBefore) {
  const branch = hostel.database_name;
  const hostelId = hostel.id;
  const [roomCount] = await conn.query(
    `SELECT COUNT(*) n FROM \`${branch}\`.rooms WHERE hostel_id = ? AND deleted_at IS NULL`,
    [hostelId],
  );
  const [bedStatus] = await conn.query(
    `SELECT b.status, COUNT(*) n FROM \`${branch}\`.beds b
     JOIN \`${branch}\`.rooms r ON r.id = b.room_id
     WHERE r.hostel_id = ? AND r.deleted_at IS NULL AND b.deleted_at IS NULL
     GROUP BY b.status`,
    [hostelId],
  );
  const [tenantStatus] = await conn.query(
    `SELECT status, COUNT(*) n FROM \`${branch}\`.tenants WHERE hostel_id = ? AND deleted_at IS NULL GROUP BY status`,
    [hostelId],
  );
  const [payStatus] = await conn.query(
    `SELECT status, payment_method, COUNT(*) n, SUM(paid_amount) paid
     FROM \`${branch}\`.rent_payments WHERE hostel_id = ? AND deleted_at IS NULL AND notes LIKE ?
     GROUP BY status, payment_method`,
    [hostelId, `%${QA_TAG}%`],
  );
  const [live] = await conn.query(
    `SELECT t.id, t.full_name, t.status, t.bio_id, t.monthly_rent, r.room_number, b.bed_number, u.phone,
            p.status AS pay_status, p.paid_amount, p.total_amount, p.due_date, p.payment_method, gp.access, gp.sync_state
     FROM \`${branch}\`.tenants t
     JOIN users u ON u.id = t.user_id
     LEFT JOIN \`${branch}\`.rooms r ON r.id = t.room_id
     LEFT JOIN \`${branch}\`.beds b ON b.id = t.bed_id
     LEFT JOIN \`${branch}\`.rent_payments p ON p.tenant_id = t.id AND p.month_year = '2026-12' AND (p.notes IS NULL OR p.notes NOT LIKE 'extra_charge%')
     LEFT JOIN gate_passes gp ON gp.hostel_id = t.hostel_id AND gp.person_type = 'resident' AND gp.person_id = t.id
     WHERE t.hostel_id = ? AND t.deleted_at IS NULL AND u.email LIKE 'qa.lakeview.%'
     ORDER BY t.bio_id`,
    [hostelId],
  );

  const mover = live.find((row) => row.full_name === 'QA Tenant 12');
  const vacant = await conn.query(
    `SELECT b.id, b.room_id, r.room_number, b.bed_number, b.status
     FROM \`${branch}\`.beds b JOIN \`${branch}\`.rooms r ON r.id = b.room_id
     WHERE r.hostel_id = ? AND r.room_number = '103' AND b.bed_number = 'A' AND b.deleted_at IS NULL`,
    [hostelId],
  );
  const dest = vacant[0][0];
  if (!mover || !dest) throw new Error('Move verification fixtures missing');
  const [origin] = await conn.query(
    `SELECT t.room_id, t.bed_id, r.room_number, b.bed_number
     FROM \`${branch}\`.tenants t
     JOIN \`${branch}\`.rooms r ON r.id = t.room_id
     JOIN \`${branch}\`.beds b ON b.id = t.bed_id
     WHERE t.id = ?`,
    [mover.id],
  );
  await conn.beginTransaction();
  try {
    await conn.query(`UPDATE \`${branch}\`.beds SET status = 'vacant', updated_at = NOW() WHERE id = ?`, [origin[0].bed_id]);
    await conn.query(`UPDATE \`${branch}\`.beds SET status = 'occupied', updated_at = NOW() WHERE id = ?`, [dest.id]);
    await conn.query(`UPDATE \`${branch}\`.tenants SET room_id = ?, bed_id = ?, updated_at = NOW() WHERE id = ?`, [dest.room_id, dest.id, mover.id]);
    await conn.query(
      `UPDATE \`${branch}\`.rooms SET status = 'vacant', updated_at = NOW() WHERE id = ?`,
      [origin[0].room_id],
    );
    await conn.query(
      `UPDATE \`${branch}\`.rooms SET status = 'occupied', updated_at = NOW() WHERE id = ?`,
      [dest.room_id],
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
  const [moved] = await conn.query(
    `SELECT t.full_name, r.room_number, b.bed_number, b.status AS bed_status,
            (SELECT status FROM \`${branch}\`.beds WHERE id = ?) AS old_bed_status
     FROM \`${branch}\`.tenants t
     JOIN \`${branch}\`.rooms r ON r.id = t.room_id
     JOIN \`${branch}\`.beds b ON b.id = t.bed_id
     WHERE t.id = ?`,
    [origin[0].bed_id, mover.id],
  );
  const displayAfterMove = displayTenantName(moved[0].full_name, moved[0].room_number);
  await conn.beginTransaction();
  try {
    await conn.query(`UPDATE \`${branch}\`.beds SET status = 'occupied', updated_at = NOW() WHERE id = ?`, [origin[0].bed_id]);
    await conn.query(`UPDATE \`${branch}\`.beds SET status = 'vacant', updated_at = NOW() WHERE id = ?`, [dest.id]);
    await conn.query(
      `UPDATE \`${branch}\`.tenants SET room_id = ?, bed_id = ?, updated_at = NOW() WHERE id = ?`,
      [origin[0].room_id, origin[0].bed_id, mover.id],
    );
    await conn.query(`UPDATE \`${branch}\`.rooms SET status = 'occupied', updated_at = NOW() WHERE id = ?`, [origin[0].room_id]);
    await conn.query(`UPDATE \`${branch}\`.rooms SET status = 'vacant', updated_at = NOW() WHERE id = ?`, [dest.room_id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
  const [restored] = await conn.query(
    `SELECT r.room_number, b.bed_number FROM \`${branch}\`.tenants t
     JOIN \`${branch}\`.rooms r ON r.id = t.room_id JOIN \`${branch}\`.beds b ON b.id = t.bed_id
     WHERE t.id = ?`,
    [mover.id],
  );

  const skyAfter = await skyinSnapshot(conn);
  const summary = live.map((row) => {
    const plan = TENANTS.find((tenant) => tenant.phone === row.phone);
    const expected = expectedAccess(plan);
    return {
      name: row.full_name,
      room: row.room_number || '',
      bed: row.bed_number || '',
      phone: row.phone,
      bio_id: row.bio_id,
      tenant_status: row.status,
      payment: row.pay_status || (row.status === 'pending' ? 'hold' : ''),
      due_date: row.due_date || '',
      expected_access: expected.label,
      gate_pass: row.access,
      display_name: displayTenantName(row.full_name, row.room_number),
    };
  });

  const mismatches = summary.filter((row) => {
    if (row.tenant_status === 'pending' || row.tenant_status === 'moved_out') return row.gate_pass !== 'removed';
    if (row.expected_access === 'Allowed') return row.gate_pass !== 'open';
    if (row.expected_access === 'Restricted') return row.gate_pass !== 'hold';
    return false;
  });

  return {
    hostel: { id: hostel.id, name: hostel.name, database_name: hostel.database_name },
    counts: {
      rooms: roomCount[0].n,
      beds: bedStatus.reduce((acc, row) => ({ ...acc, [row.status]: row.n }), {}),
      tenants: tenantStatus.reduce((acc, row) => ({ ...acc, [row.status]: row.n }), {}),
      payments: payStatus,
    },
    move: {
      tenant: mover.full_name,
      from: `${origin[0].room_number}-${origin[0].bed_number}`,
      to: '103-A',
      after: moved[0],
      display_name: displayAfterMove,
      restored: restored[0],
    },
    skyin_before: skyBefore,
    skyin_after: skyAfter,
    skyin_unchanged: JSON.stringify(skyBefore) === JSON.stringify(skyAfter),
    gate_mismatches: mismatches,
    tenants: summary,
  };
}

function printPlan(hostel, sky) {
  const beds = ROOMS.reduce((sum, room) => sum + room.beds.length, 0);
  console.log(JSON.stringify({
    mode: APPLY ? 'apply' : 'dry-run',
    today: TODAY,
    grace_days: GATE_GRACE_DAYS,
    target: { id: hostel.id, name: hostel.name, status: hostel.status, database_name: hostel.database_name },
    skyin_guard: sky,
    rooms: ROOMS.map((room) => `${room.room_number} f${room.floor} ${room.sharing_type}-share ${room.is_ac ? 'AC' : 'Non-AC'}`),
    bed_count: beds,
    tenants: TENANTS.map((tenant) => ({
      name: tenant.name,
      room: tenant.room,
      bed: tenant.bed,
      phone: tenant.phone,
      bio_id: tenant.bio_id,
      status: tenant.status,
      case: tenant.case,
      due: tenant.status === 'moved_out' ? tenant.pay?.month : dueDateFor(MONTH, tenant.dueDay),
      access: expectedAccess(tenant).label,
    })),
  }, null, 2));
}

async function main() {
  const conn = await connect();
  try {
    const hostel = await resolveTarget(conn);
    const skyBefore = await skyinSnapshot(conn);
    printPlan(hostel, skyBefore);
    if (VERIFY && !APPLY) {
      const report = await verify(conn, hostel, skyBefore);
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    if (!APPLY) {
      console.log('Dry run only. Re-run with --apply to write.');
      return;
    }
    const backupDir = path.join(__dirname, '..', 'backups', `lakeview-qa-pre-seed-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    await dumpBackup(conn, hostel.database_name, hostel.id, backupDir);
    console.log('backup', backupDir);
    await ensureExtraChargeSlot(conn, hostel.database_name);
    await conn.beginTransaction();
    try {
      await applySeed(conn, hostel);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    }
    const report = await verify(conn, hostel, skyBefore);
    const outDir = path.join(__dirname, '..', 'tmp', `lakeview-qa-seed-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'verify.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    console.log('report', outDir);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('SEED_FAILED', err.message);
  process.exit(1);
});
