const fs = require('fs');
const { Op } = require('sequelize');
const { error, success } = require('../utils/response');

exports.getAll = async (req, res, next) => {
  const { liveHostelsFor, listPlain } = require('../services/liveScope');
  const { paginated } = require('../utils/response');
  const scope = await liveHostelsFor(req);
  if (scope) {
    const listed = await listPlain(scope, req.query, 'expenses', ['description', 'vendor']);
    return paginated(res, listed.rows, listed);
  }
  const { listAcross, pageRows } = require('../helpers/deskDb');
  const { buildSearchWhere } = require('../utils/pagination');
  const listed = await listAcross(req, 'Expense', (ctx) => {
    const where = {};
    if (req.query.category) where.category = req.query.category;
    if (req.query.search) Object.assign(where, buildSearchWhere(req.query.search, ['description', 'vendor']));
    return {
      where,
      include: [{ model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false }],
      order: [['expense_date', 'DESC']],
    };
  });
  const page = pageRows(listed, req.query);
  return paginated(res, page.rows, page);
};

const findExpense = async (req) => (await require('../helpers/deskDb').findOne(req, 'Expense', req.params.id))?.row || null;

exports.getById = async (req, res, next) => {
  try {
    const expense = await findExpense(req);
    return expense ? success(res, expense) : error(res, 'Expense not found', 404);
  } catch (err) { return next(err); }
};

exports.remove = async (req, res, next) => {
  try {
    const expense = await findExpense(req);
    if (!expense) return error(res, 'Expense not found', 404);
    await expense.destroy();
    return success(res, null, 'Deleted successfully');
  } catch (err) { return next(err); }
};

exports.create = async (req, res, next) => {
  try {
    const data = {
      ...req.body,
      created_by: req.user.id,
      bill_path: req.file ? `/uploads/expenses/${req.file.filename}` : null,
    };
    const desk = await require('../helpers/deskDb').modelsForHostel(data.hostel_id);
    const expense = await desk.models.Expense.create(data);
    await desk.models.FinanceTransaction.create({
      hostel_id: expense.hostel_id,
      type: 'expense',
      category: expense.category,
      amount: expense.amount,
      reference_id: expense.id,
      reference_type: 'expense',
      transaction_date: expense.expense_date,
      description: expense.description,
      created_by: req.user.id,
    });
    const { created } = require('../utils/response');
    return created(res, expense);
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const found = await require('../helpers/deskDb').findOne(req, 'Expense', req.params.id);
    if (!found) return error(res, 'Expense not found', 404);
    const changes = { ...req.body };
    // A PG with its own database keeps its own expenses. They cannot move to another PG.
    if (found.ctx.isolated) delete changes.hostel_id;
    await found.row.update(changes);
    return success(res, found.row, 'Updated successfully');
  } catch (err) { return next(err); }
};

exports.scanBill = async (req, res, next) => {
  try {
    if (!req.file) return error(res, 'Bill file is required', 422);
    const buf = fs.readFileSync(req.file.path);
    const parsed = require('../services/billScan').scanBuffer(buf);
    return success(res, {
      ...parsed,
      bill_path: `/uploads/expenses/${req.file.filename}`,
    });
  } catch (err) { next(err); }
};

exports.upsertBudget = async (req, res, next) => {
  try {
    const { ExpenseBudget } = require('../models');
    const hostelId = Number(req.body.hostel_id);
    const category = String(req.body.category || '').trim();
    const month = String(req.body.month_year || '').trim();
    const cap = Number(req.body.cap_amount);
    if (!hostelId || !category || !/^\d{4}-\d{2}$/.test(month) || !(cap >= 0)) {
      return error(res, 'hostel_id, category, month_year, and cap_amount are required', 422);
    }
    const [row] = await ExpenseBudget.findOrCreate({
      where: { hostel_id: hostelId, category, month_year: month },
      defaults: { cap_amount: cap },
    });
    if (Number(row.cap_amount) !== cap) await row.update({ cap_amount: cap });
    return success(res, row, 'Budget saved');
  } catch (err) { next(err); }
};

exports.budgetStatus = async (req, res, next) => {
  try {
    const { ExpenseBudget } = require('../models');
    const hostelId = Number(req.query.hostelId);
    const month = String(req.query.month || require('dayjs')().format('YYYY-MM'));
    if (!hostelId) return error(res, 'hostelId is required', 422);
    const caps = await ExpenseBudget.findAll({ where: { hostel_id: hostelId, month_year: month } });
    const start = `${month}-01`;
    const end = require('dayjs')(`${month}-01`).endOf('month').format('YYYY-MM-DD');
    const spentRows = await (await require('../helpers/deskDb').modelsForHostel(hostelId)).models.Expense.findAll({
      where: {
        hostel_id: hostelId,
        expense_date: { [Op.between]: [start, end] },
        status: { [Op.ne]: 'rejected' },
      },
      attributes: ['category', 'amount'],
    });
    const spent = {};
    spentRows.forEach((row) => {
      spent[row.category] = (spent[row.category] || 0) + Number(row.amount);
    });
    const items = caps.map((cap) => {
      const used = Math.round((spent[cap.category] || 0) * 100) / 100;
      const limit = Number(cap.cap_amount);
      return {
        category: cap.category,
        cap: limit,
        spent: used,
        alert: limit > 0 && used >= limit * 0.8,
      };
    });
    return success(res, { month, items });
  } catch (err) { next(err); }
};
