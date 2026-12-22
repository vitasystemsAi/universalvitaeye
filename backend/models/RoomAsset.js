module.exports = (sequelize, DataTypes) => {
  const RoomAsset = sequelize.define('RoomAsset', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    room_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
    category: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'other' },
    serial_no: DataTypes.STRING(80),
    warranty_until: DataTypes.DATEONLY,
    notes: DataTypes.STRING(500),
  }, { tableName: 'room_assets' });
  RoomAsset.associate = (models) => {
    RoomAsset.belongsTo(models.Room, { foreignKey: 'room_id', as: 'room' });
  };
  return RoomAsset;
};
