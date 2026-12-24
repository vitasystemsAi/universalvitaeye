module.exports = (sequelize, DataTypes) => {
  const ApplicationLog = sequelize.define('ApplicationLog', {
    id: {
      type: DataTypes.BIGINT.UNSIGNED,
      primaryKey: true,
      autoIncrement: true,
    },
    level: {
      type: DataTypes.ENUM('fatal', 'error', 'warn', 'info'),
      allowNull: false,
      defaultValue: 'error',
    },
    source: {
      type: DataTypes.ENUM('backend', 'frontend'),
      allowNull: false,
      defaultValue: 'backend',
    },
    method: {
      type: DataTypes.STRING(12),
      allowNull: true,
    },
    url: {
      type: DataTypes.STRING(500),
      allowNull: true,
    },
    status_code: {
      type: DataTypes.SMALLINT.UNSIGNED,
      allowNull: true,
    },
    error_name: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    message: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    stack: {
      type: DataTypes.TEXT('long'),
      allowNull: true,
    },
    request_payload: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    user_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    },
    user_email: {
      type: DataTypes.STRING(160),
      allowNull: true,
    },
    user_role: {
      type: DataTypes.STRING(32),
      allowNull: true,
    },
    hostel_id: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    },
    ip_address: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    user_agent: {
      type: DataTypes.STRING(300),
      allowNull: true,
    },
    metadata: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    resolved: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    resolved_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    resolved_by: {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    },
  }, {
    tableName: 'application_logs',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    paranoid: false,
    indexes: [
      { name: 'idx_app_logs_created_at', fields: ['created_at'] },
      { name: 'idx_app_logs_level', fields: ['level'] },
      { name: 'idx_app_logs_source', fields: ['source'] },
      { name: 'idx_app_logs_status_code', fields: ['status_code'] },
      { name: 'idx_app_logs_resolved', fields: ['resolved'] },
      { name: 'idx_app_logs_user_id', fields: ['user_id'] },
      { name: 'idx_app_logs_hostel_id', fields: ['hostel_id'] },
    ],
  });

  return ApplicationLog;
};
