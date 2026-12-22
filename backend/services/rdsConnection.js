/**
 * Same AWS RDS database the app reads and writes.
 * This pool is the listing catalog. Desk writes go through models/index, also on RDS.
 */
const { Sequelize, DataTypes } = require('sequelize');
const logger = require('../config/logger');

let connection = null;
let failed = false;

const configured = () => Boolean(String(process.env.RDS_HOST || '').trim());

const sslOptions = () => {
  const flag = String(process.env.RDS_SSL || 'true').toLowerCase();
  if (flag === 'false' || flag === '0') return {};
  return { ssl: { rejectUnauthorized: false } };
};

const connectRds = async () => {
  if (!configured()) return null;
  if (connection) return connection;
  if (failed) return null;

  const host = String(process.env.RDS_HOST).trim();
  const database = String(process.env.RDS_NAME || '').trim();
  const username = String(process.env.RDS_USER || '').trim();
  if (!database || !username) {
    logger.warn('RDS_HOST is set but RDS_NAME or RDS_USER is empty. Live PGs stay off the local site.');
    failed = true;
    return null;
  }

  const sequelize = new Sequelize(database, username, process.env.RDS_PASSWORD || '', {
    host,
    port: Number(process.env.RDS_PORT || 3306),
    dialect: 'mysql',
    logging: false,
    dialectOptions: sslOptions(),
    pool: { max: 5, min: 0, acquire: 20000, idle: 10000 },
    define: { timestamps: true, underscored: true, paranoid: true },
  });

  try {
    await sequelize.authenticate();
  } catch (err) {
    failed = true;
    logger.warn(`AWS RDS is not reachable from this machine: ${err.message}`);
    return null;
  }

  const Hostel = require('../models/Hostel')(sequelize, DataTypes);
  const ListingProjection = require('../models/ListingProjection')(sequelize, DataTypes);
  const columnsOf = async (model) => {
    const remote = await sequelize.getQueryInterface().describeTable(model.getTableName()).catch(() => ({}));
    return Object.keys(model.rawAttributes).filter((name) => remote[model.rawAttributes[name].field || name]);
  };
  connection = {
    sequelize,
    Hostel,
    ListingProjection,
    hostelColumns: await columnsOf(Hostel),
    projectionColumns: await columnsOf(ListingProjection),
  };
  logger.info(`AWS RDS connected (read-only) at ${host}/${database}`);
  return connection;
};

module.exports = { configured, connectRds };
