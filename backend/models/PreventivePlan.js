module.exports = (sequelize, DataTypes) => {
  const PreventivePlan = sequelize.define('PreventivePlan', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
    kind: { type: DataTypes.ENUM('ac', 'ro', 'pest', 'tank', 'fire', 'other'), allowNull: false, defaultValue: 'other' },
    every_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    lead_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 3 },
    next_on: { type: DataTypes.DATEONLY, allowNull: false },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, { tableName: 'preventive_plans', paranoid: false });
  PreventivePlan.associate = (models) => {
    PreventivePlan.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
  };
  return PreventivePlan;
};
