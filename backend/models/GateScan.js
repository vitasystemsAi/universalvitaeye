module.exports = (sequelize, DataTypes) => {
  const GateScan = sequelize.define('GateScan', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    device_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    pin: { type: DataTypes.STRING(9), allowNull: false },
    person_type: { type: DataTypes.STRING(16), allowNull: true },
    person_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    scanned_at: { type: DataTypes.DATE, allowNull: false },
    result: { type: DataTypes.ENUM('opened', 'held', 'blocked', 'unknown'), allowNull: false },
    note: { type: DataTypes.STRING(255), allowNull: true },
  }, {
    tableName: 'gate_scans',
    paranoid: false,
    indexes: [{ name: 'idx_gate_scan_hostel', fields: ['hostel_id', 'scanned_at'] }],
  });

  GateScan.associate = (models) => {
    GateScan.belongsTo(models.GateDevice, { foreignKey: 'device_id', as: 'device' });
  };

  return GateScan;
};
