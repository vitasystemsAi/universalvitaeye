module.exports = (sequelize, DataTypes) => {
  const Tenant = sequelize.define('Tenant', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, unique: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    room_id: DataTypes.INTEGER.UNSIGNED,
    bed_id: DataTypes.INTEGER.UNSIGNED,
    employee_id: DataTypes.STRING(50),
    bio_id: DataTypes.INTEGER.UNSIGNED,
    full_name: DataTypes.STRING(255),
    photo: DataTypes.STRING(500),
    date_of_birth: DataTypes.DATEONLY,
    gender: { type: DataTypes.ENUM('male', 'female', 'other'), allowNull: true },
    blood_group: DataTypes.STRING(10),
    nationality: { type: DataTypes.STRING(100), defaultValue: 'Indian' },
    marital_status: {
      type: DataTypes.ENUM('single', 'married', 'divorced', 'widowed', 'other'),
      allowNull: true,
    },
    alternate_phone: DataTypes.STRING(20),
    permanent_address: DataTypes.TEXT,
    current_address: DataTypes.TEXT,
    same_as_permanent: { type: DataTypes.BOOLEAN, defaultValue: true },
    aadhar: DataTypes.STRING(20),
    pan: DataTypes.STRING(20),
    passport: DataTypes.STRING(20),
    driving_license: DataTypes.STRING(20),
    voter_id: DataTypes.STRING(30),
    emergency_contact_name: DataTypes.STRING(100),
    emergency_contact_phone: DataTypes.STRING(20),
    emergency_contact_relation: DataTypes.STRING(50),
    emergency_contact_alternate: DataTypes.STRING(20),
    emergency_contact_address: DataTypes.TEXT,
    guardian_name: DataTypes.STRING(100),
    guardian_phone: DataTypes.STRING(20),
    guardian_email: DataTypes.STRING(255),
    guardian_occupation: DataTypes.STRING(100),
    guardian_address: DataTypes.TEXT,
    is_student: { type: DataTypes.BOOLEAN, defaultValue: false },
    company: DataTypes.STRING(255),
    college: DataTypes.STRING(255),
    medical_conditions: DataTypes.TEXT,
    address: DataTypes.TEXT,
    city: DataTypes.STRING(100),
    state: DataTypes.STRING(100),
    pincode: DataTypes.STRING(10),
    move_in_date: DataTypes.DATEONLY,
    move_out_date: DataTypes.DATEONLY,
    deposit_amount: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0 },
    deposit_balance: DataTypes.DECIMAL(10, 2),
    advance_amount: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0 },
    monthly_rent: { type: DataTypes.DECIMAL(10, 2), defaultValue: 0 },
    rent_due_day: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
    next_rent_due_date: { type: DataTypes.DATEONLY, allowNull: true },
    rent_mandate_id: DataTypes.STRING(64),
    rent_mandate_status: {
      type: DataTypes.ENUM('none', 'pending', 'active', 'paused', 'revoked', 'failed'),
      allowNull: false,
      defaultValue: 'none',
    },
    rent_mandate_max_amount: DataTypes.DECIMAL(10, 2),
    rent_mandate_provider: DataTypes.STRING(32),
    rent_mandate_consent_at: DataTypes.DATE,
    rent_mandate_next_debit_at: DataTypes.DATEONLY,
    rent_mandate_last_debit_at: DataTypes.DATE,
    rent_mandate_fail_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
    status: { type: DataTypes.ENUM('active', 'inactive', 'moved_out', 'pending'), defaultValue: 'pending' },
  }, { tableName: 'tenants' });

  Tenant.associate = (models) => {
    const link = (target, fn) => {
      if (!target) return;
      try {
        fn();
      } catch (err) {
        if (!/alias|already associated/i.test(String(err.message))) throw err;
      }
    };
    link(models.User, () => Tenant.belongsTo(models.User, { foreignKey: 'user_id', as: 'user' }));
    link(models.Hostel, () => Tenant.belongsTo(models.Hostel, { foreignKey: 'hostel_id', as: 'hostel' }));
    link(models.Room, () => Tenant.belongsTo(models.Room, { foreignKey: 'room_id', as: 'room' }));
    link(models.Bed, () => Tenant.belongsTo(models.Bed, { foreignKey: 'bed_id', as: 'bed' }));
    link(models.TenantDocument, () => Tenant.hasMany(models.TenantDocument, { foreignKey: 'tenant_id', as: 'documents' }));
    link(models.RentPayment, () => Tenant.hasMany(models.RentPayment, { foreignKey: 'tenant_id', as: 'rentPayments' }));
    link(models.Visitor, () => Tenant.hasMany(models.Visitor, { foreignKey: 'tenant_id', as: 'visitors' }));
    link(models.Complaint, () => Tenant.hasMany(models.Complaint, { foreignKey: 'tenant_id', as: 'complaints' }));
    link(models.BedAssignment, () => Tenant.hasMany(models.BedAssignment, { foreignKey: 'tenant_id', as: 'bedAssignments' }));
  };

  return Tenant;
};
