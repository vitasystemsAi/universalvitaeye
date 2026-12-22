/**
 * BIC-047 — women-safety claims (owner-declared) + SA QA status. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureSafetyClaimsSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();

  let cols;
  try {
    cols = await qi.describeTable('hostels');
  } catch {
    log('hostels missing — skip safety claims');
    return;
  }

  const addHostel = async (name, def) => {
    if (cols[name]) {
      log(`Skip (exists): hostels.${name}`);
      return;
    }
    await qi.addColumn('hostels', name, def);
    cols[name] = true;
    log(`Added hostels.${name}`);
  };

  await addHostel('claim_female_warden', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await addHostel('claim_biometric_entry', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await addHostel('claim_ladies_floors', {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await addHostel('safety_claims_status', {
    type: DataTypes.ENUM('none', 'pending', 'verified', 'rejected'),
    allowNull: false,
    defaultValue: 'none',
  });
  await addHostel('safety_claims_reject_reason', {
    type: DataTypes.STRING(500),
    allowNull: true,
  });
  await addHostel('safety_claims_reviewed_at', { type: DataTypes.DATE, allowNull: true });
  await addHostel('safety_claims_reviewed_by', {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
  });

  let proj;
  try {
    proj = await qi.describeTable('listing_projections');
  } catch {
    log('listing_projections missing — skip safety filter columns');
    return;
  }

  const addProj = async (name, ddl) => {
    if (proj[name]) {
      log(`Skip (exists): listing_projections.${name}`);
      return;
    }
    await db.query(`ALTER TABLE listing_projections ADD COLUMN ${name} ${ddl}`);
    proj[name] = true;
    log(`Added listing_projections.${name}`);
  };

  await addProj('safety_verified', 'TINYINT(1) NOT NULL DEFAULT 0');
  await addProj('female_warden', 'TINYINT(1) NOT NULL DEFAULT 0');
  await addProj('biometric_entry', 'TINYINT(1) NOT NULL DEFAULT 0');
  await addProj('ladies_floors', 'TINYINT(1) NOT NULL DEFAULT 0');
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureSafetyClaimsSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureSafetyClaimsSchema };
