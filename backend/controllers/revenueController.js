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
  } catch (err) {
    next(err);
  }
};
