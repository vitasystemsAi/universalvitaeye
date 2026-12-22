module.exports = (sequelize, DataTypes) => {
  const ListingReport = sequelize.define('ListingReport', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    reporter_user_id: DataTypes.INTEGER.UNSIGNED,
    reason: {
      type: DataTypes.ENUM('misleading_photos', 'closed_pg', 'unsafe', 'duplicate', 'other'),
      allowNull: false,
    },
    details: DataTypes.TEXT,
    status: {
      type: DataTypes.ENUM('open', 'reviewing', 'resolved', 'dismissed'),
      allowNull: false,
      defaultValue: 'open',
    },
    resolved_by: DataTypes.INTEGER.UNSIGNED,
    resolved_at: DataTypes.DATE,
    resolution_note: DataTypes.STRING(500),
  }, {
    tableName: 'listing_reports',
    indexes: [
      { name: 'idx_listing_reports_hostel', fields: ['hostel_id', 'status'] },
      { name: 'idx_listing_reports_status', fields: ['status', 'created_at'] },
    ],
  });

  ListingReport.associate = (models) => {
    ListingReport.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
  };

  return ListingReport;
};
