'use strict';

/** Popup messages the platform admin shows to client users after they sign in. Primary database only. */
async function up({ context: { queryInterface, Sequelize } }) {
  const { DataTypes } = Sequelize;
  // Already added by hand on the live database, whose older updates are recorded in another history table.
  if (await queryInterface.tableExists('login_popups')) return;
  const now = () => Sequelize.literal('CURRENT_TIMESTAMP(3)');
  await queryInterface.createTable('login_popups', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true, allowNull: false },
    title: { type: DataTypes.STRING(120), allowNull: false },
    message: { type: DataTypes.TEXT, allowNull: true },
    template: { type: DataTypes.STRING(32), allowNull: false },
    design: { type: DataTypes.JSON, allowNull: false },
    image: { type: DataTypes.TEXT('medium'), allowNull: true },
    button_label: { type: DataTypes.STRING(40), allowNull: true },
    button_url: { type: DataTypes.STRING(500), allowNull: true },
    organization_ids: { type: DataTypes.JSON, allowNull: true },
    frequency: { type: DataTypes.ENUM('once', 'every_login'), allowNull: false, defaultValue: 'once' },
    times_per_day: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
    is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    starts_at: { type: DataTypes.DATE(3), allowNull: true },
    ends_at: { type: DataTypes.DATE(3), allowNull: true },
    created_by: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'platform_admins', key: 'id' },
      onDelete: 'SET NULL',
      onUpdate: 'CASCADE',
    },
    created_at: { type: DataTypes.DATE(3), allowNull: false, defaultValue: now() },
    updated_at: { type: DataTypes.DATE(3), allowNull: false, defaultValue: now() },
  });
  await queryInterface.addIndex('login_popups', ['is_active', 'ends_at'], { name: 'idx_login_popups_active' });
}

async function down({ context: { queryInterface } }) {
  await queryInterface.dropTable('login_popups');
}

module.exports = { up, down };
