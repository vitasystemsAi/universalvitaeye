/**
 * BIC-041 — encrypt tenant KYC files and ID numbers at rest.
 * Files on disk are AES-256-GCM blobs (.enc). Plain ID columns are migrated to cipher.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { encryptText, decryptText, maskId } = require('./seekerKycCrypto');

const keyBytes = () => {
  const raw = String(process.env.TENANT_KYC_KEY || process.env.SEEKER_KYC_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  return crypto.createHash('sha256').update(`${config.jwt.secret}:tenant-kyc-files-v1`).digest();
};

const MAGIC = Buffer.from('VS1'); // 3-byte header

const encryptBuffer = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes(), iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, enc]);
};

const decryptBuffer = (blob) => {
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  if (buf.length < 3 + 12 + 16) throw new Error('Corrupt KYC file');
  if (!buf.subarray(0, 3).equals(MAGIC)) {
    // legacy plaintext file
    return buf;
  }
  const iv = buf.subarray(3, 15);
  const tag = buf.subarray(15, 31);
  const enc = buf.subarray(31);
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
};

const isEncryptedBlob = (buf) => Buffer.isBuffer(buf) && buf.length >= 3 && buf.subarray(0, 3).equals(MAGIC);

const absoluteFromPublic = (publicPath) => {
  const rel = String(publicPath || '').replace(/^\//, '');
  return path.join(__dirname, '..', rel);
};

const encryptFileInPlace = (publicPath) => {
  const abs = absoluteFromPublic(publicPath);
  if (!fs.existsSync(abs)) return publicPath;
  const raw = fs.readFileSync(abs);
  if (isEncryptedBlob(raw)) return publicPath;
  const encPath = abs.endsWith('.enc') ? abs : `${abs}.enc`;
  fs.writeFileSync(encPath, encryptBuffer(raw));
  if (encPath !== abs) {
    try { fs.unlinkSync(abs); } catch { /* keep if locked */ }
  }
  const publicEnc = publicPath.endsWith('.enc') ? publicPath : `${publicPath}.enc`;
  return publicEnc;
};

const readDecrypted = (publicPath) => {
  const abs = absoluteFromPublic(publicPath);
  if (!fs.existsSync(abs)) {
    const alt = abs.endsWith('.enc') ? abs.slice(0, -4) : `${abs}.enc`;
    if (fs.existsSync(alt)) return decryptBuffer(fs.readFileSync(alt));
    throw Object.assign(new Error('KYC file missing'), { statusCode: 404 });
  }
  return decryptBuffer(fs.readFileSync(abs));
};

const encryptIdNumber = (plain) => encryptText(plain);
const decryptIdNumber = (cipher) => decryptText(cipher);

const serializeDocument = (doc, { signUrl } = {}) => {
  const json = typeof doc.toJSON === 'function' ? doc.toJSON() : doc;
  const plain = json.id_number_cipher ? decryptIdNumber(json.id_number_cipher) : json.id_number;
  const masked = plain ? maskId(plain) : (json.id_number_cipher ? '****' : null);
  const filePath = json.file_path;
  const backPath = json.back_file_path;
  const sign = typeof signUrl === 'function' ? signUrl : ((p) => p);
  return {
    id: json.id,
    tenant_id: json.tenant_id,
    document_type: json.document_type,
    title: String(json.title || '').replace(/\s-\s[\w\d-]{4,}$/i, ' - ****'),
    id_number: masked,
    id_mask: masked,
    file_path: filePath ? sign(filePath) : null,
    back_file_path: backPath ? sign(backPath) : null,
    expiry_date: json.expiry_date || null,
    expired: json.expiry_date ? String(json.expiry_date) < new Date().toISOString().slice(0, 10) : false,
    expires_soon: json.expiry_date
      ? String(json.expiry_date) <= new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
        && String(json.expiry_date) >= new Date().toISOString().slice(0, 10)
      : false,
    file_size: json.file_size,
    mime_type: json.mime_type,
    uploaded_by: json.uploaded_by,
    created_at: json.created_at || json.createdAt || null,
    encrypted: Boolean(json.is_encrypted) || String(filePath || '').endsWith('.enc'),
  };
};

module.exports = {
  encryptBuffer,
  decryptBuffer,
  encryptFileInPlace,
  readDecrypted,
  encryptIdNumber,
  decryptIdNumber,
  serializeDocument,
  maskId,
  isEncryptedBlob,
  absoluteFromPublic,
};
