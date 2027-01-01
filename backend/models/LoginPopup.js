/** A popup the super admin shows to people after they sign in. Lives in the main database only. */
module.exports = (sequelize, DataTypes) => sequelize.define('LoginPopup', {
  id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
  title: { type: DataTypes.STRING(120), allowNull: false },
  message: { type: DataTypes.TEXT, allowNull: true },
  template: { type: DataTypes.STRING(32), allowNull: false },
  design: { type: DataTypes.JSON, allowNull: false },
  /** Data URL of a small picture. Leave it out of lists because of its size. */
  image: { type: DataTypes.TEXT('medium'), allowNull: true },
  button_label: { type: DataTypes.STRING(40), allowNull: true },
  button_url: { type: DataTypes.STRING(500), allowNull: true },
  roles: { type: DataTypes.JSON, allowNull: false },
  /** null = every PG. */
  hostel_ids: { type: DataTypes.JSON, allowNull: true },
  frequency: { type: DataTypes.ENUM('once', 'every_login'), allowNull: false, defaultValue: 'once' },
  /** Most times a day for "every_login" messages. null = no limit. */
  times_per_day: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
  is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  /** Raised to show the message again to people who already closed it. */
  version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
  starts_at: { type: DataTypes.DATE, allowNull: true },
  ends_at: { type: DataTypes.DATE, allowNull: true },
  created_by: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
}, {
  tableName: 'login_popups',
  paranoid: false,
  indexes: [{ name: 'idx_login_popups_active', fields: ['is_active', 'ends_at'] }],
});
