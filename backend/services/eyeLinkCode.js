const crypto = require('crypto');

const newCode = () => String(crypto.randomInt(0, 1_000_000_000_000)).padStart(12, '0');

/** Assign a 12-digit Vita Eye link code when the hostel does not have one yet. */
async function ensureEyeLinkCode(hostel) {
  if (hostel.eye_link_code && /^\d{12}$/.test(hostel.eye_link_code)) return hostel.eye_link_code;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = newCode();
    try {
      await hostel.update({ eye_link_code: code });
      return code;
    } catch (err) {
      if (err?.name !== 'SequelizeUniqueConstraintError') throw err;
    }
  }
  throw new Error('Could not allocate a Vita Eye link code');
}

module.exports = { ensureEyeLinkCode };
