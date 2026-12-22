/**
 * AES-256-GCM for seeker ID numbers. Never log plaintext. Never put on listings.
 */
const crypto = require('crypto');
const config = require('../config');

const keyBytes = () => {
  const raw = String(process.env.SEEKER_KYC_KEY || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  return crypto.createHash('sha256').update(`${config.jwt.secret}:seeker-kyc-v1`).digest();
};

const encryptText = (plain) => {
  const text = String(plain || '').trim();
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes(), iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
};

const decryptText = (ciphertext) => {
  if (!ciphertext) return null;
  try {
    const buf = Buffer.from(String(ciphertext), 'base64');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
};

const maskId = (value) => {
  const s = String(value || '').replace(/\s+/g, '');
  if (s.length < 4) return '****';
  return `${'*'.repeat(Math.max(0, s.length - 4))}${s.slice(-4)}`;
};

module.exports = { encryptText, decryptText, maskId };
