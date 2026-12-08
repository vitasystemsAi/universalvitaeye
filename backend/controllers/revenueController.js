const { Op, fn, col } = require('sequelize');
const dayjs = require('dayjs');
const { RentPayment, Tenant, Hostel, Room, User, FinanceTransaction, Expense } = require('../models');
const { success, error } = require('../utils/response');
const { getPagination, getSort } = require('../utils/pagination');

/**
 * Revenue from collected tenant rent payments + expenses for net revenue.
 */
exports.getRevenue = async (req, res, next) => {
  try {
    const { liveHostelsFor, listRent, listPlain } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const { page, limit } = getPagination(req.query);
      const rent = await listRent(scope, { ...req.query, page: 1, limit: 1000 });
      const expenses = await listPlain(scope, { ...req.query, page: 1, limit: 1000 }, 'expenses', []);
      const paid = rent.rows.filter((row) => Number(row.paid_amount) > 0 && ['paid', 'partial'].includes(row.status));
      const today = dayjs().format('YYYY-MM-DD');
      const month = dayjs().format('YYYY-MM');
      const sum = (rows) => rows.reduce((total, row) => total + (Number(row.paid_amount) || 0), 0);
      const totalIncome = sum(paid);
      const thisMonthRevenue = sum(paid.filter((row) => String(row.paid_date || '').slice(0, 7) === month));
      const todayRevenue = sum(paid.filter((row) => String(row.paid_date || '').slice(0, 10) === today));
      const totalExpenditure = expenses.rows.reduce((total, row) => total + (Number(row.amount) || 0), 0);
      const offset = (page - 1) * limit;
      return success(res, {
        items: paid.slice(offset, offset + limit),
        pagination: { page, limit, total: paid.length, totalPages: Math.ceil(paid.length / limit) || 0 },
        summary: {
          totalIncome,
          totalExpenditure,
          netRevenue: totalIncome - totalExpenditure,
          totalRevenue: totalIncome,
          thisMonthRevenue,
          todayRevenue,
          paidInvoices: paid.filter((row) => row.status === 'paid').length,
          partialInvoices: paid.filter((row) => row.status === 'partial').length,
          bookingRefunds: 0,
        },
        monthly: [],
        ledger: [],
      });
    }

    const { page, limit, offset } = getPagination(req.query);
    let where = {
      paid_amount: { [Op.gt]: 0 },
      status: { [Op.in]: ['paid', 'partial'] },
    };

    let hostelScope = null;

    if (req.query.hostelId) where.hostel_id = Number(req.query.hostelId);
    if (req.query.monthYear) where.month_year = req.query.monthYear;

    if (req.query.date) {
      where.paid_date = req.query.date;
    } else if (req.query.startDate || req.query.endDate) {
      where.paid_date = {};
      if (req.query.startDate) where.paid_date[Op.gte] = req.query.startDate;
      if (req.query.endDate) where.paid_date[Op.lte] = req.query.endDate;
    }

    where = await require('../helpers/hostelAccess').applyHostelScope(req, where);

    const { listAcross } = require('../helpers/deskDb');
    const paid = await listAcross(req, 'RentPayment', (ctx) => ({
      where,
      include: [
        { model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name', 'phone'], required: false },
        { model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false },
        { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
      ],
      order: getSort(req.query, ['paid_date', 'updated_at', 'created_at']),
    }));
    const expenseRows = await listAcross(req, 'Expense', () => ({ where: req.query.hostelId ? { hostel_id: Number(req.query.hostelId) } : {} }));
    const today = dayjs().format('YYYY-MM-DD');
    const month = dayjs().format('YYYY-MM');
    const sum = (rows) => rows.reduce((total, row) => total + (Number(row.paid_amount) || 0), 0);
    const totalIncome = sum(paid);
    const thisMonthRevenue = sum(paid.filter((row) => String(row.paid_date || '').slice(0, 7) === month));
    const todayRevenue = sum(paid.filter((row) => String(row.paid_date || '').slice(0, 10) === today));
    const totalExpenditure = expenseRows.reduce((total, row) => total + (Number(row.amount) || 0), 0);
    const offset = (page - 1) * limit;
    return success(res, {
      items: paid.slice(offset, offset + limit),
      pagination: { page, limit, total: paid.length, totalPages: Math.ceil(paid.length / limit) || 0 },
      summary: {
        totalIncome,
        totalExpenditure,
        netRevenue: totalIncome - totalExpenditure,
        totalRevenue: totalIncome,
        thisMonthRevenue,
        todayRevenue,
        paidInvoices: paid.filter((row) => row.status === 'paid').length,
        partialInvoices: paid.filter((row) => row.status === 'partial').length,
        bookingRefunds: 0,
      },
      monthly: [],
      ledger: [],
    });

    const { count, rows } = await RentPayment.findAndCountAll({
      where,
      include: [
        { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name', 'email', 'phone'] }] },
        { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
        { model: Room, as: 'room', attributes: ['id', 'room_number'] },
      ],
      order: getSort(req.query, ['paid_date', 'updated_at', 'created_at']),
      limit,
      offset,
    });

    const today = dayjs().format('YYYY-MM-DD');
    const monthStart = dayjs().startOf('month').format('YYYY-MM-DD');
    const monthEnd = dayjs().endOf('month').format('YYYY-MM-DD');

    const sumPaid = async (extraWhere = {}) => {
      const [row] = await RentPayment.findAll({
        where: { ...where, ...extraWhere },
        attributes: [[fn('COALESCE', fn('SUM', col('paid_amount')), 0), 'total']],
        raw: true,
      });
      return parseFloat(row?.total || 0);
    };

    const totalIncome = await sumPaid();
    const thisMonthRevenue = await sumPaid({
      paid_date: { [Op.between]: [monthStart, monthEnd] },
    });
    const todayRevenue = await sumPaid({ paid_date: today });
    const paidInvoices = await RentPayment.count({ where: { ...where, status: 'paid' } });
    const partialInvoices = await RentPayment.count({ where: { ...where, status: 'partial' } });

    // Expenses / expenditure for same hostel + date scope
    const expenseWhere = {};
    if (hostelScope) expenseWhere.hostel_id = hostelScope;
    if (req.query.date) {
      expenseWhere.expense_date = req.query.date;
    } else if (req.query.startDate || req.query.endDate) {
      expenseWhere.expense_date = {};
      if (req.query.startDate) expenseWhere.expense_date[Op.gte] = req.query.startDate;
      if (req.query.endDate) expenseWhere.expense_date[Op.lte] = req.query.endDate;
    }

    let totalExpenditure = 0;
    try {
      const [expenseRow] = await Expense.findAll({
        where: expenseWhere,
        attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'total']],
        raw: true,
      });
      totalExpenditure = parseFloat(expenseRow?.total || 0);
    } catch {
      totalExpenditure = 0;
    }

    let bookingRefunds = 0;
    try {
      const refundWhere = { type: 'expense', category: 'booking_refund' };
      if (hostelScope) refundWhere.hostel_id = hostelScope;
      if (req.query.date) {
        refundWhere.transaction_date = req.query.date;
      } else if (req.query.startDate || req.query.endDate) {
        refundWhere.transaction_date = {};
        if (req.query.startDate) refundWhere.transaction_date[Op.gte] = req.query.startDate;
        if (req.query.endDate) refundWhere.transaction_date[Op.lte] = req.query.endDate;
      }
      const [refundRow] = await FinanceTransaction.findAll({
        where: refundWhere,
        attributes: [[fn('COALESCE', fn('SUM', col('amount')), 0), 'total']],
        raw: true,
      });
      bookingRefunds = parseFloat(refundRow?.total || 0);
    } catch {
      bookingRefunds = 0;
    }
    totalExpenditure += bookingRefunds;

    const netRevenue = totalIncome - totalExpenditure;

    const monthly = await RentPayment.findAll({
      where,
      attributes: [
        'month_year',
        [fn('COALESCE', fn('SUM', col('paid_amount')), 0), 'total'],
        [fn('COUNT', col('id')), 'count'],
      ],
      group: ['month_year'],
      order: [['month_year', 'ASC']],
      raw: true,
    });

    let ledger = [];
    try {
      const ledgerWhere = { type: 'income', category: 'rent' };
      if (where.hostel_id) ledgerWhere.hostel_id = where.hostel_id;
      if (req.query.startDate || req.query.endDate) {
        ledgerWhere.transaction_date = {};
        if (req.query.startDate) ledgerWhere.transaction_date[Op.gte] = req.query.startDate;
        if (req.query.endDate) ledgerWhere.transaction_date[Op.lte] = req.query.endDate;
      }
      ledger = await FinanceTransaction.findAll({
        where: ledgerWhere,
        include: [{ model: Hostel, as: 'hostel', attributes: ['id', 'name'] }],
        order: [['transaction_date', 'DESC'], ['id', 'DESC']],
        limit: 50,
      });
    } catch {
      ledger = [];
    }

    return success(res, {
      items: rows,
      pagination: {
        page,
        limit,
        total: count,
        totalPages: Math.ceil(count / limit) || 0,
      },
      summary: {
        totalIncome,
        totalExpenditure,
        netRevenue,
        totalRevenue: totalIncome,
        thisMonthRevenue,
        todayRevenue,
        paidInvoices,
        partialInvoices,
        bookingRefunds,
      },
      monthly: monthly.map((m) => ({
        month: m.month_year,
        total: parseFloat(m.total || 0),
        count: parseInt(m.count || 0, 10),
      })),
      ledger,
    });
  } catch (err) {
    next(err);
  }
};
