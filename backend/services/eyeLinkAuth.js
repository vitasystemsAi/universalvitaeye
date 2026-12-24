const crypto = require('crypto');

const digest = (value) => crypto.createHash('sha256').update(String(value || ''), 'utf8').digest();

const safeEqual = (left, right) => {
  const a = digest(left);
  const b = digest(right);
  return crypto.timingSafeEqual(a, b);
};

const configuredSecrets = () => [process.env.VITA_LINK_SECRET, process.env.VITA_LINK_SECRET_PREVIOUS]
  .map((value) => String(value || '').trim())
  .filter(Boolean);

const linkConfigured = () => configuredSecrets().length > 0;

const keyMatches = (got) => {
  const secrets = configuredSecrets();
  if (!secrets.length) return false;
  const incoming = String(got || '');
  let matched = false;
  secrets.forEach((secret) => {
    if (safeEqual(incoming, secret)) matched = true;
  });
  return matched;
};

module.exports = { safeEqual, configuredSecrets, linkConfigured, keyMatches };
