'use strict';

/** Areas of the picture where faces are detected, as polygons in 0..1 frame coordinates. NULL = whole frame. */
async function up({ context: { queryInterface, Sequelize } }) {
  const { DataTypes } = Sequelize;
  await queryInterface.addColumn('cameras', 'detection_zones', {
    type: DataTypes.JSON,
    allowNull: true,
  });
}

async function down({ context: { queryInterface } }) {
  await queryInterface.removeColumn('cameras', 'detection_zones');
}

module.exports = { up, down };
