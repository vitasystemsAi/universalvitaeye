module.exports = (sequelize, DataTypes) => {
  const SeekerKyc = sequelize.define('SeekerKyc', {
    user_id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true },
    id_type: {
      type: DataTypes.ENUM('aadhar', 'pan', 'passport', 'driving_license', 'voter_id'),
      allowNull: false,
    },
    id_number_cipher: { type: DataTypes.TEXT, allowNull: false },
    photo_path: { type: DataTypes.STRING(500), allowNull: false },
    id_doc_path: DataTypes.STRING(500),
    emergency_contact_name: { type: DataTypes.STRING(100), allowNull: false },
    emergency_contact_phone: { type: DataTypes.STRING(20), allowNull: false },
    emergency_contact_relation: { type: DataTypes.STRING(50), allowNull: false },
    status: {
      type: DataTypes.ENUM('none', 'submitted', 'verified', 'rejected'),
      allowNull: false,
      defaultValue: 'none',
    },
    reject_reason: DataTypes.TEXT,
    submitted_at: DataTypes.DATE,
    verified_at: DataTypes.DATE,
    verified_by: DataTypes.INTEGER.UNSIGNED,
  }, {
    tableName: 'seeker_kyc',
    defaultScope: {
      attributes: { exclude: ['id_number_cipher'] },
    },
  });

  SeekerKyc.associate = (models) => {
    SeekerKyc.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
  };

  return SeekerKyc;
};
