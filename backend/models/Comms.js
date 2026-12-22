/** BIC-080 through BIC-084. */
module.exports = (sequelize, DataTypes) => {
  const opt = { paranoid: false, createdAt: 'created_at', updatedAt: false };

  const WhatsappMessage = sequelize.define('WhatsappMessage', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    template: { type: DataTypes.STRING(40), allowNull: false },
    status: { type: DataTypes.ENUM('skipped', 'queued'), allowNull: false },
    wa_link: DataTypes.STRING(500),
  }, { tableName: 'whatsapp_messages', ...opt });

  const ChatThread = sequelize.define('ChatThread', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    seeker_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: DataTypes.ENUM('open', 'closed'), allowNull: false, defaultValue: 'open' },
  }, { tableName: 'chat_threads', ...opt });

  const ChatMessage = sequelize.define('ChatMessage', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    thread_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    sender_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    body: { type: DataTypes.STRING(1000), allowNull: false },
  }, { tableName: 'chat_messages', ...opt });

  const DeviceToken = sequelize.define('DeviceToken', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    token: { type: DataTypes.STRING(255), allowNull: false },
    platform: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'web' },
  }, { tableName: 'device_tokens', ...opt });

  const NoticeRead = sequelize.define('NoticeRead', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    notice_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
  }, { tableName: 'notice_reads', ...opt });

  const CommunityPost = sequelize.define('CommunityPost', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.ENUM('lost', 'cab'), allowNull: false },
    body: { type: DataTypes.STRING(500), allowNull: false },
    hidden: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    reported: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, { tableName: 'community_posts', ...opt });

  return { WhatsappMessage, ChatThread, ChatMessage, DeviceToken, NoticeRead, CommunityPost };
};
