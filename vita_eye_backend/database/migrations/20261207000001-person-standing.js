'use strict';

const STATUS = ['ACTIVE', 'SUSPENDED', 'INACTIVE'];

/**
 * registered_persons.stay_*: last standing read from Vita Stay, so a change there is applied once
 * and a later manual change in Vita Eye is not overwritten every sync.
 * detection_events.person_status: the person's status when they were seen (NULL for unknown faces).
 */
async function up({ context: { queryInterface, Sequelize } }) {
  const { DataTypes } = Sequelize;
  await queryInterface.addColumn('registered_persons', 'stay_status', { type: DataTypes.ENUM(...STATUS), allowNull: true });
  await queryInterface.addColumn('registered_persons', 'stay_reason', { type: DataTypes.STRING(255), allowNull: true });
  await queryInterface.addColumn('registered_persons', 'stay_synced_at', { type: DataTypes.DATE(3), allowNull: true });
  await queryInterface.addColumn('detection_events', 'person_status', { type: DataTypes.ENUM(...STATUS), allowNull: true });
  await queryInterface.sequelize.query(
    "UPDATE detection_events SET person_status = 'ACTIVE' WHERE event_type = 'KNOWN' AND person_status IS NULL",
  );
  await queryInterface.addIndex('detection_events', ['organization_id', 'person_status', 'event_timestamp'], {
    name: 'idx_detection_events_person_status',
  });
}

async function down({ context: { queryInterface } }) {
  await queryInterface.removeIndex('detection_events', 'idx_detection_events_person_status');
  await queryInterface.removeColumn('detection_events', 'person_status');
  await queryInterface.removeColumn('registered_persons', 'stay_synced_at');
  await queryInterface.removeColumn('registered_persons', 'stay_reason');
  await queryInterface.removeColumn('registered_persons', 'stay_status');
}

module.exports = { up, down };
