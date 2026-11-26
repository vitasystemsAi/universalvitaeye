const MOBILE = /^[6-9]\d{9}$/;

const phoneError = (value, label = 'Phone') => {
  if (value == null || String(value).trim() === '') return null;
  return MOBILE.test(String(value).trim())
    ? null
    : `${label} must be 10 digits starting with 6, 7, 8 or 9`;
};

module.exports = { phoneError };
