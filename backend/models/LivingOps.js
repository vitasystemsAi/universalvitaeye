/**
 * BIC-067–074, BIC-076, BIC-077 tables. One file so the loader stays a single require.
 */
module.exports = (sequelize, DataTypes) => {
  const opt = { paranoid: false, createdAt: 'created_at', updatedAt: false };

  const ChecklistRun = sequelize.define('ChecklistRun', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    room_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.ENUM('daily', 'weekly'), allowNull: false, defaultValue: 'daily' },
    run_date: { type: DataTypes.DATEONLY, allowNull: false },
    items: { type: DataTypes.JSON, allowNull: false },
    photo_path: DataTypes.STRING(255),
    done_by: DataTypes.INTEGER.UNSIGNED,
  }, { tableName: 'checklist_runs', ...opt });

  const DutyRoster = sequelize.define('DutyRoster', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    staff_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    shift: { type: DataTypes.ENUM('morning', 'night'), allowNull: false },
    on_date: { type: DataTypes.DATEONLY, allowNull: false },
    note: DataTypes.STRING(500),
  }, { tableName: 'duty_rosters', ...opt });

  const HandoverNote = sequelize.define('HandoverNote', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    shift: { type: DataTypes.ENUM('morning', 'night'), allowNull: false },
    note: { type: DataTypes.STRING(500), allowNull: false },
    created_by: DataTypes.INTEGER.UNSIGNED,
  }, { tableName: 'handover_notes', ...opt });

  const MessMenu = sequelize.define('MessMenu', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    week_start: { type: DataTypes.DATEONLY, allowNull: false },
    day_of_week: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
    meal: { type: DataTypes.ENUM('breakfast', 'lunch', 'dinner'), allowNull: false },
    title: { type: DataTypes.STRING(160), allowNull: false },
  }, { tableName: 'mess_menus', ...opt });

  const MealSkip = sequelize.define('MealSkip', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    skip_date: { type: DataTypes.DATEONLY, allowNull: false },
    meal: { type: DataTypes.ENUM('breakfast', 'lunch', 'dinner'), allowNull: false },
  }, { tableName: 'meal_skips', ...opt });

  const MeterReading = sequelize.define('MeterReading', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    room_id: DataTypes.INTEGER.UNSIGNED,
    reading_date: { type: DataTypes.DATEONLY, allowNull: false },
    previous_units: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    current_units: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    rate: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    confirmed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, { tableName: 'meter_readings', ...opt });

  const WaterLog = sequelize.define('WaterLog', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.ENUM('tanker', 'borewell'), allowNull: false },
    quantity: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
    cost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    logged_on: { type: DataTypes.DATEONLY, allowNull: false },
    note: DataTypes.STRING(255),
    expense_id: DataTypes.INTEGER.UNSIGNED,
  }, { tableName: 'water_logs', ...opt });

  const LaundryBundle = sequelize.define('LaundryBundle', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    given_on: { type: DataTypes.DATEONLY, allowNull: false },
    returned_on: DataTypes.DATEONLY,
    item_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    extra_charge: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  }, { tableName: 'laundry_bundles', ...opt });

  const MoveInspection = sequelize.define('MoveInspection', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    kind: { type: DataTypes.ENUM('in', 'out'), allowNull: false },
    photos: { type: DataTypes.JSON, allowNull: false },
    damage_amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    signed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, { tableName: 'move_inspections', ...opt });

  const NoticeRequest = sequelize.define('NoticeRequest', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    tenant_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    status: { type: DataTypes.ENUM('pending', 'approved', 'rejected'), allowNull: false, defaultValue: 'pending' },
    last_day: DataTypes.DATEONLY,
    outstanding: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    deposit_credit: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
    final_due: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
  }, { tableName: 'notice_requests', ...opt });

  return {
    ChecklistRun, DutyRoster, HandoverNote, MessMenu, MealSkip,
    MeterReading, WaterLog, LaundryBundle, MoveInspection, NoticeRequest,
  };
};
