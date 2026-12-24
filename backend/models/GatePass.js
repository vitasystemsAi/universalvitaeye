module.exports = (sequelize, DataTypes) => {
  const GatePass = sequelize.define('GatePass', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    device_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    person_type: { type: DataTypes.ENUM('resident', 'staff'), allowNull: false },
    person_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    pin: { type: DataTypes.STRING(9), allowNull: false },
    access: { type: DataTypes.ENUM('open', 'hold', 'removed'), allowNull: false, defaultValue: 'open' },
    sync_state: { type: DataTypes.ENUM('pending', 'acked'), allowNull: false, defaultValue: 'pending' },
    hold_reason: { type: DataTypes.STRING(255), allowNull: true },
    exemption_until: { type: DataTypes.DATEONLY, allowNull: true },
    exemption_used: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    hold_flags: { type: DataTypes.JSON, allowNull: true },
    vita_eye_override: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, {
    tableName: 'gate_passes',
    paranoid: false,
    indexes: [
      { name: 'uq_gate_pass_person', unique: true, fields: ['device_id', 'person_type', 'person_id'] },
      { name: 'uq_gate_pass_pin', unique: true, fields: ['device_id', 'pin'] },
      { name: 'idx_gate_pass_hostel', fields: ['hostel_id'] },
    ],
  });

  GatePass.associate = (models) => {
    GatePass.belongsTo(models.GateDevice, { foreignKey: 'device_id', as: 'device' });
    GatePass.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
  };

  return GatePass;
};
