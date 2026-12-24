/**
 * Bulk-enrols matched skyin_face_data/biophoto/face/*.jpg into vitastay_skyin_001.face_enrollments.
 * Matches face_id -> pgms_backup_user15_2026-11-05_073107.json -> vitastay_skyin_001.tenants by phone.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { sequelize } = require('../models');
const { embedStill, stillJpeg } = require('../services/faceEmbed');
const { encryptEmbedding } = require('../services/faceCrypto');

const HOSTEL_ID = 16;
const DB = 'vitastay_skyin_001';
const FACE_DIR = path.join(__dirname, '..', '..', 'skyin_face_data', 'biophoto', 'face');
const BACKUP_PATH = path.join(__dirname, '..', '..', 'pgms_backup_user15_2026-11-05_073107.json');
const STILL_ROOT = path.join(__dirname, '..', 'uploads', 'vita-eye', String(HOSTEL_ID));

const normPhone = (p) => String(p || '').replace(/\D/g, '').slice(-10);

(async () => {
  await sequelize.authenticate();
  fs.mkdirSync(STILL_ROOT, { recursive: true });

  const [rdsTenants] = await sequelize.query(
    `SELECT t.id AS rds_tenant_id, t.status, u.phone
     FROM ${DB}.tenants t
     LEFT JOIN users u ON u.id = t.user_id`
  );

  const rdsByPhone = new Map();
  for (const r of rdsTenants) {
    const p = normPhone(r.phone);
    if (p) rdsByPhone.set(p, r);
  }

  const backup = JSON.parse(fs.readFileSync(BACKUP_PATH, 'utf8'));
  const jsonById = new Map();
  for (const jt of backup.tables.tenants.data || []) {
    jsonById.set(Number(jt.tenant_id), jt);
  }

  const faceFiles = fs.readdirSync(FACE_DIR)
    .filter((f) => f.toLowerCase().endsWith('.jpg'))
    .sort((a, b) => Number(path.basename(a, '.jpg')) - Number(path.basename(b, '.jpg')));

  let enrolled = 0;
  let skipped = 0;
  const failed = [];

  for (const file of faceFiles) {
    const faceId = Number(path.basename(file, '.jpg'));
    const jt = jsonById.get(faceId);
    const rds = jt ? rdsByPhone.get(normPhone(jt.mobile)) : null;
    if (!rds) {
      skipped += 1;
      continue;
    }

    try {
      const raw = fs.readFileSync(path.join(FACE_DIR, file));
      const vector = await embedStill(raw);
      const cipher = encryptEmbedding(vector);
      const jpeg = await stillJpeg(raw);

      await sequelize.query(
        `INSERT INTO ${DB}.face_enrollments
           (hostel_id, person_type, person_id, embedding_cipher, consent_at, still_path, created_at, updated_at)
         VALUES
           (?, 'resident', ?, ?, NOW(), NULL, NOW(), NOW())
         ON DUPLICATE KEY UPDATE
           embedding_cipher = VALUES(embedding_cipher),
           consent_at = VALUES(consent_at),
           updated_at = NOW()`,
        { replacements: [HOSTEL_ID, rds.rds_tenant_id, cipher] }
      );

      const [[row]] = await sequelize.query(
        `SELECT id FROM ${DB}.face_enrollments
         WHERE hostel_id = ? AND person_type = 'resident' AND person_id = ?`,
        { replacements: [HOSTEL_ID, rds.rds_tenant_id] }
      );

      const stillPublic = `/uploads/vita-eye/${HOSTEL_ID}/${row.id}.jpg`;
      fs.writeFileSync(path.join(STILL_ROOT, `${row.id}.jpg`), jpeg);
      await sequelize.query(
        `UPDATE ${DB}.face_enrollments SET still_path = ? WHERE id = ?`,
        { replacements: [stillPublic, row.id] }
      );

      enrolled += 1;
    } catch (err) {
      failed.push({ faceId, file, rdsTenantId: rds.rds_tenant_id, error: err.message });
    }
  }

  console.log({ totalFiles: faceFiles.length, enrolled, skipped, failedCount: failed.length, failed: failed.slice(0, 10) });
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
