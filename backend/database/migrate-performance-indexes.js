/**
 * Indexes for the columns the app filters and sorts by. Additive, safe to run again.
 * Runs on the main database and on every PG database. A table or column that is not there is skipped,
 * and so is an index whose columns already lead an existing one.
 */
require('dotenv').config();

const INDEXES = [
  ['tenants', 'idx_tenants_hostel_status', ['hostel_id', 'status', 'move_out_date']],
  ['tenants', 'idx_tenants_bio', ['bio_id']],
  ['rent_payments', 'idx_rent_hostel_status_due', ['hostel_id', 'status', 'due_date']],
  ['rent_payments', 'idx_rent_tenant_status_due', ['tenant_id', 'status', 'due_date']],
  ['rent_payments', 'idx_rent_hostel_month', ['hostel_id', 'month_year', 'status']],
  ['rent_payments', 'idx_rent_hostel_paid', ['hostel_id', 'paid_date']],
  ['rent_payments', 'idx_rent_status_due', ['status', 'due_date']],
  ['complaints', 'idx_complaints_hostel_status', ['hostel_id', 'status']],
  ['complaints', 'idx_complaints_assigned', ['assigned_to', 'status']],
  ['maintenance', 'idx_maintenance_hostel_status', ['hostel_id', 'status', 'scheduled_date']],
  ['maintenance', 'idx_maintenance_assigned', ['assigned_to', 'status']],
  ['visitors', 'idx_visitors_hostel_in', ['hostel_id', 'in_time']],
  ['visitors', 'idx_visitors_hostel_created', ['hostel_id', 'created_at']],
  ['expenses', 'idx_expenses_hostel_date', ['hostel_id', 'expense_date']],
  ['finance_transactions', 'idx_finance_hostel_date', ['hostel_id', 'transaction_date']],
  ['finance_transactions', 'idx_finance_reference', ['reference_type', 'reference_id']],
  ['notices', 'idx_notices_hostel_created', ['hostel_id', 'created_at']],
  ['beds', 'idx_beds_room_status', ['room_id', 'status']],
  ['staff', 'idx_staff_hostel_status', ['hostel_id', 'status']],
  ['staff', 'idx_staff_bio', ['bio_id']],
  ['staff_attendance', 'idx_attendance_staff_date', ['staff_id', 'date']],
  ['staff_attendance', 'idx_attendance_date_status', ['date', 'status']],
  ['documents', 'idx_documents_entity', ['entity_type', 'entity_id']],
  ['audit_logs', 'idx_audit_logs_entity', ['entity_type', 'entity_id']],
  ['audit_logs', 'idx_audit_logs_created', ['created_at']],
  ['notifications', 'idx_notifications_user_created', ['user_id', 'created_at']],
  ['notifications', 'idx_notifications_user_read', ['user_id', 'is_read', 'created_at']],
  ['users', 'idx_users_phone', ['phone']],
  ['hostels', 'idx_hostels_status_name', ['status', 'name']],
  ['hostels', 'idx_hostels_plan_expiry', ['plan_status', 'plan_expires_at']],
  ['login_history', 'idx_login_user_at', ['user_id', 'login_at']],
  ['otp_verifications', 'idx_otp_email_type', ['email', 'type']],
  ['otp_verifications', 'idx_otp_phone_type', ['phone', 'type']],
  ['bookings', 'idx_bookings_status_hold', ['status', 'hold_expires_at']],
  ['bookings', 'idx_bookings_hostel_created', ['hostel_id', 'created_at']],
  ['gate_commands', 'idx_gate_cmd_pass_state', ['pass_id', 'state']],
  ['gate_passes', 'idx_gate_pass_hostel_person', ['hostel_id', 'person_type', 'person_id']],
  ['listing_visit_slots', 'idx_visit_slots_hostel_start', ['hostel_id', 'status', 'starts_at']],
  ['listing_visits', 'idx_visits_slot_status', ['slot_id', 'status']],
  ['notice_requests', 'idx_notice_requests_hostel', ['hostel_id', 'status']],
  ['duty_rosters', 'idx_duty_roster_day', ['hostel_id', 'on_date', 'shift']],
];

const ensurePerformanceIndexes = async (db, log = console.log) => {
  const sequelize = db || require('../models').sequelize;
  const [columnRows] = await sequelize.query(
    'SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()'
  );
  const [indexRows] = await sequelize.query(
    'SELECT TABLE_NAME AS t, INDEX_NAME AS i, COLUMN_NAME AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX'
  );
  const columns = new Set(columnRows.map((row) => `${row.t}.${row.c}`));
  const existing = new Map();
  indexRows.forEach((row) => {
    if (!existing.has(row.t)) existing.set(row.t, new Map());
    const byName = existing.get(row.t);
    byName.set(row.i, [...(byName.get(row.i) || []), row.c]);
  });

  let added = 0;
  for (const [table, name, cols] of INDEXES) {
    if (!cols.every((column) => columns.has(`${table}.${column}`))) continue;
    const byName = existing.get(table) || new Map();
    const covered = byName.has(name)
      || [...byName.values()].some((have) => cols.every((column, index) => have[index] === column));
    if (covered) continue;
    try {
      // Online: people can keep reading and writing the table while the index is built.
      await sequelize.query(
        `ALTER TABLE \`${table}\` ADD INDEX \`${name}\` (${cols.map((column) => `\`${column}\``).join(', ')}), ALGORITHM=INPLACE, LOCK=NONE`
      );
      byName.set(name, cols);
      existing.set(table, byName);
      added += 1;
      log(`Added ${name} on ${table}`);
    } catch (err) {
      log(`Index ${name} on ${table} skipped: ${err.message}`);
    }
  }
  return added;
};

if (require.main === module) {
  (async () => {
    try {
      const { sequelize } = require('../models');
      await sequelize.authenticate();
      await ensurePerformanceIndexes(sequelize);
      process.exit(0);
    } catch (err) {
      console.error(err);
      process.exit(1);
    }
  })();
}

module.exports = { ensurePerformanceIndexes, INDEXES };
