/**
 * BIC-041 — tenant_documents id_number_cipher + is_encrypted. Additive.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { DataTypes } = require('sequelize');

const ensureTenantKycEncryptSchema = async (db = sequelize, log = console.log) => {
  const qi = db.getQueryInterface();
  let cols;
  try {
    cols = await qi.describeTable('tenant_documents');
  } catch {
    log('tenant_documents missing — skip KYC encrypt columns');
    return;
  }

  if (!cols.id_number_cipher) {
    await qi.addColumn('tenant_documents', 'id_number_cipher', {
      type: DataTypes.TEXT,
      allowNull: true,
    });
    log('Added tenant_documents.id_number_cipher');
  } else {
    log('Skip (exists): tenant_documents.id_number_cipher');
  }

  if (!cols.is_encrypted) {
    await qi.addColumn('tenant_documents', 'is_encrypted', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
    log('Added tenant_documents.is_encrypted');
  } else {
    log('Skip (exists): tenant_documents.is_encrypted');
  }
};

if (require.main === module) {
  (async () => {
    try {
      await sequelize.authenticate();
      await ensureTenantKycEncryptSchema();
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensureTenantKycEncryptSchema };
