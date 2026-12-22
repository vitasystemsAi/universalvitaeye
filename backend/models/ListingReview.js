module.exports = (sequelize, DataTypes) => {
  const ListingReview = sequelize.define('ListingReview', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    booking_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, unique: true },
    author_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    rating: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
    body: DataTypes.TEXT,
    owner_reply: DataTypes.TEXT,
    owner_replied_at: DataTypes.DATE,
    owner_replied_by: DataTypes.INTEGER.UNSIGNED,
    is_hidden: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    hidden_by: DataTypes.INTEGER.UNSIGNED,
    hidden_at: DataTypes.DATE,
    hide_reason: DataTypes.STRING(500),
  }, {
    tableName: 'listing_reviews',
    indexes: [
      { name: 'uk_listing_reviews_booking', unique: true, fields: ['booking_id'] },
      { name: 'idx_listing_reviews_hostel', fields: ['hostel_id', 'is_hidden', 'created_at'] },
    ],
  });

  ListingReview.associate = (models) => {
    ListingReview.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
    ListingReview.belongsTo(models.Booking, { foreignKey: 'booking_id', as: 'booking' });
    ListingReview.belongsTo(models.User, { foreignKey: 'author_user_id', as: 'author' });
  };

  return ListingReview;
};
