/** BIC-037 roommate preferences. Opt-in. */
module.exports = (sequelize, DataTypes) => {
  const RoommateProfile = sequelize.define('RoommateProfile', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, unique: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    shift: { type: DataTypes.ENUM('day', 'night', 'any'), allowNull: false, defaultValue: 'any' },
    food: { type: DataTypes.ENUM('veg', 'egg', 'nonveg', 'any'), allowNull: false, defaultValue: 'any' },
    cleanliness: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 3 },
    guests: { type: DataTypes.ENUM('rare', 'sometimes', 'often'), allowNull: false, defaultValue: 'sometimes' },
    student: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    opt_in: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  }, { tableName: 'roommate_profiles', paranoid: false, createdAt: 'created_at', updatedAt: false });

  return { RoommateProfile };
};
