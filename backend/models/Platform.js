/** BIC-098 hashes, BIC-099 referrals, BIC-096 pages, BIC-109 requests, BIC-114 tickets. */
module.exports = (sequelize, DataTypes) => {
  const opt = { paranoid: false, createdAt: 'created_at', updatedAt: false };

  const MediaHash = sequelize.define('MediaHash', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    sha256: { type: DataTypes.STRING(64), allowNull: false },
  }, { tableName: 'media_hashes', ...opt });

  const ReferralCode = sequelize.define('ReferralCode', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    code: { type: DataTypes.STRING(16), allowNull: false, unique: true },
  }, { tableName: 'referral_codes', ...opt });

  const ReferralCredit = sequelize.define('ReferralCredit', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    source_user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  }, { tableName: 'referral_credits', ...opt });

  const CmsPage = sequelize.define('CmsPage', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
    title: { type: DataTypes.STRING(160), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
    published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, { tableName: 'cms_pages', ...opt });

  const DataRequest = sequelize.define('DataRequest', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.ENUM('export', 'delete'), allowNull: false },
    status: { type: DataTypes.ENUM('open', 'done'), allowNull: false, defaultValue: 'open' },
  }, { tableName: 'data_requests', ...opt });

  const SupportTicket = sequelize.define('SupportTicket', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    subject: { type: DataTypes.STRING(160), allowNull: false },
    body: { type: DataTypes.STRING(2000), allowNull: false },
    status: { type: DataTypes.ENUM('open', 'answered'), allowNull: false, defaultValue: 'open' },
    reply: DataTypes.STRING(2000),
  }, { tableName: 'support_tickets', ...opt });

  return { MediaHash, ReferralCode, ReferralCredit, CmsPage, DataRequest, SupportTicket };
};
