const { DataTypes } = require('sequelize');
const logger = require('../config/logger');
const { ensurePropertyMediaTable } = require('../database/migrate-property-media');
const { ensureApplicationLogsTable } = require('../database/migrate-application-logs');
const { ensureLoginPopupsTable } = require('../database/migrate-login-popups');
const { ensurePaymentOrderTables } = require('../database/migrate-payment-orders');
const { ensureOccupancySnapshotTable } = require('../database/migrate-occupancy-snapshots');
const { remapLegacyBrandEmails } = require('../database/migrate-brand-emails');
const { ensureListingPublishColumns } = require('../database/migrate-listing-publish');
const { ensureSeekerAuthSchema } = require('../database/migrate-seeker-auth');
const { ensureListingSearchSchema } = require('../database/migrate-listing-search');
const { ensureListingAvailabilityTable } = require('../database/migrate-listing-availability');
const { ensureBookingsTable } = require('../database/migrate-bookings');
const { ensureBookingRefundsTable } = require('../database/migrate-booking-refunds');
const { ensureListingEventsTable } = require('../database/migrate-listing-events');
const { ensureOwnerPlanSchema } = require('../database/migrate-owner-plans');
const { ensureFaceEnrollmentSchema } = require('../database/migrate-face-enrollments');
const { ensureGateSchema } = require('../database/migrate-gate');
const { ensureVitaEyeMatchSchema } = require('../database/migrate-vita-eye-match');
const { ensureActiveAssignmentUnique } = require('../database/migrate-bed-assignment-unique');
const { ensureBookingModelSchema } = require('../database/migrate-booking-model');
const { ensureSupervisorMediaSchema } = require('../database/migrate-supervisor-media');
const { ensureOptional360Schema } = require('../database/migrate-360-optional');
const { ensurePasswordPlainDropped } = require('../database/migrate-drop-password-plain');
const { ensureWishlistsTable } = require('../database/migrate-wishlists');
const { ensureCommuteSchema } = require('../database/migrate-commute');
const { ensureListingFilterSchema } = require('../database/migrate-listing-filters');
const { ensureWaitlistTable } = require('../database/migrate-waitlist');
const { ensureVisitsSchema } = require('../database/migrate-visits');
const { ensureDescriptionDraftSchema } = require('../database/migrate-description-draft');
const { ensureWalkthroughVideoSchema } = require('../database/migrate-walkthrough-video');
const { ensureListingI18nSchema } = require('../database/migrate-listing-i18n');
const { ensureOwnerKycSchema } = require('../database/migrate-owner-kyc');
const { ensureSeekerKycSchema } = require('../database/migrate-seeker-kyc');
const { ensureTenantKycEncryptSchema } = require('../database/migrate-tenant-kyc-encrypt');
const { ensureRentAgreementsSchema } = require('../database/migrate-rent-agreements');
const { ensureListingReviewsSchema } = require('../database/migrate-listing-reviews');
const { ensureListingReportsSchema } = require('../database/migrate-listing-reports');
const { ensureListingVerifiedSchema } = require('../database/migrate-listing-verified');
const { ensureTenantSosSchema } = require('../database/migrate-tenant-sos');
const { ensureVisitorGateOtpSchema } = require('../database/migrate-visitor-gate-otp');
const { ensureSafetyClaimsSchema } = require('../database/migrate-safety-claims');
const { ensureRentAutopaySchema } = require('../database/migrate-rent-autopay');
const { ensureRentLinesSchema } = require('../database/migrate-rent-lines');
const { ensureRentGstSchema } = require('../database/migrate-rent-gst');
const { ensureDepositLedgerSchema } = require('../database/migrate-deposit-ledger');
const { ensureComplaintSlaSchema } = require('../database/migrate-complaint-sla');
const { ensurePreventiveSchema } = require('../database/migrate-preventive');
const { ensureRoomAssetsSchema } = require('../database/migrate-room-assets');
const { ensureOpsBatchSchema } = require('../database/migrate-ops-batch');
const { ensureLivingOpsSchema } = require('../database/migrate-living-ops');
const { ensureCommsSchema } = require('../database/migrate-comms');
const { ensurePlatformSchema } = require('../database/migrate-platform');
const { ensureRoommateSchema } = require('../database/migrate-roommate');
const { ensureDailyStaySchema } = require('../database/migrate-daily-stay');
const { ensureOwnerPayoutSchema } = require('../database/migrate-owner-payout');
const { ensureVitaEyeOutboxTable } = require('../database/migrate-vita-eye-outbox');
const { ensureGateVitaEyeSchema } = require('../database/migrate-gate-vita-eye');
const { ensurePerformanceIndexes } = require('../database/migrate-performance-indexes');

/**
 * Columns added after the initial schema. New branch databases get them from
 * `sync({ alter: true })`; existing master/branch databases are patched here at startup.
 */
const COLUMNS = {
  hostels: {
    logo: { type: DataTypes.STRING(255), allowNull: true },
    eye_link_code: { type: DataTypes.STRING(12), allowNull: true },
    require_vita_eye_before_gate: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    notice_period_days: { type: DataTypes.INTEGER, allowNull: true },
    notice_period_unit: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'months' },
  },
  tenants: {
    rent_due_day: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
    next_rent_due_date: { type: DataTypes.DATEONLY, allowNull: true },
    deposit_balance: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
    rent_mandate_id: { type: DataTypes.STRING(64), allowNull: true },
    rent_mandate_status: {
      type: DataTypes.ENUM('none', 'pending', 'active', 'paused', 'revoked', 'failed'),
      allowNull: false,
      defaultValue: 'none',
    },
    rent_mandate_max_amount: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
    rent_mandate_provider: { type: DataTypes.STRING(32), allowNull: true },
    rent_mandate_consent_at: { type: DataTypes.DATE, allowNull: true },
    rent_mandate_next_debit_at: { type: DataTypes.DATEONLY, allowNull: true },
    rent_mandate_last_debit_at: { type: DataTypes.DATE, allowNull: true },
    rent_mandate_fail_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
  },
  rent_payments: {
    original_due_date: { type: DataTypes.DATEONLY, allowNull: true },
    extension_days: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    extension_charge: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  },
  beds: {
    hold_expires_at: { type: DataTypes.DATE, allowNull: true },
  },
  rooms: {
    daily_rent: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
  },
  face_enrollments: {
    model_name: { type: DataTypes.STRING(64), allowNull: true },
    model_version: { type: DataTypes.STRING(64), allowNull: true },
    embed_provider: { type: DataTypes.STRING(32), allowNull: true },
    vita_eye_face_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    vita_eye_enrolled_at: { type: DataTypes.DATE, allowNull: true },
  },
  face_watchlist: {
    model_name: { type: DataTypes.STRING(64), allowNull: true },
    model_version: { type: DataTypes.STRING(64), allowNull: true },
    embed_provider: { type: DataTypes.STRING(32), allowNull: true },
  },
  bookings: {
    reject_reason: { type: DataTypes.STRING(500), allowNull: true },
    decided_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    decided_at: { type: DataTypes.DATE, allowNull: true },
    deposit_due: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
    gateway_order_id: { type: DataTypes.STRING(64), allowNull: true },
  },
};

const upgradeDatabase = async (sequelize, label) => {
  const qi = sequelize.getQueryInterface();
  for (const [table, columns] of Object.entries(COLUMNS)) {
    let existing;
    try {
      existing = await qi.describeTable(table);
    } catch {
      continue;
    }
    for (const [column, definition] of Object.entries(columns)) {
      if (existing[column]) continue;
      try {
        await qi.addColumn(table, column, definition);
        logger.info(`Schema upgrade: added ${table}.${column} (${label})`);
      } catch (err) {
        logger.warn(`Schema upgrade: ${table}.${column} skipped (${label}): ${err.message}`);
      }
    }
  }
};

const runSchemaUpgrades = async () => {
  const { sequelize, Hostel } = require('../models');
  await upgradeDatabase(sequelize, 'master');
  try {
    const qi = sequelize.getQueryInterface();
    const indexes = await qi.showIndex('hostels');
    const hasEyeLink = indexes.some((idx) => (idx.fields || []).some((field) => (field.attribute || field.name) === 'eye_link_code'));
    if (!hasEyeLink) {
      await qi.addIndex('hostels', ['eye_link_code'], { unique: true, name: 'hostels_eye_link_code_unique' });
      logger.info('Schema upgrade: unique index on hostels.eye_link_code');
    }
    const { ensureEyeLinkCode } = require('./eyeLinkCode');
    const missing = await Hostel.findAll({ where: { eye_link_code: null } });
    for (const hostel of missing) await ensureEyeLinkCode(hostel);
  } catch (err) {
    logger.warn(`eye link schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensurePropertyMediaTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`property_media schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensurePaymentOrderTables(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`payment_orders schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureOccupancySnapshotTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`occupancy_snapshots schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingPublishColumns(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing publish schema upgrade skipped: ${err.message}`);
  }
  try {
    await remapLegacyBrandEmails((msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`Brand email remap skipped: ${err.message}`);
  }
  try {
    await ensureSeekerAuthSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`seeker auth schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingSearchSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
    const { backfillListingProjections } = require('./listingProjection');
    await backfillListingProjections((msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing search schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingAvailabilityTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing availability schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureBookingsTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`bookings schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureBookingRefundsTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`booking_refunds schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingEventsTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing_events schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureActiveAssignmentUnique(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`active assignment unique skipped: ${err.message}`);
  }
  try {
    await ensureOwnerPlanSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`owner plans schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureFaceEnrollmentSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`face_enrollments schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureGateSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`gate schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureGateVitaEyeSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`gate Vita Eye schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureVitaEyeMatchSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`vita-eye match schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureBookingModelSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`booking model schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureSupervisorMediaSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`supervisor media schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureOptional360Schema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`optional 360 schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensurePasswordPlainDropped(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`password_plain drop skipped: ${err.message}`);
  }
  try {
    await ensureWishlistsTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`wishlists schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureCommuteSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`commute schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingFilterSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing filter schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureWaitlistTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`waitlist schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureVisitsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`visits schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureDescriptionDraftSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`description draft schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureWalkthroughVideoSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`walkthrough video schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingI18nSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing i18n schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureOwnerKycSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`owner KYC schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureSeekerKycSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`seeker KYC schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureTenantKycEncryptSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`tenant KYC encrypt schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureRentAgreementsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`rent agreements schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingReviewsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing reviews schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingReportsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing reports schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureListingVerifiedSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`listing verified schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureTenantSosSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`tenant SOS schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureVisitorGateOtpSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`visitor gate OTP schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureSafetyClaimsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`safety claims schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureRentAutopaySchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`rent autopay schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureRentLinesSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`rent lines schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureRentGstSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`rent GST schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureDepositLedgerSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`deposit ledger schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureComplaintSlaSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`complaint SLA schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensurePreventiveSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`preventive schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureRoomAssetsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`room assets schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureOpsBatchSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`ops batch schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureLivingOpsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`living ops schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureCommsSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`comms schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensurePlatformSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`platform schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureRoommateSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`roommate schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureDailyStaySchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`daily stay schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureApplicationLogsTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`application_logs schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureLoginPopupsTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`login popups schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureVitaEyeOutboxTable(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`vita_eye_outbox schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensureOwnerPayoutSchema(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`owner payout schema upgrade skipped: ${err.message}`);
  }
  try {
    await ensurePerformanceIndexes(sequelize, (msg) => logger.info(`Schema upgrade: ${msg}`));
  } catch (err) {
    logger.warn(`performance indexes skipped: ${err.message}`);
  }

  const { getHostelConnection } = require('./hostelDatabase');
  // Soft-deleted hostels stay out of the default scope, but their database_name
  // still points at a schema the code can open after restore.
  const branches = await Hostel.unscoped().findAll({
    paranoid: false,
    attributes: ['id', 'database_name'],
  });
  for (const hostel of branches.filter((h) => h.database_name)) {
    try {
      const conn = await getHostelConnection(hostel.database_name);
      await upgradeDatabase(conn.sequelize, hostel.database_name);
      await ensureActiveAssignmentUnique(conn.sequelize, (msg) => logger.info(`Schema upgrade: ${msg} (${hostel.database_name})`));
      try {
        await ensureListingFilterSchema(conn.sequelize, (msg) => logger.info(`Schema upgrade: ${msg} (${hostel.database_name})`));
      } catch (branchErr) {
        logger.warn(`listing filter schema skipped for ${hostel.database_name}: ${branchErr.message}`);
      }
      await ensurePerformanceIndexes(conn.sequelize, (msg) => logger.info(`Schema upgrade: ${msg} (${hostel.database_name})`));
    } catch (err) {
      logger.warn(`Schema upgrade skipped for ${hostel.database_name}: ${err.message}`);
    }
  }
};

module.exports = { runSchemaUpgrades };
