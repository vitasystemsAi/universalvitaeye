module.exports = (sequelize, DataTypes) => {
  const RentPaymentLine = sequelize.define('RentPaymentLine', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    rent_payment_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    category: {
      type: DataTypes.ENUM('rent', 'food', 'electricity', 'wifi', 'other'),
      allowNull: false,
      defaultValue: 'rent',
    },
    label: { type: DataTypes.STRING(120), allowNull: false },
    amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  }, { tableName: 'rent_payment_lines' });

  RentPaymentLine.associate = (models) => {
    RentPaymentLine.belongsTo(models.RentPayment, { foreignKey: 'rent_payment_id', as: 'invoice' });
  };

  return RentPaymentLine;
};
