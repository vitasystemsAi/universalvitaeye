/**
 * Match Sky In tenants to reader pins in Desktop/Skyin_Face_Data/user.dat
 * using skyin_face_matched_backup.csv (phone + name), write bio_id,
 * then assign the next reader ids (after the highest pin) to staying
 * tenants who are not on the reader, oldest joining date first.
 *
 * Dry run unless --apply is passed.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { sequelize } = require('../models');

const USER_DAT = 'C:/Users/user/Desktop/Skyin_Face_Data/user.dat';
const CSV = path.join(__dirname, '..', '..', 'skyin_face_matched_backup.csv');
const APPLY = process.argv.includes('--apply');

const normPhone = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const readerUsers = () => {
  const buf = fs.readFileSync(USER_DAT);
  const size = 72;
  const users = [];
  for (let i = 0; i < buf.length / size; i += 1) {
    const rec = buf.subarray(i * size, (i + 1) * size);
    const name = rec.subarray(11, 35).toString('latin1').replace(/\0+$/, '').trim();
    const pin = rec.subarray(48, 72).toString('latin1').replace(/\0+$/, '').trim();
    if (/^\d+$/.test(pin)) users.push({ name, pin: Number(pin) });
  }
  return users;
};

const csvRows = () => {
  const lines = fs.readFileSync(CSV, 'utf8').trim().split(/\r?\n/).slice(1);
  return lines.filter(Boolean).map((line) => {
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

(async () => {
  const users = readerUsers();
  const pins = new Set(users.map((u) => u.pin));
  const sequential = users.map((u) => u.pin).filter((pin) => pin > 0 && pin < 5000);
  const maxPin = Math.max(...sequential);
  const faces = csvRows().filter((row) => pins.has(row.face));

  await sequelize.authenticate();
  const [hostels] = await sequelize.query(
    "SELECT id, name, database_name FROM hostels WHERE name LIKE '%Sky%' OR database_name LIKE '%skyin%'",
  );
  if (!hostels.length) throw new Error('Sky In hostel not found');
  const hostel = hostels[0];
  const db = hostel.database_name && /^[A-Za-z0-9_]+$/.test(hostel.database_name)
    ? hostel.database_name
    : null;
  const tenantTable = db ? `\`${db}\`.tenants` : 'tenants';
  const userJoin = db ? 'users' : 'users';

  const [tenants] = await sequelize.query(
    `SELECT t.id, t.full_name, t.status, t.move_in_date, t.bio_id, t.room_id, u.phone
     FROM ${tenantTable} t
     LEFT JOIN ${userJoin} u ON u.id = t.user_id
     WHERE t.deleted_at IS NULL ${db ? '' : 'AND t.hostel_id = :hid'}
     ORDER BY t.move_in_date ASC, t.id ASC`,
    { replacements: { hid: hostel.id } },
  );

  const byPhone = new Map();
  tenants.forEach((t) => {
    const p = normPhone(t.phone);
    if (p && p !== '0000000000') {
      if (!byPhone.has(p)) byPhone.set(p, []);
      byPhone.get(p).push(t);
    }
  });

  const usedTenant = new Set();
  const usedPin = new Set();
  const matches = [];
  const unmatchedFaces = [];

  for (const face of faces) {
    const candidates = (byPhone.get(face.phone) || []).filter((t) => !usedTenant.has(t.id));
    let hit = candidates.find((t) => t.status === 'active') || candidates[0];
    if (!hit && face.decName) {
      const want = normName(face.decName);
      hit = tenants.find((t) => !usedTenant.has(t.id) && normName(t.full_name).includes(want.slice(0, 6)) && want.slice(0, 4).length >= 4);
    }
    if (!hit) {
      unmatchedFaces.push(face);
      continue;
    }
    usedTenant.add(hit.id);
    usedPin.add(face.face);
    matches.push({ tenantId: hit.id, name: hit.full_name, pin: face.face, prev: hit.bio_id });
  }

  const takenByOther = new Set(
    tenants.filter((t) => t.bio_id != null && !usedTenant.has(t.id)).map((t) => Number(t.bio_id)),
  );
  const missing = tenants
    .filter((t) => t.status === 'active' && !usedTenant.has(t.id))
    .sort((a, b) => String(a.move_in_date || '9999').localeCompare(String(b.move_in_date || '9999')) || a.id - b.id);

  let next = maxPin + 1;
  const assigned = [];
  for (const t of missing) {
    while (
      pins.has(next)
      || usedPin.has(next)
      || (takenByOther.has(next) && Number(t.bio_id) !== next)
    ) next += 1;
    assigned.push({ tenantId: t.id, name: t.full_name, pin: next, joined: t.move_in_date, prev: t.bio_id });
    usedPin.add(next);
    next += 1;
  }

  console.log(JSON.stringify({
    hostel: hostel.name,
    table: tenantTable,
    apply: APPLY,
    readerUsers: users.length,
    maxReaderPin: maxPin,
    csvFacesOnReader: faces.length,
    matchedToTenants: matches.length,
    facesWithNoTenant: unmatchedFaces.length,
    activeTenantsGivenNextIds: assigned.length,
    firstNewId: assigned[0]?.pin || null,
    lastNewId: assigned[assigned.length - 1]?.pin || null,
  }, null, 2));
  console.log('unmatched faces sample', unmatchedFaces.slice(0, 15).map((f) => `${f.face} ${f.name} ${f.phone}`).join(' | '));

  if (!APPLY) {
    console.log('Dry run. Re-run with --apply to write bio_id.');
    console.log('next ids sample', assigned.slice(0, 5).map((r) => `${r.pin} ${r.name} ${r.joined}`).join(' | '));
    process.exit(0);
  }

  const updates = [...matches, ...assigned];
  for (const row of matches) {
    await sequelize.query(
      `UPDATE ${tenantTable} SET bio_id = NULL, updated_at = NOW()
       WHERE bio_id = :pin AND id <> :id ${db ? '' : 'AND hostel_id = :hid'}`,
      { replacements: { pin: row.pin, id: row.tenantId, hid: hostel.id } },
    );
  }
  for (const row of updates) {
    await sequelize.query(
      `UPDATE ${tenantTable} SET bio_id = :pin, updated_at = NOW() WHERE id = :id`,
      { replacements: { pin: row.pin, id: row.tenantId } },
    );
  }
  const passTable = db ? `\`${db}\`.gate_passes` : 'gate_passes';
  let passes = 0;
  for (const row of matches) {
    const [result] = await sequelize.query(
      `UPDATE ${passTable} SET pin = :pin, access = 'open', updated_at = NOW()
       WHERE person_type = 'resident' AND person_id = :id`,
      { replacements: { pin: String(row.pin), id: row.tenantId } },
    );
    passes += result?.affectedRows || result?.changedRows || 0;
  }
  console.log('Updated', updates.length, 'bio_id values; gate passes touched', passes);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
