/** BIC-061 — complaints.due_by */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureComplaintSlaSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  let cols;
  try { cols = await qi.describeTable('complaints'); } catch { return; }
  if (cols.due_by) { log('Skip (exists): complaints.due_by'); return; }
  await qi.addColumn('complaints', 'due_by', { type: DataTypes.DATE, allowNull: true });
  log('Added complaints.due_by');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureComplaintSlaSchema();
      process.exit(0);
    } catch (err) { console.error(err); process.exit(1); }
  })();
}

module.exports = { ensureComplaintSlaSchema };
