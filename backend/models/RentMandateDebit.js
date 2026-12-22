module.exports = (sequelize, DataTypes) => {
  const RentMandateDebit = sequelize.define('RentMandateDebit', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    rent_payment_id: DataTypes.INTEGER.UNSIGNED,
    mandate_id: { type: DataTypes.STRING(64), allowNull: false },
    amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    status: {
      type: DataTypes.ENUM('notified', 'scheduled', 'success', 'failed', 'skipped'),
      allowNull: false,
      defaultValue: 'scheduled',
    },
    attempt: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    provider: DataTypes.STRING(32),
    gateway_payment_id: DataTypes.STRING(64),
    error_message: DataTypes.STRING(500),
    notified_at: DataTypes.DATE,
    processed_at: DataTypes.DATE,
  }, {
    tableName: 'rent_mandate_debits',
    paranoid: false,
  });

  RentMandateDebit.associate = (models) => {
    RentMandateDebit.belongsTo(models.Tenant, { foreignKey: 'tenant_id', as: 'tenant' });
    RentMandateDebit.belongsTo(models.RentPayment, { foreignKey: 'rent_payment_id', as: 'invoice' });
  };

  return RentMandateDebit;
};
