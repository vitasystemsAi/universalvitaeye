module.exports = (sequelize, DataTypes) => {
  const RentAgreement = sequelize.define('RentAgreement', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
    booking_id: DataTypes.INTEGER.UNSIGNED,
    tenant_id: DataTypes.INTEGER.UNSIGNED,
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    seeker_user_id: DataTypes.INTEGER.UNSIGNED,
    status: {
      type: DataTypes.ENUM('draft', 'pending_sign', 'signed', 'failed', 'cancelled'),
      allowNull: false,
      defaultValue: 'draft',
    },
    provider: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'mock' },
    provider_envelope_id: DataTypes.STRING(128),
    template_html: DataTypes.TEXT('medium'),
    unsigned_pdf_path: DataTypes.STRING(500),
    signed_pdf_path: DataTypes.STRING(500),
    signed_at: DataTypes.DATE,
    fail_reason: DataTypes.STRING(500),
    created_by: DataTypes.INTEGER.UNSIGNED,
  }, {
    tableName: 'rent_agreements',
  });

  RentAgreement.associate = (models) => {
    RentAgreement.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
    RentAgreement.belongsTo(models.Booking, { foreignKey: 'booking_id', as: 'booking' });
    RentAgreement.belongsTo(models.User, { foreignKey: 'seeker_user_id', as: 'seeker' });
  };

  return RentAgreement;
};
