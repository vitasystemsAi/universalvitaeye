module.exports = (sequelize, DataTypes) => {
  const CouponCode = sequelize.define('CouponCode', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: DataTypes.INTEGER.UNSIGNED,
    code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
    kind: { type: DataTypes.ENUM('percent', 'flat'), allowNull: false, defaultValue: 'flat' },
    value: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    max_uses: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    used_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, { tableName: 'coupon_codes', paranoid: false });
  return CouponCode;
};
