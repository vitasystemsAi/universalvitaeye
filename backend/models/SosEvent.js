module.exports = (sequelize, DataTypes) => {
  const SosEvent = sequelize.define('SosEvent', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    tenant_id: DataTypes.INTEGER.UNSIGNED,
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    action: {
      type: DataTypes.ENUM('open', 'call_warden', 'call_police', 'notify_owner'),
      allowNull: false,
    },
    latitude: DataTypes.DECIMAL(10, 8),
    longitude: DataTypes.DECIMAL(11, 8),
    location_shared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    user_agent: DataTypes.STRING(255),
  }, {
    tableName: 'sos_events',
    updatedAt: false,
    paranoid: false,
  });

  SosEvent.associate = (models) => {
    SosEvent.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
    SosEvent.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
  };

  return SosEvent;
};
