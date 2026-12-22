module.exports = (sequelize, DataTypes) => {
  const GateDevice = sequelize.define('GateDevice', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    name: { type: DataTypes.STRING(80), allowNull: false },
    serial: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    device_key: { type: DataTypes.STRING(64), allowNull: true },
    last_seen_at: { type: DataTypes.DATE, allowNull: true },
  }, {
    tableName: 'gate_devices',
    paranoid: false,
    indexes: [{ name: 'idx_gate_device_hostel', fields: ['hostel_id'] }],
  });

  GateDevice.associate = (models) => {
    GateDevice.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
    GateDevice.hasMany(models.GatePass, { foreignKey: 'device_id', as: 'passes' });
  };

  return GateDevice;
};
