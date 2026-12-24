/**
 * One room number per hostel. Skips when the same number already exists twice,
 * so a dirty table does not stop the rest of the migration.
 */
require('dotenv').config();
const { sequelize } = require('../models');

const ensureRoomNumberUnique = async (db = sequelize, log = console.log) => {
  let cols;
  try {
    cols = await db.getQueryInterface().describeTable('rooms');
  } catch {
    return;
  }
  if (!cols.room_number || !cols.hostel_id) return;

  const [indexes] = await db.query('SHOW INDEX FROM `rooms`');
  const names = (indexes || []).map((row) => String(row.Key_name || row.key_name || ''));
  if (names.includes('uq_room_hostel_number')) return;

  const [dupes] = await db.query(
    'SELECT hostel_id, room_number, COUNT(*) AS n FROM rooms GROUP BY hostel_id, room_number HAVING n > 1 LIMIT 1'
  );
  if (dupes.length) {
    log('rooms has duplicate numbers; uq_room_hostel_number not added');
    return;
  }
  await db.query(
    'CREATE UNIQUE INDEX uq_room_hostel_number ON rooms (hostel_id, room_number)'
  );
  log('rooms.uq_room_hostel_number added');
};

module.exports = { ensureRoomNumberUnique };

if (require.main === module) {
  ensureRoomNumberUnique()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
