module.exports = (sequelize, DataTypes) => {
  const GateCommand = sequelize.define('GateCommand', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    device_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    pass_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    kind: { type: DataTypes.STRING(16), allowNull: false },
    body: { type: DataTypes.STRING(500), allowNull: false },
    state: { type: DataTypes.ENUM('pending', 'acked', 'failed'), allowNull: false, defaultValue: 'pending' },
  }, {
    tableName: 'gate_commands',
    paranoid: false,
    indexes: [
      { name: 'idx_gate_cmd_device', fields: ['device_id', 'state'] },
      { name: 'idx_gate_cmd_hostel', fields: ['hostel_id'] },
    ],
  });

  GateCommand.associate = (models) => {
    GateCommand.belongsTo(models.GateDevice, { foreignKey: 'device_id', as: 'device' });
    GateCommand.belongsTo(models.GatePass, { foreignKey: 'pass_id', as: 'pass' });
  };

  return GateCommand;
};
