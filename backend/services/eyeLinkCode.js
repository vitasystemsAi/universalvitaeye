const crypto = require('crypto');

const newCode = () => String(crypto.randomInt(0, 1_000_000_000_000)).padStart(12, '0');

const allocateCode = async (hostel, { replace = false } = {}) => {
  const previous = hostel.eye_link_code && /^\d{12}$/.test(hostel.eye_link_code)
    ? hostel.eye_link_code
    : null;
  if (!replace && previous) return previous;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = newCode();
    if (code === previous) continue;
    try {
      await hostel.update({ eye_link_code: code });
      return code;
    } catch (err) {
      if (err?.name !== 'SequelizeUniqueConstraintError') throw err;
    }
  }
  throw new Error('Could not allocate a Vita Eye link code');
};

/** Assign a 12-digit Vita Eye link code when the hostel does not have one yet. */
async function ensureEyeLinkCode(hostel) {
  return allocateCode(hostel, { replace: false });
}

/** Issue a code when a hostel is Gold and still has none. */
async function ensureEyeLinkCodeForGold(hostel) {
  if (String(hostel?.plan || '').toLowerCase() !== 'gold') return hostel?.eye_link_code || null;
  return ensureEyeLinkCode(hostel);
}

/** Replace a leaked code. The previous code stops matching immediately. */
async function regenerateEyeLinkCode(hostel) {
  const previous = hostel.eye_link_code || null;
  const code = await allocateCode(hostel, { replace: true });
  return { previous, code };
}

module.exports = {
  ensureEyeLinkCode,
  ensureEyeLinkCodeForGold,
  regenerateEyeLinkCode,
};
