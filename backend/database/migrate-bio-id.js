/**
 * Adds bio_id to tenants (hostel-scoped unique) and backfills vitastay_skyin_001
 * preserving the 291 existing mapped face_ids from matched_faces.csv.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { sequelize } = require('../models');

const ensureBioIdOnDb = async (db = sequelize) => {
  const targetDb = typeof db === 'string' ? null : db;
  const prefix = typeof db === 'string' ? `${db}.` : '';
  const conn = targetDb || sequelize;
  const [cols] = await conn.query(`SHOW COLUMNS FROM ${prefix}tenants LIKE 'bio_id'`);
  if (!cols.length) {
    await conn.query(
      `ALTER TABLE ${prefix}tenants ADD COLUMN bio_id INT UNSIGNED NULL AFTER employee_id`
    );
    await conn.query(
      `ALTER TABLE ${prefix}tenants ADD UNIQUE KEY uq_tenants_hostel_bio_id (hostel_id, bio_id)`
    );
    console.log(`Added bio_id to ${prefix}tenants`);
  }
};

const backfillSkyin = async () => {
  const csvPath = 'C:/Users/user/.gemini/antigravity/brain/8071face-3b63-423b-8b1e-faa13e97f08e/matched_faces.csv';
  if (fs.existsSync(csvPath)) {
    const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/).slice(1);
    for (const line of lines) {
      const parts = line.split(',').map((s) => s.replace(/^"|"$/g, ''));
      const faceId = Number(parts[0]);
      const tenantId = Number(parts[2]);
      if (!Number.isInteger(faceId) || !Number.isInteger(tenantId)) continue;
      await sequelize.query(
        `UPDATE vitastay_skyin_001.tenants SET bio_id = ? WHERE id = ? AND bio_id IS NULL`,
        { replacements: [faceId, tenantId] }
      );
    }
  }

  const [[maxRow]] = await sequelize.query(
    `SELECT COALESCE(MAX(bio_id), 0) AS max_bio FROM vitastay_skyin_001.tenants`
  );
  let nextBio = Number(maxRow.max_bio) + 1;

  const [missing] = await sequelize.query(
    `SELECT id FROM vitastay_skyin_001.tenants WHERE bio_id IS NULL AND status != 'moved_out' ORDER BY id ASC`
  );
  for (const row of missing) {
    await sequelize.query(
      `UPDATE vitastay_skyin_001.tenants SET bio_id = ? WHERE id = ?`,
      { replacements: [nextBio, row.id] }
    );
    nextBio += 1;
  }

  // Sync gate_passes.pin = bio_id without transient uq_gate_pass_pin collisions.
  await sequelize.query(
    `UPDATE vitastay_skyin_001.gate_passes SET pin = CONCAT('tmp_', id) WHERE person_type = 'resident'`
  );
  await sequelize.query(
    `UPDATE vitastay_skyin_001.gate_passes gp
     JOIN vitastay_skyin_001.tenants t ON t.id = gp.person_id
     SET gp.pin = CAST(t.bio_id AS CHAR)
     WHERE gp.person_type = 'resident' AND t.bio_id IS NOT NULL`
  );

  const [[stats]] = await sequelize.query(
    `SELECT COUNT(*) AS total, COUNT(bio_id) AS with_bio FROM vitastay_skyin_001.tenants WHERE status != 'moved_out'`
  );
  console.log('vitastay_skyin_001 backfill:', stats);
};

if (require.main === module) {
  (async () => {
    await sequelize.authenticate();
    await ensureBioIdOnDb(null);
    await ensureBioIdOnDb('vitastay_skyin_001');
    await backfillSkyin();
    process.exit(0);
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { ensureBioIdOnDb };
