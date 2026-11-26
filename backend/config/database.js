require('dotenv').config();

const define = {
  timestamps: true,
  underscored: true,
  paranoid: true,
};

const local = (database) => ({
  username: process.env.DB_USER || 'nivas_user',
  password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : 'nivas_pass',
  database,
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  dialect: 'mysql',
  logging: false,
  define,
});

/** Live app data. Tests keep the local DB_* database and never use this. */
const rdsHost = String(process.env.RDS_HOST || '').trim();
const rds = rdsHost ? {
  username: process.env.RDS_USER,
  password: process.env.RDS_PASSWORD || '',
  database: process.env.RDS_NAME || 'nivas_hostel',
  host: rdsHost,
  port: process.env.RDS_PORT || 3306,
  dialect: 'mysql',
  logging: false,
  dialectOptions: { ssl: { rejectUnauthorized: false } },
  define,
} : null;

module.exports = {
  development: rds ? {
    ...rds,
    pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
  } : {
    ...local(process.env.DB_NAME || 'nivas_hostel'),
    pool: { max: 10, min: 0, acquire: 30000, idle: 10000 },
  },
  test: local(process.env.DB_NAME_TEST || 'nivas_hostel_test'),
  production: rds ? {
    ...rds,
    pool: { max: 20, min: 0, acquire: 30000, idle: 10000 },
  } : {
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    dialect: 'mysql',
    logging: false,
    pool: { max: 20, min: 5, acquire: 30000, idle: 10000 },
    define,
  },
};
