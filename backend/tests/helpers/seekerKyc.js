/**
 * Completes BIC-040 seeker KYC for booking confirm / instant fulfill tests.
 */
const fs = require('fs');
const path = require('path');
const { request, app, auth } = require('./http');

const completeSeekerKyc = async (token, overrides = {}) => {
  const dir = path.join(__dirname, '..', '..', 'uploads', 'seeker-kyc');
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `test-face-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  fs.writeFileSync(tmp, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  try {
    return await request(app)
      .post('/api/seeker/kyc')
      .set(auth(token))
      .field('id_type', overrides.id_type || 'aadhar')
      .field('id_number', overrides.id_number || '234567890123')
      .field('emergency_contact_name', overrides.emergency_contact_name || 'Test Parent')
      .field('emergency_contact_phone', overrides.emergency_contact_phone || '9876543210')
      .field('emergency_contact_relation', overrides.emergency_contact_relation || 'Father')
      .attach('photo', tmp);
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
};

module.exports = { completeSeekerKyc };
