/**
 * Ordered additive migrations. Never runs db:seed.
 *
 * Every step is idempotent: existing columns, indexes, and tables are skipped.
 * scope "all" runs on the main database and on every hostels.database_name,
 * including soft-deleted hostels. scope "main" stays on the catalog database.
 *
 * Data transforms (not just new columns):
 * - migrate-super-admin: main only. Creates the super-admin with
 *   SUPER_ADMIN_PASSWORD only when the account is missing; an existing
 *   password is kept. Backfills hostels.features where it is NULL.
 * - migrate-brand-emails: main only. Renames leftover seed logins
 *   (*@nivas.com → *@vitastay.com) when the new address is free.
 * - migrate-drop-password-plain: drops users.password_plain. Safe to re-run;
 *   a missing column or a missing users table is a skip.
 * - migrate-legacy-media: main only, with --apply. Copies images JSON into
 *   property_media. Idempotent on (hostel_id, file_path).
 * - migrate-listing-search: when listing_projections exists, backfills plan and
 *   marketplace_ok from the hostel row. Skips the backfill when the table is absent.
 * - migrate-tenant-kyc-encrypt: columns only (id_number_cipher, is_encrypted).
 *   It does not encrypt stored ID numbers. Later reads and writes use
 *   SEEKER_KYC_KEY when it is 64 hex characters, otherwise
 *   sha256(JWT_SECRET + ":seeker-kyc-v1"). Tenant file blobs use
 *   TENANT_KYC_KEY, then SEEKER_KYC_KEY, then
 *   sha256(JWT_SECRET + ":tenant-kyc-files-v1").
 */
const isCheck = process.argv.includes('--check');
if (!isCheck) require('./loadEnv');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--yes')) {
  console.error('Refusing to migrate production without: node scripts/migrate-production.js --yes');
  process.exit(1);
}

const back = path.join(__dirname, '..');
const databaseDir = path.join(back, 'database');

const STEPS = [
  { file: 'migrate-super-admin.js', scope: 'main', cli: true, transforms: true },
  { file: 'migrate-drop-password-plain.js', fn: 'ensurePasswordPlainDropped', scope: 'all', transforms: true },
  { file: 'migrate-hostel-databases.js', fn: 'ensureHostelDatabasesSchema', scope: 'all' },
  { file: 'migrate-hostel-logo.js', fn: 'ensureHostelLogoSchema', scope: 'all' },
  { file: 'migrate-notice-period.js', fn: 'ensureNoticePeriodSchema', scope: 'all' },
  { file: 'migrate-hostel-approval.js', fn: 'ensureHostelApprovalSchema', scope: 'all' },
  { file: 'migrate-brand-emails.js', fn: 'remapLegacyBrandEmails', scope: 'main', transforms: true },
  { file: 'migrate-tenant-fields.js', fn: 'ensureTenantFieldsSchema', scope: 'all' },
  { file: 'migrate-tenant-kyc-encrypt.js', fn: 'ensureTenantKycEncryptSchema', scope: 'all', transforms: true },
  { file: 'migrate-tenant-sos.js', fn: 'ensureTenantSosSchema', scope: 'all' },
  { file: 'migrate-room-active.js', fn: 'ensureRoomActiveSchema', scope: 'all' },
  { file: 'migrate-room-number-unique.js', fn: 'ensureRoomNumberUnique', scope: 'all' },
  { file: 'migrate-room-assets.js', fn: 'ensureRoomAssetsSchema', scope: 'all' },
  { file: 'migrate-360-optional.js', fn: 'ensureOptional360Schema', scope: 'all' },
  { file: 'migrate-bed-assignment-unique.js', fn: 'ensureActiveAssignmentUnique', scope: 'all' },
  { file: 'migrate-rent-lines.js', fn: 'ensureRentLinesSchema', scope: 'all' },
  { file: 'migrate-rent-gst.js', fn: 'ensureRentGstSchema', scope: 'all' },
  { file: 'migrate-rent-month.js', fn: 'ensureRentMonthSchema', scope: 'all' },
  { file: 'migrate-rent-autopay.js', fn: 'ensureRentAutopaySchema', scope: 'all' },
  { file: 'migrate-deposit-ledger.js', fn: 'ensureDepositLedgerSchema', scope: 'all' },
  { file: 'migrate-rent-agreements.js', fn: 'ensureRentAgreementsSchema', scope: 'all' },
  { file: 'migrate-complaint-sla.js', fn: 'ensureComplaintSlaSchema', scope: 'all' },
  { file: 'migrate-preventive.js', fn: 'ensurePreventiveSchema', scope: 'all' },
  { file: 'migrate-ops-batch.js', fn: 'ensureOpsBatchSchema', scope: 'all' },
  { file: 'migrate-living-ops.js', fn: 'ensureLivingOpsSchema', scope: 'all' },
  { file: 'migrate-comms.js', fn: 'ensureCommsSchema', scope: 'all' },
  { file: 'migrate-daily-stay.js', fn: 'ensureDailyStaySchema', scope: 'all' },
  { file: 'migrate-visitor-gate-otp.js', fn: 'ensureVisitorGateOtpSchema', scope: 'all' },
  { file: 'migrate-gate.js', fn: 'ensureGateSchema', scope: 'all' },
  { file: 'migrate-visits.js', fn: 'ensureVisitsSchema', scope: 'all' },
  { file: 'migrate-roommate.js', fn: 'ensureRoommateSchema', scope: 'all' },
  { file: 'migrate-platform.js', fn: 'ensurePlatformSchema', scope: 'all' },
  { file: 'migrate-owner-payout.js', fn: 'ensureOwnerPayoutSchema', scope: 'all' },
  { file: 'migrate-owner-kyc.js', fn: 'ensureOwnerKycSchema', scope: 'all' },
  { file: 'migrate-owner-plans.js', fn: 'ensureOwnerPlanSchema', scope: 'all' },
  { file: 'migrate-safety-claims.js', fn: 'ensureSafetyClaimsSchema', scope: 'all' },
  { file: 'migrate-supervisor-media.js', fn: 'ensureSupervisorMediaSchema', scope: 'all' },
  { file: 'migrate-property-media.js', fn: 'ensurePropertyMediaTable', scope: 'all' },
  { file: 'migrate-listing-publish.js', fn: 'ensureListingPublishColumns', scope: 'all' },
  { file: 'migrate-listing-search.js', fn: 'ensureListingSearchSchema', scope: 'all' },
  { file: 'migrate-listing-availability.js', fn: 'ensureListingAvailabilityTable', scope: 'all' },
  { file: 'migrate-listing-filters.js', fn: 'ensureListingFilterSchema', scope: 'all' },
  { file: 'migrate-listing-i18n.js', fn: 'ensureListingI18nSchema', scope: 'all' },
  { file: 'migrate-listing-verified.js', fn: 'ensureListingVerifiedSchema', scope: 'all' },
  { file: 'migrate-listing-events.js', fn: 'ensureListingEventsTable', scope: 'all' },
  { file: 'migrate-listing-reviews.js', fn: 'ensureListingReviewsSchema', scope: 'all' },
  { file: 'migrate-listing-reports.js', fn: 'ensureListingReportsSchema', scope: 'all' },
  { file: 'migrate-description-draft.js', fn: 'ensureDescriptionDraftSchema', scope: 'all' },
  { file: 'migrate-walkthrough-video.js', fn: 'ensureWalkthroughVideoSchema', scope: 'all' },
  { file: 'migrate-commute.js', fn: 'ensureCommuteSchema', scope: 'all' },
  { file: 'migrate-bookings.js', fn: 'ensureBookingsTable', scope: 'all' },
  { file: 'migrate-booking-model.js', fn: 'ensureBookingModelSchema', scope: 'all' },
  { file: 'migrate-booking-refunds.js', fn: 'ensureBookingRefundsTable', scope: 'all' },
  { file: 'migrate-payment-orders.js', fn: 'ensurePaymentOrderTables', scope: 'all' },
  { file: 'migrate-seeker-auth.js', fn: 'ensureSeekerAuthSchema', scope: 'all' },
  { file: 'migrate-seeker-kyc.js', fn: 'ensureSeekerKycSchema', scope: 'all' },
  { file: 'migrate-wishlists.js', fn: 'ensureWishlistsTable', scope: 'all' },
  { file: 'migrate-waitlist.js', fn: 'ensureWaitlistTable', scope: 'all' },
  { file: 'migrate-occupancy-snapshots.js', fn: 'ensureOccupancySnapshotTable', scope: 'all' },
  { file: 'migrate-face-enrollments.js', fn: 'ensureFaceEnrollmentSchema', scope: 'all' },
  { file: 'migrate-staff-login-pages.js', fn: 'ensureStaffLoginPagesSchema', scope: 'all' },
  { file: 'migrate-vita-eye-match.js', fn: 'ensureVitaEyeMatchSchema', scope: 'all' },
  { file: 'migrate-vita-eye-outbox.js', fn: 'ensureVitaEyeOutboxTable', scope: 'main' },
  { file: 'migrate-bio-id.js', fn: 'ensureBioIdOnDb', scope: 'all' },
  { file: 'migrate-gate-exemption.js', fn: 'ensureExemptionOnDb', scope: 'all' },
  { file: 'migrate-gate-vita-eye.js', fn: 'ensureGateVitaEyeSchema', scope: 'all' },
  { file: 'migrate-application-logs.js', fn: 'ensureApplicationLogsTable', scope: 'all' },
  { file: 'migrate-login-popups.js', fn: 'ensureLoginPopupsTable', scope: 'main' },
  { file: 'migrate-performance-indexes.js', fn: 'ensurePerformanceIndexes', scope: 'all' },
  { file: 'migrate-legacy-media.js', scope: 'main', cli: true, args: ['--apply'], transforms: true },
];

const onDisk = fs.readdirSync(databaseDir)
  .filter((name) => name.startsWith('migrate-') && name.endsWith('.js'))
  .sort();
const listed = STEPS.map((step) => step.file).sort();
if (onDisk.join('\n') !== listed.join('\n')) {
  const missing = onDisk.filter((name) => !listed.includes(name));
  const extra = listed.filter((name) => !onDisk.includes(name));
  console.error(`migrate-production.js is out of date. Missing: ${missing.join(', ') || 'none'}. Extra: ${extra.join(', ') || 'none'}.`);
  process.exit(1);
}

if (isCheck) {
  console.log(`migrate-production.js check OK (${STEPS.length} steps match ${onDisk.length} files).`);
  process.exit(0);
}

const loaded = STEPS.filter((step) => step.fn).map((step) => ({
  ...step,
  run: require(path.join(databaseDir, step.file))[step.fn],
}));

const missingExports = loaded.filter((step) => typeof step.run !== 'function').map((step) => `${step.file}#${step.fn}`);
if (missingExports.length) {
  console.error(`migrate-production.js is out of date. Missing exports: ${missingExports.join(', ')}.`);
  process.exit(1);
}

const applyStep = async (label, sequelize, step) => {
  const log = (msg) => console.log(`  [${label}] ${msg}`);
  if (step.fn === 'remapLegacyBrandEmails') await step.run(log);
  else await step.run(sequelize, log);
  console.log(`  [${label}] ${step.fn} ok`);
};

const runCli = (step) => {
  const args = [path.join(databaseDir, step.file), ...(step.args || [])];
  console.log(`Applying main script ${step.file}${step.transforms ? ' (rewrites data)' : ''}`);
  const result = spawnSync(process.execPath, args, { cwd: back, stdio: 'inherit', env: process.env });
  if (result.status !== 0) throw new Error(`${step.file} exited ${result.status}`);
};

(async () => {
  const { sequelize, Hostel } = require('../models');
  const { getHostelConnection } = require('../services/hostelDatabase');
  await sequelize.authenticate();

  for (const step of STEPS.filter((item) => item.cli && item.file === 'migrate-super-admin.js')) {
    runCli(step);
  }

  const schemaSteps = loaded;
  console.log(`Applying ${schemaSteps.length} schema functions to main`);
  for (const step of schemaSteps) {
    try {
      await applyStep('main', sequelize, step);
    } catch (err) {
      console.error(`  [main] ${step.fn} failed: ${err.message}`);
      throw err;
    }
  }

  const branchSteps = schemaSteps.filter((step) => step.scope === 'all');
  const hostels = await Hostel.unscoped().findAll({
    paranoid: false,
    attributes: ['id', 'database_name'],
  });
  const names = [...new Set(hostels.map((hostel) => hostel.database_name).filter(Boolean))];
  for (const databaseName of names) {
    console.log(`Applying ${branchSteps.length} schema functions to ${databaseName}`);
    const conn = await getHostelConnection(databaseName);
    for (const step of branchSteps) {
      try {
        await applyStep(databaseName, conn.sequelize, step);
      } catch (err) {
        const message = String(err.message || '');
        const catalogOnly = /referenced table 'users'|No description found for "users"/i.test(message);
        if (catalogOnly) {
          console.log(`  [${databaseName}] ${step.fn} skipped: catalog table is not in this hostel database`);
          continue;
        }
        console.error(`  [${databaseName}] ${step.fn} failed: ${message}`);
        throw err;
      }
    }
  }

  for (const step of STEPS.filter((item) => item.cli && item.file !== 'migrate-super-admin.js')) {
    runCli(step);
  }
  console.log('Migrations finished. Do NOT run npm run db:seed.');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
