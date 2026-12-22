module.exports = (sequelize, DataTypes) => {
  const OwnerPayout = sequelize.define('OwnerPayout', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    period_start: { type: DataTypes.DATEONLY, allowNull: false },
    period_end: { type: DataTypes.DATEONLY, allowNull: false },
    collected: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    refunds: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    tds_percent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    tds_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    net_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    status: { type: DataTypes.ENUM('exported'), allowNull: false, defaultValue: 'exported' },
  }, {
    tableName: 'owner_payouts',
    paranoid: false,
    createdAt: 'created_at',
    updatedAt: false,
    indexes: [{ unique: true, fields: ['hostel_id', 'period_start', 'period_end'] }],
  });
  return OwnerPayout;
};
