/**
 * Per-hostel Vita Eye before gate access. Additive. Never sequelize.sync({ force: true }).
 */
const ensureGateVitaEyeSchema = async (db, log = console.log) => {
  const qi = db.getQueryInterface ? db.getQueryInterface() : null;
  const query = (sql) => db.query(sql);

  const addColumn = async (table, column, sql) => {
    const [cols] = await query(`SHOW COLUMNS FROM ${table} LIKE '${column}'`);
    if (!cols.length) await query(sql);
  };

  try {
    await addColumn(
      'hostels',
      'require_vita_eye_before_gate',
      'ALTER TABLE hostels ADD COLUMN require_vita_eye_before_gate TINYINT(1) NOT NULL DEFAULT 0',
    );
  } catch (err) {
    log(`hostels.require_vita_eye_before_gate skipped: ${err.message}`);
  }

  try {
    await addColumn(
      'face_enrollments',
      'vita_eye_face_count',
      'ALTER TABLE face_enrollments ADD COLUMN vita_eye_face_count INT UNSIGNED NULL',
    );
    await addColumn(
      'face_enrollments',
      'vita_eye_enrolled_at',
      'ALTER TABLE face_enrollments ADD COLUMN vita_eye_enrolled_at DATETIME NULL',
    );
  } catch (err) {
    log(`face_enrollments Vita Eye count skipped: ${err.message}`);
  }

  try {
    await addColumn(
      'gate_passes',
      'hold_flags',
      'ALTER TABLE gate_passes ADD COLUMN hold_flags JSON NULL',
    );
    await addColumn(
      'gate_passes',
      'vita_eye_override',
      'ALTER TABLE gate_passes ADD COLUMN vita_eye_override TINYINT(1) NOT NULL DEFAULT 0',
    );
  } catch (err) {
    log(`gate_passes Vita Eye hold columns skipped: ${err.message}`);
  }

  if (qi) {
    // Keep Sequelize models aligned after raw ALTER.
  }
  log('gate Vita Eye rule columns ready');
};

module.exports = { ensureGateVitaEyeSchema };
