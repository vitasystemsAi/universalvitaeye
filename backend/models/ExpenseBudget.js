module.exports = (sequelize, DataTypes) => {
  const ExpenseBudget = sequelize.define('ExpenseBudget', {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    hostel_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
    category: { type: DataTypes.STRING(40), allowNull: false },
    month_year: { type: DataTypes.STRING(7), allowNull: false },
    cap_amount: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
  }, { tableName: 'expense_budgets', paranoid: false });
  return ExpenseBudget;
};
