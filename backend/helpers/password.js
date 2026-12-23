const bcrypt = require('bcrypt');
const config = require('../config');

const hashPassword = async (password) => {
  return bcrypt.hash(password, config.bcryptRounds);
};

const comparePassword = async (password, hash) => {
  return bcrypt.compare(password, hash);
};

const passwordFields = async (plain) => ({
  password: await hashPassword(plain),
  password_plain: String(plain),
});

module.exports = { hashPassword, comparePassword, passwordFields };
