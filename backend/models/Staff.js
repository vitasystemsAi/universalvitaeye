module.exports = (sequelize, DataTypes) => {
  const Staff = sequelize.define('Staff', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, unique: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    first_name: { type: DataTypes.STRING(100), allowNull: true },
    last_name: { type: DataTypes.STRING(100), allowNull: true },
    phone: { type: DataTypes.STRING(20), allowNull: true },
    email: { type: DataTypes.STRING(255), allowNull: true },
    allowed_pages: { type: DataTypes.JSON, allowNull: true },
    staff_role: { type: DataTypes.ENUM('reception', 'cleaner', 'security', 'cook', 'maintenance', 'other'), allowNull: false },
    employee_id: DataTypes.STRING(50),
    bio_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    extra_bio_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    designation: { type: DataTypes.STRING(80), allowNull: true },
    salary: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0 },
    join_date: DataTypes.DATEONLY,
    address: DataTypes.TEXT,
    emergency_contact: DataTypes.STRING(20),
    status: { type: DataTypes.ENUM('active', 'inactive', 'terminated'), defaultValue: 'active' },
  }, { tableName: 'staff' });

  Staff.associate = (models) => {
    if (models.User) Staff.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' });
    Staff.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' });
    Staff.hasMany(models.StaffAttendance, { foreignKey: 'staff_id', as: 'attendance' });
    Staff.hasMany(models.StaffLeave, { foreignKey: 'staff_id', as: 'leaves' });
  };

  return Staff;
};
