const { Op, fn, col } = require('sequelize');
const dayjs = require('dayjs');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const {
  Hostel, Room, Tenant, RentPayment, Expense, Visitor, Complaint,
  Maintenance, Staff, User,
} = require('../models');
const { success } = require('../utils/response');

const buildDateFilter = (query, field = 'created_at') => {
  const filter = {};
  if (query.startDate || query.endDate) {
    filter[field] = {};
    if (query.startDate) filter[field][Op.gte] = query.startDate;
    if (query.endDate) filter[field][Op.lte] = query.endDate;
  }
  return filter;
};

exports.occupancyReport = async (req, res, next) => {
  try {
    const { loadHostelStats } = require('../services/occupancySnapshot');
    const { hostelIdsFor } = require('../helpers/hostelAccess');
    const ids = await hostelIdsFor(req);
    let hostels;
    if (ids) {
      const requested = req.query.hostelId ? Number(req.query.hostelId) : null;
      const target = requested ? (ids.includes(requested) ? [requested] : []) : ids;
      hostels = await Hostel.findAll({
        where: { id: target.length ? target : [0] },
        attributes: ['id', 'name', 'database_name'],
      });
    } else if (req.query.hostelId) {
      const hostel = await Hostel.findByPk(req.query.hostelId, {
        attributes: ['id', 'name', 'database_name'],
      });
      hostels = hostel ? [hostel] : [];
    } else if (req.user.role === 'owner') {
      hostels = await Hostel.findAll({
        where: { owner_id: req.user.id },
        attributes: ['id', 'name', 'database_name'],
      });
    } else {
      const { SupervisorHostel } = require('../models');
      const assigned = await SupervisorHostel.findAll({ where: { supervisor_id: req.user.id } });
      hostels = await Hostel.findAll({
        where: { id: assigned.map((row) => row.hostel_id) },
        attributes: ['id', 'name', 'database_name'],
      });
    }

    let occupied = 0;
    let vacant = 0;
    let occupiedBeds = 0;
    let vacantBeds = 0;
    let staying = 0;
    const { mapLimit } = require('../utils/mapLimit');
    for (const stats of await mapLimit(hostels, (hostel) => loadHostelStats(hostel))) {
      if (!stats) continue;
      occupied += stats.occupiedRooms;
      vacant += stats.vacantRooms;
      occupiedBeds += stats.occupiedBeds;
      vacantBeds += stats.vacantBeds;
      staying += stats.activeTenants;
    }
    const total = occupied + vacant;
    const beds = occupiedBeds + vacantBeds;

    return success(res, {
      rooms: [
        { status: 'occupied', count: occupied },
        { status: 'vacant', count: vacant },
      ],
      total,
      beds,
      occupiedBeds,
      vacantBeds,
      staying,
      occupancyRate: beds > 0 ? Math.round((occupiedBeds / beds) * 100) : 0,
    });
  } catch (err) {
    next(err);
  }
};

exports.rentCollectionReport = async (req, res, next) => {
  try {
    const where = {
      paid_amount: { [Op.gt]: 0 },
      status: { [Op.in]: ['paid', 'partial'] },
      ...buildDateFilter(req.query, 'paid_date'),
    };
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.monthYear) where.month_year = req.query.monthYear;
    await require('../helpers/hostelAccess').applyHostelScope(req, where);

    const payments = await require('../helpers/deskDb').listAcross(req, 'RentPayment', (ctx) => ({
      where,
      include: [{ model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name'], required: false }],
      order: [['paid_date', 'DESC']],
    }));

    const total = payments.reduce((sum, p) => sum + parseFloat(p.paid_amount), 0);
    const byMonthMap = new Map();
    payments.forEach((p) => {
      const key = p.month_year || (p.paid_date ? dayjs(p.paid_date).format('YYYY-MM') : 'unknown');
      byMonthMap.set(key, (byMonthMap.get(key) || 0) + parseFloat(p.paid_amount || 0));
    });
    const byMonth = [...byMonthMap.entries()]
      .sort(([a], [b]) => String(a).localeCompare(String(b)))
      .map(([month_year, amount]) => ({ month_year, total: amount }));
    return success(res, { payments, total, byMonth });
  } catch (err) {
    next(err);
  }
};

exports.pendingRentReport = async (req, res, next) => {
  try {
    const where = { status: { [Op.in]: ['pending', 'partial', 'overdue'] } };
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    await require('../helpers/hostelAccess').applyHostelScope(req, where);

    const payments = await require('../helpers/deskDb').listAcross(req, 'RentPayment', (ctx) => ({
      where,
      include: [
        { model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name'], required: false },
        { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
      ],
      order: [['due_date', 'ASC']],
    }));

    const total = payments.reduce((sum, p) => sum + (parseFloat(p.total_amount) - parseFloat(p.paid_amount)), 0);
    return success(res, { payments, total });
  } catch (err) {
    next(err);
  }
};

exports.expenseReport = async (req, res, next) => {
  try {
    const where = buildDateFilter(req.query, 'expense_date');
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.category) where.category = req.query.category;
    await require('../helpers/hostelAccess').applyHostelScope(req, where);

    const expenses = await require('../helpers/deskDb').listAcross(req, 'Expense', () => ({
      where,
      order: [['expense_date', 'DESC']],
    }));

    const byCategoryMap = new Map();
    expenses.forEach((row) => {
      byCategoryMap.set(row.category, (byCategoryMap.get(row.category) || 0) + parseFloat(row.amount || 0));
    });
    const byCategory = [...byCategoryMap.entries()].map(([category, total]) => ({ category, total }));

    const total = expenses.reduce((sum, e) => sum + parseFloat(e.amount), 0);
    const byMonthMap = new Map();
    expenses.forEach((row) => {
      const key = row.expense_date ? dayjs(row.expense_date).format('YYYY-MM') : 'unknown';
      byMonthMap.set(key, (byMonthMap.get(key) || 0) + parseFloat(row.amount || 0));
    });
    const byMonth = [...byMonthMap.entries()]
      .sort(([a], [b]) => String(a).localeCompare(String(b)))
      .map(([month_year, amount]) => ({ month_year, total: amount }));
    return success(res, { expenses, byCategory, byMonth, total });
  } catch (err) {
    next(err);
  }
};

exports.financeSummary = async (req, res, next) => {
  try {
    const hostelId = req.query.hostelId;
    const monthYear = req.query.monthYear;
    const incomeWhere = { paid_amount: { [Op.gt]: 0 }, status: { [Op.in]: ['paid', 'partial'] } };
    const expenseWhere = {};
    if (hostelId) {
      incomeWhere.hostel_id = hostelId;
      expenseWhere.hostel_id = hostelId;
    }
    await require('../helpers/hostelAccess').applyHostelScope(req, incomeWhere);
    await require('../helpers/hostelAccess').applyHostelScope(req, expenseWhere);
    if (monthYear) {
      incomeWhere.month_year = monthYear;
      expenseWhere.expense_date = {
        [Op.gte]: dayjs(`${monthYear}-01`).startOf('month').format('YYYY-MM-DD'),
        [Op.lte]: dayjs(`${monthYear}-01`).endOf('month').format('YYYY-MM-DD'),
      };
    } else if (req.query.startDate || req.query.endDate) {
      Object.assign(incomeWhere, buildDateFilter(req.query, 'paid_date'));
      Object.assign(expenseWhere, buildDateFilter(req.query, 'expense_date'));
    } else {
      const ym = dayjs().format('YYYY-MM');
      incomeWhere.month_year = ym;
      expenseWhere.expense_date = {
        [Op.gte]: dayjs().startOf('month').format('YYYY-MM-DD'),
        [Op.lte]: dayjs().endOf('month').format('YYYY-MM-DD'),
      };
    }

    const [incomeRows, expenseRows] = await Promise.all([
      require('../helpers/deskDb').listAcross(req, 'RentPayment', () => ({ where: incomeWhere })),
      require('../helpers/deskDb').listAcross(req, 'Expense', () => ({ where: expenseWhere })),
    ]);
    const income = incomeRows.reduce((sum, row) => sum + Number(row.paid_amount || 0), 0);
    const expenses = expenseRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const monthMap = new Map();
    incomeRows.forEach((row) => {
      const key = row.month_year || 'unknown';
      monthMap.set(key, (monthMap.get(key) || 0) + Number(row.paid_amount || 0));
    });
    const monthlyIncome = [...monthMap.entries()].map(([month_year, total]) => ({ month_year, total }));

    return success(res, {
      income: income || 0,
      expenses: expenses || 0,
      profit: (income || 0) - (expenses || 0),
      balance: (income || 0) - (expenses || 0),
      monthYear: monthYear || null,
      monthlyIncome: monthlyIncome || [],
    });
  } catch (err) {
    next(err);
  }
};

exports.exportExcel = async (req, res, next) => {
  try {
    const { type } = req.query;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Report');

    if (type === 'rent') {
      sheet.columns = [
        { header: 'Tenant', key: 'tenant', width: 25 },
        { header: 'Month', key: 'month', width: 12 },
        { header: 'Amount', key: 'amount', width: 12 },
        { header: 'Paid', key: 'paid', width: 12 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Due Date', key: 'due_date', width: 15 },
      ];
      const payments = await require('../helpers/deskDb').listAcross(req, 'RentPayment', (ctx) => ({
        where: req.query.hostelId ? { hostel_id: req.query.hostelId } : {},
        include: [{ model: ctx.models.Tenant, as: 'tenant', attributes: ['id', 'full_name'], required: false }],
        limit: 1000,
      }));
      payments.forEach((p) => {
        sheet.addRow({
          tenant: p.tenant?.full_name || '',
          month: p.month_year,
          amount: p.total_amount,
          paid: p.paid_amount,
          status: p.status,
          due_date: p.due_date,
        });
      });
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=report-${type}-${dayjs().format('YYYY-MM-DD')}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
};

const searchHostels = async (req, q) => {
  const { liveHostelsFor } = require('../services/liveScope');
  const scope = await liveHostelsFor(req);
  const needle = String(q || '').trim().toLowerCase();
  if (scope) {
    return scope.hostels
      .filter((hostel) => `${hostel.name || ''} ${hostel.city || ''} ${hostel.code || ''} ${hostel.address || ''}`.toLowerCase().includes(needle))
      .slice(0, 5)
      .map((hostel) => ({ id: hostel.id, name: hostel.name, city: hostel.city, code: hostel.code }));
  }

  const { listableHostelIds } = require('../helpers/hostelAccess');
  const ids = await listableHostelIds(req);
  if (!ids.length) return [];
  const like = { [Op.like]: `%${q}%` };
  return Hostel.findAll({
    where: {
      id: { [Op.in]: ids },
      [Op.or]: [{ name: like }, { city: like }, { code: like }, { address: like }],
    },
    attributes: ['id', 'name', 'city', 'code'],
    limit: 5,
    order: [['name', 'ASC']],
  });
};

exports.globalSearch = async (req, res, next) => {
  try {
    const q = req.query.q;
    if (!q || q.length < 2) return success(res, { tenants: [], rooms: [], visitors: [], staff: [], complaints: [], hostels: [] });

    const { listAcross } = require('../helpers/deskDb');
    const like = { [Op.like]: `%${q}%` };
    const [tenants, rooms, visitors, staff, complaints, hostels] = await Promise.all([
      listAcross(req, 'Tenant', () => ({ where: { full_name: like }, limit: 5 })),
      listAcross(req, 'Room', (ctx) => ({ where: { room_number: like }, limit: 5, include: [{ model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false }] })),
      listAcross(req, 'Visitor', () => ({ where: { [Op.or]: [{ name: like }, { phone: like }] }, limit: 5 })),
      listAcross(req, 'Staff', () => ({ where: { [Op.or]: [{ first_name: like }, { last_name: like }] }, limit: 5 })),
      listAcross(req, 'Complaint', () => ({ where: { title: like }, limit: 5 })),
      searchHostels(req, q),
    ]);
    return success(res, {
      tenants: tenants.slice(0, 5),
      rooms: rooms.slice(0, 5),
      visitors: visitors.slice(0, 5),
      staff: staff.slice(0, 5),
      complaints: complaints.slice(0, 5),
      hostels: (hostels || []).map((hostel) => (hostel.toJSON ? hostel.toJSON() : hostel)).slice(0, 5),
    });
  } catch (err) {
    next(err);
  }
};
