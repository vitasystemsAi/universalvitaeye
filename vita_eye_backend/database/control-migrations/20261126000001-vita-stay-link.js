'use strict';

/** Vita Stay hostel link lives on the control-plane organization, next to type and capacity. */
async function up({ context: { queryInterface, Sequelize } }) {
  const { DataTypes } = Sequelize;
  await queryInterface.addColumn('organizations', 'vita_stay_link_code', {
    type: DataTypes.STRING(12),
    allowNull: true,
    unique: true,
  });
  await queryInterface.addColumn('organizations', 'vita_stay_hostel_id', {
    type: DataTypes.INTEGER.UNSIGNED,
    allowNull: true,
  });
  await queryInterface.addColumn('organizations', 'vita_stay_hostel_name', {
    type: DataTypes.STRING(160),
    allowNull: true,
  });
}

async function down({ context: { queryInterface } }) {
  await queryInterface.removeColumn('organizations', 'vita_stay_hostel_name');
  await queryInterface.removeColumn('organizations', 'vita_stay_hostel_id');
  await queryInterface.removeColumn('organizations', 'vita_stay_link_code');
}

module.exports = { up, down };
