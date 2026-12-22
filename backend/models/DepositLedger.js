module.exports = (sequelize, DataTypes) => {
  const DepositLedger = sequelize.define('DepositLedger', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.ENUM('collect', 'deduct', 'refund', 'forfeit'), allowNull: false },
    amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    method: {
      type: DataTypes.ENUM('cash', 'upi', 'bank', 'adjustment'),
      allowNull: false,
      defaultValue: 'cash',
    },
    note: DataTypes.STRING(500),
    created_by: DataTypes.INTEGER.UNSIGNED,
  }, { tableName: 'deposit_ledger', paranoid: false });

  DepositLedger.associate = (models) => {
    DepositLedger.belongsTo(models.Tenant, { foreignKey: 'tenant_id', as: 'tenant' });
  };
  return DepositLedger;
};
