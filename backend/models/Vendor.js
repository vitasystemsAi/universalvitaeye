module.exports = (sequelize, DataTypes) => {
  const Vendor = sequelize.define('Vendor', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    name: { type: DataTypes.STRING(160), allowNull: false },
    trade: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'other' },
    phone: DataTypes.STRING(20),
    rate_note: DataTypes.STRING(255),
    gstin: DataTypes.STRING(15),
  }, { tableName: 'vendors' });
  Vendor.associate = (models) => {
    Vendor.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
  };
  return Vendor;
};
