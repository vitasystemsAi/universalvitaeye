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
    const { listAcross } = require('../helpers/deskDb');

    let rentWhere = {
      paid_amount: { [Op.gt]: 0 },
      status: { [Op.in]: ['paid', 'partial'] },
    };
    if (req.query.hostelId) rentWhere.hostel_id = Number(req.query.hostelId);
    if (req.query.monthYear) rentWhere.month_year = req.query.monthYear;
    if (req.query.date) {
      rentWhere.paid_date = req.query.date;
    } else if (req.query.startDate || req.query.endDate) {
      rentWhere.paid_date = {};
      if (req.query.startDate) rentWhere.paid_date[Op.gte] = req.query.startDate;
      if (req.query.endDate) rentWhere.paid_date[Op.lte] = req.query.endDate;
    }
    rentWhere = await require('../helpers/hostelAccess').applyHostelScope(req, rentWhere);
    const hostelScope = rentWhere.hostel_id || null;

    const allPaid = await listAcross(req, 'RentPayment', (ctx) => ({
      where: rentWhere,
      include: [
        ctx.models.Tenant ? { model: ctx.models.Tenant, as: 'tenant', required: false } : null,
        ctx.models.Hostel ? { model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false } : null,
        ctx.models.Room ? { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false } : null,
      ].filter(Boolean),
      order: getSort(req.query, ['paid_date', 'updated_at', 'created_at']),
    }));
    allPaid.sort((a, b) => String(b.paid_date || b.updated_at || '').localeCompare(String(a.paid_date || a.updated_at || '')));

    const count = allPaid.length;
    const rows = allPaid.slice(offset, offset + limit);

    const today = dayjs().format('YYYY-MM-DD');
    const monthStart = dayjs().startOf('month').format('YYYY-MM-DD');
    const monthEnd = dayjs().endOf('month').format('YYYY-MM-DD');

    const sumPaidRows = (list) => list.reduce((total, r) => total + (parseFloat(r.paid_amount) || 0), 0);
    const totalIncome = sumPaidRows(allPaid);
    const thisMonthRevenue = sumPaidRows(allPaid.filter((r) => {
      const d = String(r.paid_date || '').slice(0, 10);
      return d >= monthStart && d <= monthEnd;
    }));
    const todayRevenue = sumPaidRows(allPaid.filter((r) => String(r.paid_date || '').slice(0, 10) === today));
    const paidInvoices = allPaid.filter((r) => r.status === 'paid').length;
    const partialInvoices = allPaid.filter((r) => r.status === 'partial').length;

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
      const expenseRows = await listAcross(req, 'Expense', () => ({ where: expenseWhere }));
      totalExpenditure = expenseRows.reduce((total, r) => total + (parseFloat(r.amount) || 0), 0);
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
      const refundRows = await listAcross(req, 'FinanceTransaction', () => ({ where: refundWhere }));
      bookingRefunds = refundRows.reduce((total, r) => total + (parseFloat(r.amount) || 0), 0);
    } catch {
      bookingRefunds = 0;
    }
    totalExpenditure += bookingRefunds;

    const netRevenue = totalIncome - totalExpenditure;
    const monthlyMap = new Map();
    allPaid.forEach((r) => {
      const key = r.month_year || (r.paid_date ? String(r.paid_date).slice(0, 7) : 'unknown');
      const cur = monthlyMap.get(key) || { month_year: key, total: 0, count: 0 };
      cur.total += parseFloat(r.paid_amount) || 0;
      cur.count += 1;
      monthlyMap.set(key, cur);
    });
    const monthly = [...monthlyMap.values()].sort((a, b) => String(a.month_year).localeCompare(String(b.month_year)));

    let ledger = [];
    try {
      const ledgerWhere = { type: 'income', category: 'rent' };
      if (rentWhere.hostel_id) ledgerWhere.hostel_id = rentWhere.hostel_id;
      if (req.query.startDate || req.query.endDate) {
        ledgerWhere.transaction_date = {};
        if (req.query.startDate) ledgerWhere.transaction_date[Op.gte] = req.query.startDate;
        if (req.query.endDate) ledgerWhere.transaction_date[Op.lte] = req.query.endDate;
      }
      const ledgerRows = await listAcross(req, 'FinanceTransaction', (ctx) => ({
        where: ledgerWhere,
        include: [{ model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false }],
        order: [['transaction_date', 'DESC'], ['id', 'DESC']],
        limit: 50,
      }));
      ledger = ledgerRows.slice(0, 50);
    } catch {
      ledger = [];
    }

    return success(res, {
      items: rows,
      pagination: { page, limit, total: count, totalPages: Math.ceil(count / limit) || 0 },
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
