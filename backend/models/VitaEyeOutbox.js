module.exports = (sequelize, DataTypes) => {
  const VitaEyeOutbox = sequelize.define('VitaEyeOutbox', {
    id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
    event_id: { type: DataTypes.CHAR(36), allowNull: false, unique: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    event_type: { type: DataTypes.STRING(64), allowNull: false },
    payload: { type: DataTypes.JSON, allowNull: false },
    status: { type: DataTypes.ENUM('pending', 'delivered', 'failed'), allowNull: false, defaultValue: 'pending' },
    attempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    next_attempt_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    last_error: { type: DataTypes.STRING(500), allowNull: true },
    delivered_at: { type: DataTypes.DATE, allowNull: true },
  }, {
    tableName: 'vita_eye_outbox',
    paranoid: false,
    indexes: [
      { fields: ['status', 'next_attempt_at'] },
      { fields: ['hostel_id'] },
    ],
  });

  return VitaEyeOutbox;
};
