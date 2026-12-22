module.exports = (sequelize, DataTypes) => {
  const CouponRedemption = sequelize.define('CouponRedemption', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    coupon_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    rent_payment_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  }, { tableName: 'coupon_redemptions', updatedAt: false, paranoid: false });
  return CouponRedemption;
};
