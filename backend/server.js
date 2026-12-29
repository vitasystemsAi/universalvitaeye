require('dotenv').config();
const { assertProductionEnv } = require('./scripts/assertProductionEnv');
assertProductionEnv();
const app = require('./app');
const { sequelize } = require('./models');
const logger = require('./config/logger');
const config = require('./config');
const { runSchemaUpgrades } = require('./services/schemaUpgrades');
const { startRentCycleScheduler } = require('./services/rentCycle');
const { startListingAvailabilityScheduler } = require('./services/occupancyService');
const { startHoldExpiryScheduler } = require('./services/bookingHold');
const { startPlanLapseScheduler } = require('./services/ownerPlanBilling');
const { startRetentionScheduler } = require('./services/vitaEyePrivacy');
const { startGateScheduler } = require('./services/gateSync');
const fs = require('fs');
const path = require('path');

const uploadsDir = path.join(__dirname, 'uploads');
const logsDir = path.join(__dirname, 'logs');
[uploadsDir, logsDir].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const startServer = async () => {
  for (;;) {
    try {
      await sequelize.authenticate();
      break;
    } catch (error) {
      const code = error.original?.code || error.parent?.code;
      if (code !== 'ECONNREFUSED' && code !== 'ETIMEDOUT' && code !== 'PROTOCOL_CONNECTION_LOST') throw error;
      logger.error(`MySQL is not accepting connections (${code}). Retrying in 3 seconds.`);
      await sleep(3000);
    }
  }
  try {
      logger.info(process.env.RDS_HOST
        ? `Database connection established at ${process.env.RDS_HOST}`
        : 'Local database connection established');
    if (process.env.NODE_ENV !== 'test') {
      require('./services/rdsConnection').connectRds().catch((err) => {
        logger.warn(`AWS RDS connection skipped: ${err.message}`);
      });
    }

    if (config.nodeEnv === 'development') {
      await sequelize.sync({ alter: false });
      logger.info('Database synced');
    }

    await runSchemaUpgrades();

    const server = app.listen(config.port, () => {
      logger.info(`Vita Stay API server running on port ${config.port} [${config.nodeEnv}]`);
      if (config.nodeEnv !== 'test') {
        startRentCycleScheduler();
        startListingAvailabilityScheduler();
        startHoldExpiryScheduler();
        startPlanLapseScheduler();
        startRetentionScheduler();
        startGateScheduler();
        require('./services/autoVacateService').startAutoVacateSchedule();
        require('./services/preventivePlans').startPreventiveSchedule();
        require('./services/vitaEyeOutbox').startOutboxWorker();
      }
    });
    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        logger.error(`Port ${config.port} is already in use. Stop the other API, then run npm run dev again.`);
      } else {
        logger.error('Failed to listen:', err);
      }
      process.exit(1);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
