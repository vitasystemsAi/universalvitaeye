/** BIC-062 — node jobs/preventivePlans.js */
require('dotenv').config();
(async () => {
  try {
    const { sequelize } = require('../models');
    await sequelize.authenticate();
    const { ensurePreventiveSchema } = require('../database/migrate-preventive');
    await ensurePreventiveSchema(sequelize, () => {});
    const out = await require('../services/preventivePlans').runDue();
    console.log(`preventive tickets created: ${out.created}`);
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
