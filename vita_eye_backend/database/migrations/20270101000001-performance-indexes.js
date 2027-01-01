'use strict';

/**
 * Indexes for the columns the lists filter and sort by.
 * Adding an index does not lock the table for reads or writes (InnoDB online DDL), and an index
 * that is already there is skipped, so a run that stopped half way can be repeated.
 */
const INDEXES = [
  ['notifications', 'idx_notifications_user_channel_created', ['user_id', 'channel', 'created_at']],
  ['notifications', 'idx_notifications_user_channel_read', ['user_id', 'channel', 'read_at']],
  ['registered_persons', 'idx_persons_org_status', ['organization_id', 'status']],
  ['registered_persons', 'idx_persons_org_created', ['organization_id', 'created_at']],
  ['registered_persons', 'idx_persons_org_updated', ['organization_id', 'updated_at']],
  ['registered_persons', 'idx_persons_org_department', ['organization_id', 'department']],
  ['detection_events', 'idx_events_org_review_ts', ['organization_id', 'review_status', 'event_timestamp']],
  ['detection_events', 'idx_events_org_resolution_ts', ['organization_id', 'resolution', 'event_timestamp']],
  ['detection_events', 'idx_events_org_confidence', ['organization_id', 'confidence_score']],
  ['users', 'idx_users_org_created', ['organization_id', 'created_at']],
  ['users', 'idx_users_org_status', ['organization_id', 'status']],
  ['audit_logs', 'idx_audit_org_action_created', ['organization_id', 'action', 'created_at']],
  ['audit_logs', 'idx_audit_org_user_created', ['organization_id', 'user_id', 'created_at']],
];

async function existing(queryInterface, table) {
  const [rows] = await queryInterface.sequelize.query(
    'SELECT DISTINCT INDEX_NAME AS name FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?',
    { replacements: [table] },
  );
  return new Set(rows.map((row) => row.name));
}

async function up({ context: { queryInterface } }) {
  for (const [table, name, columns] of INDEXES) {
    if ((await existing(queryInterface, table)).has(name)) continue;
    await queryInterface.sequelize.query(
      `ALTER TABLE \`${table}\` ADD INDEX \`${name}\` (${columns.map((c) => `\`${c}\``).join(', ')}), ALGORITHM=INPLACE, LOCK=NONE`,
    );
  }
}

async function down({ context: { queryInterface } }) {
  for (const [table, name] of [...INDEXES].reverse()) {
    if (!(await existing(queryInterface, table)).has(name)) continue;
    await queryInterface.removeIndex(table, name);
  }
}

module.exports = { up, down };
