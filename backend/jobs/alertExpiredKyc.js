/**
 * BIC-041 — notify owners when tenant ID docs are expired or due within 30 days.
 * Usage: node jobs/alertExpiredKyc.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const dayjs = require('dayjs');
const { Op } = require('sequelize');
const { sequelize, TenantDocument, Tenant, Hostel, User, Notification } = require('../models');
const logger = require('../config/logger');

const run = async () => {
  await sequelize.authenticate();
  const { ensureTenantKycEncryptSchema } = require('../database/migrate-tenant-kyc-encrypt');
  await ensureTenantKycEncryptSchema(sequelize, () => {});

  const today = dayjs().format('YYYY-MM-DD');
  const soon = dayjs().add(30, 'day').format('YYYY-MM-DD');
  const docs = await TenantDocument.unscoped().findAll({
    where: {
      expiry_date: { [Op.ne]: null, [Op.lte]: soon },
    },
    limit: 500,
  });

  let alerts = 0;
  for (const doc of docs) {
    const tenant = await Tenant.findByPk(doc.tenant_id);
    if (!tenant) continue;
    const hostel = await Hostel.findByPk(tenant.hostel_id);
    if (!hostel) continue;
    const owner = await User.findByPk(hostel.owner_id);
    if (!owner) continue;
    const expired = String(doc.expiry_date) < today;
    const title = expired
      ? `KYC expired · ${tenant.full_name || 'Resident'}`
      : `KYC expires soon · ${tenant.full_name || 'Resident'}`;
    const message = expired
      ? `${doc.title || doc.document_type} expired on ${doc.expiry_date}. Ask for a re-KYC upload.`
      : `${doc.title || doc.document_type} expires on ${doc.expiry_date}.`;
    await Notification.create({
      user_id: owner.id,
      title,
      message,
      type: 'system',
      data: JSON.stringify({
        kind: expired ? 'kyc_expired' : 'kyc_expiring',
        tenant_id: tenant.id,
        document_id: doc.id,
        hostel_id: hostel.id,
      }),
    });
    alerts += 1;
  }

  logger.info(`KYC expiry alerts created: ${alerts}`);
  await sequelize.close();
};

run().catch(async (err) => {
  console.error(err);
  try { await sequelize.close(); } catch { /* ignore */ }
  process.exit(1);
});
