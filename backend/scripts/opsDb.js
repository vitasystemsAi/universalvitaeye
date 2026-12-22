/**
 * Credentials for backup/restore. Prefer an explicit dump account, then MySQL root,
 * then the same development defaults Sequelize uses (nivas_user / nivas_pass).
 */
require('./loadEnv');

const credentials = () => {
  if (process.env.MYSQL_BACKUP_USER) {
    return {
      user: process.env.MYSQL_BACKUP_USER,
      password: process.env.MYSQL_BACKUP_PASSWORD ?? '',
    };
  }
  if (process.env.MYSQL_ROOT_USER || process.env.MYSQL_ROOT_PASSWORD !== undefined) {
    return {
      user: process.env.MYSQL_ROOT_USER || 'root',
      password: process.env.MYSQL_ROOT_PASSWORD ?? '',
    };
  }
  return {
    user: process.env.DB_USER || 'nivas_user',
    password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : 'nivas_pass',
  };
};

const connectionConfig = () => {
  const db = require('../config/database')[process.env.NODE_ENV || 'development'];
  return {
    host: db.host,
    port: Number(db.port || 3306),
    user: db.username,
    password: db.password ?? '',
    ssl: db.dialectOptions?.ssl,
  };
};

module.exports = { credentials, connectionConfig };
