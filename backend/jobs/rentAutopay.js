/**
 * BIC-050 — pre-notify then debit active rent mandates.
 * Run: node jobs/rentAutopay.js
 */
require('dotenv').config();
const logger = require('../config/logger');

(async () => {
  try {
    const { sequelize } = require('../models');
    await sequelize.authenticate();
    const { ensureRentAutopaySchema } = require('../database/migrate-rent-autopay');
    await ensureRentAutopaySchema(sequelize, () => {});
    const rentAutopay = require('../services/rentAutopay');
    const notified = await rentAutopay.notifyUpcomingDebits();
    const processed = await rentAutopay.processDueDebits();
    logger.info(`rentAutopay: notified=${notified.notified} success=${processed.success} failed=${processed.failed}`);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
