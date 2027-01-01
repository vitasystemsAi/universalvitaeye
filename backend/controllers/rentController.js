const { Op } = require('sequelize');
const dayjs = require('dayjs');
const { RentPayment, Tenant, Hostel, Room, User, FinanceTransaction } = require('../models');
const { success, created, paginated, error } = require('../utils/response');
const { getPagination, getSort } = require('../utils/pagination');
const { generateReceiptNumber, generateInvoiceNumber } = require('../helpers/token');
const { applyTenantScope, assertTenantOwnsRecord } = require('../helpers/tenantScope');
const { nextCycleAfter, runRentCycle } = require('../services/rentCycle');
const {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  applyCollection,
  normalizeSplits,
  sumSplits,
  applySplitCollection,
  collectAcrossInvoices,
  extraChargeNote,
} = require('../services/rentCollect');
const METHOD_BY_LABEL = Object.fromEntries(Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => [label, key]));
const UNPAID_STATUSES = ['pending', 'partial', 'overdue'];
const PENDING_GRACE_DAYS = 3;
const REMINDER_DAYS = 2;
const DATE_FILTER_FIELDS = ['due_date', 'paid_date'];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Pro-rata rent for the days a due date is pushed out: monthly rent ÷ days in that month × days. */
const extensionQuote = (payment, fromDate, toDate) => {
  const days = dayjs(toDate).startOf('day').diff(dayjs(fromDate).startOf('day'), 'day');
  const monthDays = dayjs(fromDate).daysInMonth();
  const perDay = round2((Number(payment.amount) || 0) / monthDays);
  return {
    days,
    month_days: monthDays,
    per_day: perDay,
    suggested_charge: days > 0 ? round2(((Number(payment.amount) || 0) / monthDays) * days) : 0,
  };
};

const LIST_INCLUDES = () => [
  {
    model: Tenant,
    as: 'tenant',
    attributes: ['id', 'full_name', 'user_id'],
    include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name', 'phone', 'email'] }],
  },
  { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
  { model: Room, as: 'room', attributes: ['id', 'room_number'] },
];

const invoiceInfo = (p) => ({
  rent_payment_id: p?.id || null,
  invoice_number: p?.invoice_number || null,
  month_year: p?.month_year || null,
  notes: p?.notes || null,
  tenant_name: p?.tenant?.full_name?.trim()
    || `${p?.tenant?.user?.first_name || ''} ${p?.tenant?.user?.last_name || ''}`.trim()
    || '—',
  tenant_phone: p?.tenant?.phone || p?.tenant?.user?.phone || '',
  hostel_name: p?.hostel?.name || '—',
  room_number: p?.room?.room_number || '—',
});

/** A due-date period that includes today also shows older unpaid dues, so they carry into each new month. */
const dueDateClause = (query, dateField, range) => {
  if (!Object.getOwnPropertySymbols(range).length) return null;
  const today = dayjs().format('YYYY-MM-DD');
  const coversToday = range[Op.gte] && range[Op.gte] <= today && (!range[Op.lte] || range[Op.lte] >= today);
  if (dateField !== 'due_date' || !coversToday) return { [dateField]: range };
  return {
    [Op.or]: [
      { due_date: range },
      { due_date: { [Op.lt]: range[Op.gte] }, status: { [Op.in]: UNPAID_STATUSES } },
    ],
  };
};

const rentFilters = (query, isolated, hostelId) => {
  const where = {};
  if (!isolated) where.hostel_id = hostelId;
  if (query.tenantId) where.tenant_id = query.tenantId;
  if (query.status === 'paid') {
    where[Op.or] = [
      { status: 'paid' },
      { status: '', paid_amount: { [Op.gt]: 0 } },
      { status: null, paid_amount: { [Op.gt]: 0 } },
    ];
  } else if (query.status === 'unpaid') {
    where.status = { [Op.in]: UNPAID_STATUSES };
  } else if (query.status && String(query.status).includes(',')) {
    where.status = { [Op.in]: String(query.status).split(',').map((part) => part.trim()).filter(Boolean) };
  } else if (query.status) where.status = query.status;
  if (query.monthYear) where.month_year = query.monthYear;
  const dateField = DATE_FILTER_FIELDS.includes(query.dateField) ? query.dateField : 'due_date';
  const range = {};
  if (query.from && dayjs(query.from).isValid()) range[Op.gte] = dayjs(query.from).format('YYYY-MM-DD');
  if (query.to && dayjs(query.to).isValid()) range[Op.lte] = dayjs(query.to).format('YYYY-MM-DD');
  const clause = dueDateClause(query, dateField, range);
  if (clause) where[Op.and] = [clause];
  return where;
};

const listOwnedRent = async (req, res, ownedIds) => {
  const { page, limit, offset } = getPagination(req.query);
  const hostelId = req.query.hostelId ? Number(req.query.hostelId) : null;
  if (hostelId && !ownedIds.includes(hostelId)) {
    return paginated(res, [], { page, limit, total: 0 });
  }
  const { getModelsForHostels } = require('../helpers/hostelContext');
  const { mapLimit } = require('../utils/mapLimit');
  const master = require('../models');
  const search = String(req.query.search || '').trim().toLowerCase();
  const merged = [];
  const contexts = (await getModelsForHostels(hostelId ? [hostelId] : ownedIds))
    .filter((ctx) => ctx.hostel && ctx.hostel.status !== 'pending_approval');
  const perPg = await mapLimit(contexts, async (ctx) => ({
    ctx,
    rows: await ctx.models.RentPayment.findAll({
      where: rentFilters(req.query, ctx.isolated, Number(ctx.hostel.id)),
      include: [
        { model: ctx.models.Tenant, as: 'tenant', required: false },
        { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
      ],
      order: [['due_date', 'DESC'], ['id', 'DESC']],
    }),
  }));
  const userIds = [...new Set(perPg.flatMap(({ rows }) => rows.map((row) => row.tenant?.user_id)).filter(Boolean))];
  const users = userIds.length
    ? await master.User.findAll({
      where: { id: userIds },
      attributes: ['id', 'first_name', 'last_name', 'email', 'phone'],
    })
    : [];
  const userMap = Object.fromEntries(users.map((user) => [user.id, user]));
  for (const { ctx, rows } of perPg) {
    rows.forEach((row) => {
      const json = row.toJSON();
      if (json.tenant) json.tenant.user = userMap[json.tenant.user_id] || null;
      json.hostel = { id: ctx.hostel.id, name: ctx.hostel.name };
      const haystack = [
        json.invoice_number,
        json.month_year,
        json.tenant?.full_name,
        json.tenant?.user?.first_name,
        json.tenant?.user?.last_name,
        json.tenant?.user?.phone,
        json.room?.room_number,
      ].join(' ').toLowerCase();
      if (search && !haystack.includes(search)) return;
      merged.push(json);
    });
  }
  return paginated(res, merged.slice(offset, offset + limit), { page, limit, total: merged.length });
};

/** A tenant's own invoices when their PG keeps its records in its own database. */
const listBranchTenantRent = async (req, res, { ctx, tenant }) => {
  const { page, limit, offset } = getPagination(req.query);
  const where = { tenant_id: tenant.id, hostel_id: ctx.hostel.id };
  const asked = String(req.query.status || '').split(',').map((part) => part.trim()).filter(Boolean);
  if (asked.includes('unpaid')) where.status = { [Op.in]: UNPAID_STATUSES };
  else if (asked.length) where.status = { [Op.in]: asked };
  if (req.query.monthYear) where.month_year = req.query.monthYear;
  const { count, rows } = await ctx.models.RentPayment.findAndCountAll({
    where,
    include: [{ model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false }],
    order: getSort(req.query, ['due_date', 'created_at', 'paid_date']),
    limit,
    offset,
  });
  const user = await User.findByPk(req.user.id, { attributes: ['first_name', 'last_name', 'email', 'phone'] });
  return paginated(res, rows.map((row) => ({
    ...row.get({ plain: true }),
    tenant: { id: tenant.id, full_name: tenant.full_name, user },
    hostel: { id: ctx.hostel.id, name: ctx.hostel.name },
  })), { page, limit, total: count });
};

exports.getAll = async (req, res, next) => {
  try {
    const located = req.user?.role === 'tenant' ? await require('../helpers/deskRecord').locateTenant(req.user.id) : null;
    if (located?.ctx.isolated) return listBranchTenantRent(req, res, located);

    const { liveHostelsFor, listRent } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listRent(scope, req.query);
      return paginated(res, listed.rows, listed);
    }

    const ownedIds = req.user?.role === 'tenant'
      ? null
      : await require('../helpers/hostelAccess').listableHostelIds(req);
    if (ownedIds && req.user?.role !== 'tenant') return listOwnedRent(req, res, ownedIds);

    // Run rent cycle in the background so list requests don't block on N+1 invoice generation.
    runRentCycle().catch(() => {});
    const { page, limit, offset } = getPagination(req.query);
    let where = {};
    if (req.query.hostelId) where.hostel_id = req.query.hostelId;
    if (req.query.tenantId) where.tenant_id = req.query.tenantId;
    if (req.query.status === 'unpaid') where.status = { [Op.in]: UNPAID_STATUSES };
    else if (req.query.status && String(req.query.status).includes(',')) {
      where.status = { [Op.in]: String(req.query.status).split(',').map((part) => part.trim()).filter(Boolean) };
    } else if (req.query.status) where.status = req.query.status;
    if (req.query.monthYear) where.month_year = req.query.monthYear;

    const dateField = DATE_FILTER_FIELDS.includes(req.query.dateField) ? req.query.dateField : 'due_date';
    const range = {};
    if (req.query.from && dayjs(req.query.from).isValid()) range[Op.gte] = dayjs(req.query.from).format('YYYY-MM-DD');
    if (req.query.to && dayjs(req.query.to).isValid()) range[Op.lte] = dayjs(req.query.to).format('YYYY-MM-DD');
    const clause = dueDateClause(req.query, dateField, range);
    if (clause) where[Op.and] = [clause];

    const search = String(req.query.search || '').trim();
    if (search) {
      const like = { [Op.like]: `%${search}%` };
      where[Op.or] = [
        { invoice_number: like },
        { month_year: like },
        { '$tenant.full_name$': like },
        { '$tenant.user.first_name$': like },
        { '$tenant.user.last_name$': like },
        { '$tenant.user.phone$': like },
        { '$room.room_number$': like },
      ];
    }

    const scoped = await applyTenantScope(req, res, where);
    if (scoped.forbidden) return scoped.response;
    where = await require('../helpers/hostelAccess').applyHostelScope(req, scoped.where);

    const { count, rows } = await RentPayment.findAndCountAll({
      where,
      subQuery: false,
      distinct: true,
      include: [
        { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name', 'email', 'phone'] }] },
        { model: Hostel, as: 'hostel', attributes: ['id', 'name'] },
        { model: Room, as: 'room', attributes: ['id', 'room_number'] },
      ],
      order: getSort(req.query, ['due_date', 'created_at', 'paid_date']),
      limit,
      offset,
    });

    return paginated(res, rows, { page, limit, total: count });
  } catch (err) {
    next(err);
  }
};

const locateRentPayment = async (req, paymentId) => {
  const { getModelsForHostel, getModelsForHostels } = require('../helpers/hostelContext');
  const { mapLimit } = require('../utils/mapLimit');
  const access = require('../helpers/hostelAccess');
  const id = Number(paymentId);
  if (!Number.isInteger(id) || id <= 0) return null;

  const requested = Number(req.query?.hostelId || req.body?.hostel_id) || null;
  const owned = await access.hostelIdsFor(req);
  if (requested && owned && !owned.includes(requested)) return null;

  const search = async (hostelId) => searchIn(await getModelsForHostel(hostelId));
  const searchIn = async (ctx) => {
    if (!ctx.hostel) return null;
    const payment = await ctx.models.RentPayment.findByPk(id);
    if (!payment) return null;
    if (!ctx.isolated && Number(payment.hostel_id) !== Number(ctx.hostel.id)) return null;
    if (!ctx.isolated && owned && !owned.includes(Number(payment.hostel_id))) return null;
    return { ...ctx, payment };
  };

  if (requested) return search(requested);

  if (owned) {
    const hits = (await mapLimit(await getModelsForHostels(owned), searchIn)).filter(Boolean);
    return hits.length === 1 ? hits[0] : null;
  }

  const masterPayment = await RentPayment.findByPk(id);
  if (masterPayment && !(await access.foreignHostel(req, masterPayment.hostel_id))) {
    const master = require('../models');
    return {
      hostel: null,
      models: master,
      sequelize: master.sequelize,
      isolated: false,
      databaseName: null,
      payment: masterPayment,
    };
  }

  const branches = await Hostel.findAll({
    where: { database_name: { [Op.ne]: null } },
  });
  const hits = (await mapLimit(branches, async (hostel) => searchIn(await getModelsForHostel(hostel))))
    .filter((hit) => hit?.isolated);
  return hits.length === 1 ? hits[0] : null;
};

const branchInvoiceJson = async (located) => {
  const master = require('../models');
  const json = located.payment.toJSON();
  const tenant = located.payment.tenant_id
    ? await located.models.Tenant.findByPk(located.payment.tenant_id)
    : null;
  const room = located.payment.room_id
    ? await located.models.Room.findByPk(located.payment.room_id, { attributes: ['id', 'room_number'] })
    : null;
  const user = tenant?.user_id
    ? await master.User.findByPk(tenant.user_id, { attributes: ['first_name', 'last_name', 'email', 'phone'] })
    : null;
  json.tenant = tenant ? { ...tenant.toJSON(), user: user ? user.toJSON() : null } : null;
  json.room = room ? room.toJSON() : null;
  json.hostel = located.hostel ? {
    id: located.hostel.id,
    name: located.hostel.name,
    address: located.hostel.address,
    city: located.hostel.city,
    state: located.hostel.state,
    pincode: located.hostel.pincode,
    contact_phone: located.hostel.contact_phone,
    contact_email: located.hostel.contact_email,
  } : null;
  if (!json.lines?.length) {
    json.lines = [{
      category: 'rent',
      label: 'Room rent',
      amount: Number(json.amount || json.total_amount) || 0,
      sort_order: 0,
    }];
  }
  json.installments = await require('../services/rentLedger').installmentsFor(located.models, located.payment.id);
  return json;
};

exports.getById = async (req, res, next) => {
  try {
    const own = req.user.role === 'tenant' ? await require('../helpers/deskRecord').locateTenant(req.user.id) : null;
    if (own?.ctx.isolated) {
      const payment = await own.ctx.models.RentPayment.findOne({ where: { id: req.params.id, tenant_id: own.tenant.id, hostel_id: own.ctx.hostel.id } });
      if (!payment) return error(res, 'Payment not found', 404);
      return success(res, await branchInvoiceJson({ ...own.ctx, payment }));
    }
    const { liveHostelsFor, listRent } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const listed = await listRent(scope, {
        hostelId: req.query.hostelId,
        page: 1,
        limit: 1000,
      });
      const payment = listed.rows.find((row) => String(row.id) === String(req.params.id)
        && (!req.query.hostelId || String(row.hostel_id) === String(req.query.hostelId).replace(/^rds-/, '')));
      if (!payment) return error(res, 'Payment not found', 404);
      return success(res, {
        ...payment,
        lines: [{ category: 'rent', label: 'Room rent', amount: Number(payment.amount || payment.total_amount) || 0, sort_order: 0 }],
        installments: [],
      });
    }
    const located = await locateRentPayment(req, req.params.id);
    if (!located) return error(res, 'Payment not found', 404);
    if (located.isolated) {
      const ownership = await assertTenantOwnsRecord(req, res, located.payment.tenant_id);
      if (ownership.forbidden) return ownership.response;
      return success(res, await branchInvoiceJson(located));
    }

    const { RentPaymentLine } = require('../models');
    const payment = await RentPayment.findByPk(req.params.id, {
      include: [
        { model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name', 'email', 'phone'] }] },
        { model: Hostel, as: 'hostel', attributes: ['id', 'name', 'address', 'city', 'state', 'pincode', 'contact_phone', 'contact_email'] },
        { model: Room, as: 'room', attributes: ['id', 'room_number'] },
        ...(RentPaymentLine ? [{ model: RentPaymentLine, as: 'lines' }] : []),
      ],
      order: RentPaymentLine ? [[{ model: RentPaymentLine, as: 'lines' }, 'sort_order', 'ASC']] : undefined,
    });
    if (!payment) return error(res, 'Payment not found', 404);
    if (await require('../helpers/hostelAccess').foreignHostel(req, payment.hostel_id)) {
      return error(res, 'Payment not found', 404);
    }

    const ownership = await assertTenantOwnsRecord(req, res, payment.tenant_id);
    if (ownership.forbidden) return ownership.response;

    const json = payment.toJSON();
    if (!json.lines?.length) {
      json.lines = await require('../services/rentLines').ensureDefaultLine(payment);
    }
    return success(res, { ...json, installments: await require('../services/rentLedger').installmentsFor(require('../models'), payment.id) });
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const tenant = await Tenant.findByPk(req.body.tenant_id);
    const access = await require('../helpers/hostelAccess').guardHostelRecord(req, tenant, 'Tenant');
    if (!access.ok) return error(res, access.message, access.status);

    const total = parseFloat(req.body.amount || 0)
      + parseFloat(req.body.penalty_amount || 0)
      - parseFloat(req.body.discount_amount || 0);

    const body = { ...req.body };
    const lineInput = body.lines;
    delete body.lines;

    const payment = await RentPayment.create({
      ...body,
      hostel_id: tenant.hostel_id,
      room_id: tenant.room_id,
      total_amount: total,
      receipt_number: generateReceiptNumber(),
      invoice_number: generateInvoiceNumber(),
      status: 'pending',
    });

    const rentLines = require('../services/rentLines');
    if (Array.isArray(lineInput) && lineInput.length) {
      await rentLines.setLines(payment, lineInput);
    } else {
      await rentLines.ensureDefaultLine(payment);
    }
    const lines = await rentLines.listFor(payment.id);
    return created(res, { ...payment.toJSON(), lines }, 'Rent invoice created');
  } catch (err) {
    const detail = `${err.message || ''} ${err.parent?.sqlMessage || ''}`;
    if (err.name === 'SequelizeUniqueConstraintError' && /uq_rent_tenant_month|open_month/i.test(detail)) {
      return error(res, 'This resident already has an invoice for that month', 409);
    }
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

/** BIC-051 — replace line items; total recomputed. Collect still pays total. */
exports.setLines = async (req, res, next) => {
  try {
    const payment = await RentPayment.findByPk(req.params.id);
    const access = await require('../helpers/hostelAccess').guardHostelRecord(req, payment, 'Payment');
    if (!access.ok) return error(res, access.message, access.status);
    if (!UNPAID_STATUSES.includes(payment.status)) {
      return error(res, 'Only unpaid invoices can change line items', 422);
    }
    const lines = await require('../services/rentLines').setLines(payment, req.body?.lines || req.body);
    await payment.reload();
    return success(res, { ...payment.toJSON(), lines }, 'Invoice lines updated');
  } catch (err) {
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.recordCharge = async (req, res, next) => {
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const { foreignHostel } = require('../helpers/hostelAccess');
  const hostelId = Number(req.body.hostel_id || req.body.hostelId);
  const tenantId = Number(req.body.tenant_id);
  if (!hostelId || !tenantId) return error(res, 'Select a hostel and tenant', 400);
  if (await foreignHostel(req, hostelId)) return error(res, 'Tenant not found', 404);
  const ctx = await getModelsForHostel(hostelId);
  if (!ctx.hostel) return error(res, 'Hostel not found', 404);
  const tenant = await ctx.models.Tenant.findByPk(tenantId);
  if (!require('../helpers/hostelContext').inPg(ctx, tenant)) return error(res, 'Tenant not found', 404);
  const amount = round2(req.body.amount);
  if (!(amount > 0)) return error(res, 'Amount must be greater than 0', 400);
  const paidNow = req.body.paid_amount === undefined || req.body.paid_amount === ''
    ? amount
    : round2(req.body.paid_amount);
  if (paidNow - amount > 0.009) return error(res, 'Paid amount cannot exceed the charge', 400);

  const t = await ctx.sequelize.transaction();
  try {
    const payment = await ctx.models.RentPayment.create({
      tenant_id: tenant.id,
      hostel_id: ctx.hostel.id,
      room_id: tenant.room_id,
      amount,
      total_amount: amount,
      paid_amount: 0,
      due_date: dayjs().format('YYYY-MM-DD'),
      month_year: dayjs().format('YYYY-MM'),
      status: 'pending',
      notes: extraChargeNote(req.body.notes),
      receipt_number: generateReceiptNumber(),
      invoice_number: generateInvoiceNumber(),
    }, { transaction: t });
    let saved = payment;
    if (paidNow > 0) {
      const result = await applyCollection({
        paymentId: payment.id,
        paidAmount: paidNow,
        method: req.body.payment_method,
        reference: req.body.payment_reference,
        collectedBy: req.user.id,
        paidDate: req.body.paid_date,
        transaction: t,
        models: ctx.models,
      });
      saved = result.payment;
    }
    await t.commit();
    if (saved.status === 'paid') {
      require('../services/notifyService').notifyRentReceipt(saved).catch(() => {});
    }
    return created(res, saved, 'Payment recorded');
  } catch (err) {
    await t.rollback();
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.collectStay = async (req, res, next) => {
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const { foreignHostel } = require('../helpers/hostelAccess');
  const hostelId = Number(req.body.hostel_id || req.body.hostelId);
  const tenantId = Number(req.body.tenant_id || req.body.tenantId);
  if (!hostelId || !tenantId) return error(res, 'Select a hostel and tenant', 400);
  if (await foreignHostel(req, hostelId)) return error(res, 'Tenant not found', 404);

  const rentDueInput = req.body.rent_due && typeof req.body.rent_due === 'object' ? req.body.rent_due : null;
  const newPaymentInput = req.body.new_payment && typeof req.body.new_payment === 'object' ? req.body.new_payment : null;

  let rentSplits = null;
  try {
    rentSplits = normalizeSplits(rentDueInput?.payments);
  } catch (err) {
    return error(res, err.message, err.statusCode || 400);
  }
  let rentPaid = 0;
  if (rentSplits) rentPaid = sumSplits(rentSplits);
  else if (rentDueInput && rentDueInput.paid_amount !== '' && rentDueInput.paid_amount != null) {
    rentPaid = round2(rentDueInput.paid_amount);
  }
  const newAmount = newPaymentInput && newPaymentInput.amount !== '' && newPaymentInput.amount != null
    ? round2(newPaymentInput.amount)
    : 0;

  if (rentPaid < 0 || newAmount < 0) {
    return error(res, 'Amounts cannot be negative', 400);
  }
  if (!(rentPaid > 0) && !(newAmount > 0)) {
    return error(res, 'Enter a rent due amount or a new payment amount', 400);
  }
  if (rentPaid > 0 && !Number(rentDueInput.payment_id)) {
    return error(res, 'Select the rent due invoice to collect', 400);
  }
  const newPaid = newAmount > 0
    ? (newPaymentInput.paid_amount === undefined || newPaymentInput.paid_amount === ''
      ? newAmount
      : round2(newPaymentInput.paid_amount))
    : 0;
  if (newPaid < 0 || newPaid - newAmount > 0.009) {
    return error(res, 'New payment paid amount cannot exceed the charge amount', 400);
  }

  const ctx = await getModelsForHostel(hostelId);
  if (!ctx.hostel) return error(res, 'Hostel not found', 404);
  const tenant = await ctx.models.Tenant.findByPk(tenantId);
  if (!require('../helpers/hostelContext').inPg(ctx, tenant)) return error(res, 'Tenant not found', 404);

  const t = await ctx.sequelize.transaction();
  try {
    let collected = [];
    let newResult = null;

    if (rentPaid > 0) {
      const rentId = Number(rentDueInput.payment_id);
      const oldIds = [...new Set((Array.isArray(rentDueInput.old_payment_ids) ? rentDueInput.old_payment_ids : []).map(Number))]
        .filter((id) => id !== rentId);
      const rows = await ctx.models.RentPayment.findAll({
        where: { id: [rentId, ...oldIds], tenant_id: tenant.id, hostel_id: ctx.hostel.id },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (rows.length !== oldIds.length + 1) {
        await t.rollback();
        return error(res, 'Rent due invoice not found for this tenant', 404);
      }
      const closed = rows.find((row) => !UNPAID_STATUSES.includes(row.status));
      if (closed) {
        await t.rollback();
        return error(res, `Selected invoice is already ${closed.status}`, 400);
      }
      // Old dues are cleared first, oldest month first, then the selected rent.
      const targets = rows
        .sort((a, b) => (a.id === rentId) - (b.id === rentId)
          || String(a.month_year).localeCompare(String(b.month_year)) || a.id - b.id)
        .map((row) => ({ id: row.id, remaining: Math.max(0, round2(row.total_amount - row.paid_amount)) }));
      const remaining = round2(targets.reduce((sum, row) => sum + row.remaining, 0));
      if (rentPaid > remaining + 0.01) {
        await t.rollback();
        return error(res, `Collected amount cannot exceed remaining balance of ₹${remaining}`, 400);
      }
      collected = await collectAcrossInvoices({
        targets,
        splits: rentSplits || [{
          amount: rentPaid,
          method: rentDueInput.payment_method,
          reference: rentDueInput.payment_reference,
        }],
        collectedBy: req.user.id,
        paidDate: rentDueInput.paid_date,
        transaction: t,
        models: ctx.models,
      });
    }

    if (newAmount > 0) {
      const charge = await ctx.models.RentPayment.create({
        tenant_id: tenant.id,
        hostel_id: ctx.hostel.id,
        room_id: tenant.room_id,
        amount: newAmount,
        total_amount: newAmount,
        paid_amount: 0,
        due_date: dayjs().format('YYYY-MM-DD'),
        month_year: dayjs().format('YYYY-MM'),
        status: 'pending',
        notes: extraChargeNote(newPaymentInput.notes),
        receipt_number: generateReceiptNumber(),
        invoice_number: generateInvoiceNumber(),
      }, { transaction: t });

      if (newPaid > 0) {
        newResult = await applyCollection({
          paymentId: charge.id,
          paidAmount: newPaid,
          method: newPaymentInput.payment_method,
          reference: newPaymentInput.payment_reference,
          collectedBy: req.user.id,
          paidDate: newPaymentInput.paid_date,
          transaction: t,
          models: ctx.models,
        });
      } else {
        newResult = { payment: charge, alreadyPaid: false, duplicate: false };
      }
    }

    await t.commit();

    require('../services/gateSync').syncPerson(ctx.hostel.id, 'resident', tenant.id).catch(() => {});
    const notifyService = require('../services/notifyService');
    collected.filter((row) => row.payment.status === 'paid')
      .forEach((row) => notifyService.notifyRentReceipt(row.payment).catch(() => {}));
    if (newResult?.payment?.status === 'paid' && !newResult.alreadyPaid && !newResult.duplicate) {
      notifyService.notifyRentReceipt(newResult.payment).catch(() => {});
    }

    const message = collected.length && newResult
      ? 'Rent due collected and new payment recorded'
      : collected.length
        ? 'Rent due collected successfully'
        : 'New payment recorded successfully';

    const selected = collected.find((row) => row.payment.id === Number(rentDueInput?.payment_id));
    return success(res, {
      rent_payment: selected?.payment || null,
      new_payment: newResult?.payment || null,
      // One receipt per invoice that received money.
      receipts: [
        ...collected.map((row) => ({
          payment_id: row.payment.id,
          kind: row === selected ? 'rent' : 'old_due',
          month_year: row.payment.month_year,
          amount: row.amount,
        })),
        ...(newPaid > 0 && newResult ? [{
          payment_id: newResult.payment.id,
          kind: 'extra',
          month_year: newResult.payment.month_year,
          amount: newPaid,
        }] : []),
      ],
    }, message);
  } catch (err) {
    await t.rollback();
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

exports.collectPayment = async (req, res, next) => {
  const located = await locateRentPayment(req, req.params.id);
  if (!located) return error(res, 'Payment not found', 404);
  const tenant = await located.models.Tenant.findByPk(located.payment.tenant_id);
  if (!tenant) {
    return error(res, 'Cannot collect payment for a deleted tenant', 400);
  }
  const remaining = Math.max(0, Number(located.payment.total_amount || 0) - Number(located.payment.paid_amount || 0));
  let splits = null;
  try {
    splits = normalizeSplits(req.body.payments);
  } catch (err) {
    return error(res, err.message, err.statusCode || 400);
  }
  const requested = splits ? sumSplits(splits) : parseFloat(req.body.paid_amount);
  if (!Number.isFinite(requested) || requested <= 0) {
    return error(res, 'Collected amount must be greater than 0', 400);
  }
  if (requested > remaining + 0.01) {
    return error(res, `Collected amount cannot exceed remaining balance of ₹${remaining}`, 400);
  }
  const t = await located.sequelize.transaction();
  try {
    const result = await applySplitCollection({
      paymentId: req.params.id,
      splits: splits || [{
        amount: requested,
        method: req.body.payment_method,
        reference: req.body.payment_reference,
      }],
      collectedBy: req.user.id,
      paidDate: req.body.paid_date,
      transaction: t,
      models: located.models,
    });
    await t.commit();
    const hostelId = located.hostel?.id || result.payment.hostel_id;
    require('../services/gateSync').syncPerson(hostelId, 'resident', result.payment.tenant_id).catch(() => {});
    if (result.payment.status === 'paid' && !result.alreadyPaid && !result.duplicate) {
      require('../services/notifyService').notifyRentReceipt(result.payment).catch(() => {});
    }
    return success(
      res,
      result.payment,
      result.alreadyPaid ? 'Invoice is already paid' : 'Payment collected successfully'
    );
  } catch (err) {
    await t.rollback();
    if (err.statusCode) return error(res, err.message, err.statusCode);
    next(err);
  }
};

/** BIC-054 — owner/supervisor clears automated late fee; balance drops by penalty_amount. */
exports.waiveLateFee = async (req, res, next) => {
  try {
    const located = await locateRentPayment(req, req.params.id);
    const payment = located?.payment;
    if (!payment) return error(res, 'Payment not found', 404);
    if (!UNPAID_STATUSES.includes(payment.status)) {
      return error(res, 'Only unpaid invoices can waive a late fee', 422);
    }
    const penalty = round2(payment.penalty_amount);
    if (penalty <= 0) return error(res, 'No late fee on this invoice', 422);

    const reason = String(req.body?.reason || '').trim();
    const line = reason
      ? `Late fee ₹${penalty.toFixed(2)} waived: ${reason}`
      : `Late fee ₹${penalty.toFixed(2)} waived by staff.`;
    await payment.update({
      penalty_amount: 0,
      late_fee_waived: true,
      notes: payment.notes ? `${payment.notes}\n${line}` : line,
    });
    await require('../services/rentGst').applyToInvoice(payment);
    require('../services/gateSync').syncPerson(payment.hostel_id, 'resident', payment.tenant_id).catch(() => {});
    return success(res, payment, 'Late fee waived');
  } catch (err) {
    next(err);
  }
};

const isLatestInvoice = async (payment, transaction, RentPaymentModel = RentPayment) => {
  const later = await RentPaymentModel.count({
    where: {
      tenant_id: payment.tenant_id,
      id: { [Op.ne]: payment.id },
      status: { [Op.ne]: 'cancelled' },
      due_date: { [Op.gt]: payment.original_due_date || payment.due_date },
    },
    transaction,
  });
  return later === 0;
};

/** Data the "Change due date" dialog needs: actual due date, pro-rata basis and billing cycle. */
exports.getDueDateInfo = async (req, res, next) => {
  try {
    const located = await locateRentPayment(req, req.params.id);
    const payment = located?.payment;
    if (!payment) return error(res, 'Payment not found', 404);
    const tenant = await located.models.Tenant.findByPk(payment.tenant_id, {
      attributes: ['id', 'move_in_date', 'monthly_rent', 'rent_due_day', 'next_rent_due_date'],
    });
    const actualDue = payment.original_due_date || payment.due_date;
    return success(res, {
      id: payment.id,
      status: payment.status,
      amount: Number(payment.amount) || 0,
      total_amount: Number(payment.total_amount) || 0,
      paid_amount: Number(payment.paid_amount) || 0,
      extension_charge: Number(payment.extension_charge) || 0,
      due_date: payment.due_date,
      actual_due_date: actualDue,
      month_days: dayjs(actualDue).daysInMonth(),
      is_latest: await isLatestInvoice(payment, undefined, located.models.RentPayment),
      tenant: tenant ? {
        move_in_date: tenant.move_in_date,
        monthly_rent: Number(tenant.monthly_rent) || 0,
        rent_due_day: tenant.rent_due_day || (tenant.move_in_date ? dayjs(tenant.move_in_date).date() : null),
        next_rent_due_date: tenant.next_rent_due_date,
      } : null,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Move an unpaid invoice's due date. The extra days past the actual (original) due date are charged
 * pro-rata by default; the charge is editable and replaces any earlier extension charge.
 */
exports.updateDueDate = async (req, res, next) => {
  const located = await locateRentPayment(req, req.params.id);
  if (!located) return error(res, 'Payment not found', 404);
  const tenant = await located.models.Tenant.findByPk(located.payment.tenant_id);
  if (!tenant || ['inactive', 'moved_out'].includes(tenant.status)) {
    return error(res, 'Cannot change the due date for a vacated or deleted tenant', 400);
  }
  const t = await located.sequelize.transaction();
  const fail = async (message, status = 400) => {
    await t.rollback();
    return error(res, message, status);
  };
  try {
    const payment = await located.models.RentPayment.findByPk(req.params.id, { transaction: t, lock: t.LOCK.UPDATE });
    if (!payment) return fail('Payment not found', 404);
    if (['paid', 'cancelled'].includes(payment.status)) return fail('Due date can only be changed on unpaid invoices');

    const newDue = dayjs(req.body.due_date);
    if (!req.body.due_date || !newDue.isValid()) return fail('A valid new due date is required');

    const actualDue = payment.original_due_date || payment.due_date;
    const quote = extensionQuote(payment, actualDue, newDue);
    if (quote.days > 366) return fail('Due date cannot be extended by more than a year');

    const rawCharge = req.body.extension_charge;
    const charge = round2(rawCharge === undefined || rawCharge === null || rawCharge === ''
      ? quote.suggested_charge
      : Number(rawCharge));
    if (!Number.isFinite(charge) || charge < 0) return fail('Extension charge must be 0 or more');

    const paid = Number(payment.paid_amount) || 0;
    const newTotal = round2(Number(payment.total_amount) - (Number(payment.extension_charge) || 0) + charge);
    if (paid - newTotal > 0.009) return fail('Invoice total cannot be less than the amount already paid');

    if (req.body.apply_to_future && !(await isLatestInvoice(payment, t, located.models.RentPayment))) {
      return fail('"Apply to future months" is only available on the tenant\'s latest invoice');
    }

    let status = 'pending';
    if (paid > 0) status = paid + 0.009 >= newTotal ? 'paid' : 'partial';
    const reason = String(req.body.reason || '').trim().slice(0, 300);
    const signedDays = `${quote.days > 0 ? '+' : ''}${quote.days} day${Math.abs(quote.days) === 1 ? '' : 's'}`;
    const noteLine = `[${dayjs().format('DD MMM YYYY')}] Due date changed from ${dayjs(payment.due_date).format('DD MMM YYYY')} `
      + `to ${newDue.format('DD MMM YYYY')} (${signedDays} vs original ${dayjs(actualDue).format('DD MMM YYYY')}), `
      + `extension charge ₹${charge.toFixed(2)}${reason ? ` — ${reason}` : ''}`;

    await payment.update({
      due_date: newDue.format('YYYY-MM-DD'),
      original_due_date: quote.days === 0 ? null : dayjs(actualDue).format('YYYY-MM-DD'),
      extension_days: quote.days,
      extension_charge: charge,
      total_amount: newTotal,
      status,
      paid_date: status === 'paid' ? (payment.paid_date || dayjs().format('YYYY-MM-DD')) : payment.paid_date,
      notes: [payment.notes, noteLine].filter(Boolean).join('\n'),
    }, { transaction: t });

    let future = null;
    if (req.body.apply_to_future) {
      const tenant = await located.models.Tenant.findByPk(payment.tenant_id, { transaction: t });
      const day = newDue.date();
      const nextDue = nextCycleAfter(newDue, day).format('YYYY-MM-DD');
      await tenant.update({ rent_due_day: day, next_rent_due_date: nextDue }, { transaction: t });
      future = { rent_due_day: day, next_rent_due_date: nextDue };
    }

    await t.commit();
    require('../services/gateSync').syncPerson(payment.hostel_id, 'resident', payment.tenant_id).catch(() => {});
    return success(res, { ...payment.toJSON(), quote, future }, 'Due date updated');
  } catch (err) {
    await t.rollback();
    next(err);
  }
};

/**
 * Payment log for a date range. Uses finance transactions (one per collection / split) and falls back
 * to the invoice itself for paid invoices that pre-date transaction logging.
 */
const historyEntriesForHostel = async (ctx, range) => {
  await require('../services/rentLedger').backfillRentLedger(ctx.models);
  const hostelFilter = ctx.isolated ? {} : { hostel_id: ctx.hostel.id };
  const txns = await ctx.models.FinanceTransaction.findAll({
    where: {
      ...hostelFilter,
      type: 'income',
      reference_type: 'rent_payment',
      transaction_date: { [Op.between]: range },
    },
    order: [['transaction_date', 'DESC'], ['id', 'DESC']],
  });
  const payIds = [...new Set(txns.map((ft) => ft.reference_id).filter(Boolean))];
  const payments = payIds.length
    ? await ctx.models.RentPayment.findAll({
      where: { id: { [Op.in]: payIds } },
      include: [
        { model: ctx.models.Tenant, as: 'tenant', required: false },
        { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false },
      ],
    })
    : [];
  const byId = new Map(payments.map((payment) => [payment.id, payment]));
  const userIds = payments.map((payment) => payment.tenant?.user_id).filter(Boolean);
  const users = userIds.length
    ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'first_name', 'last_name', 'phone'] })
    : [];
  const userMap = Object.fromEntries(users.map((user) => [user.id, user]));
  return txns.map((ft) => {
    const payment = byId.get(ft.reference_id);
    const tenant = payment?.tenant;
    const user = tenant ? userMap[tenant.user_id] : null;
    const desc = ft.description || '';
    const methodMatch = /\(([^)]+)\)/.exec(desc);
    const refMatch = / - Ref (.+)$/.exec(desc);
    return {
      id: `b${ctx.hostel.id}-t${ft.id}`,
      date: ft.transaction_date,
      amount: Number(ft.amount) || 0,
      method: (methodMatch && METHOD_BY_LABEL[methodMatch[1]]) || payment?.payment_method || 'cash',
      reference: refMatch ? refMatch[1] : (payment?.payment_reference || ''),
      type: desc.startsWith('Registration') ? 'Registration' : 'Rent',
      rent_payment_id: payment?.id || null,
      invoice_number: payment?.invoice_number || null,
      month_year: payment?.month_year || null,
      tenant_name: tenant?.full_name?.trim()
        || `${user?.first_name || ''} ${user?.last_name || ''}`.trim()
        || '—',
      tenant_phone: user?.phone || '',
      hostel_name: ctx.hostel.name,
      room_number: payment?.room?.room_number || '—',
    };
  });
};

const historyResponse = (res, range, entries) => {
  const byMethod = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, { amount: 0, count: 0 }]));
  entries.forEach((entry) => {
    const bucket = byMethod[entry.method] || (byMethod[entry.method] = { amount: 0, count: 0 });
    bucket.amount += entry.amount;
    bucket.count += 1;
  });
  return success(res, {
    from: range[0],
    to: range[1],
    entries,
    summary: {
      total: entries.reduce((sum, entry) => sum + entry.amount, 0),
      count: entries.length,
      by_method: byMethod,
    },
  });
};

exports.getHistory = async (req, res, next) => {
  try {
    const from = dayjs(req.query.from || dayjs().subtract(29, 'day'));
    const to = dayjs(req.query.to || dayjs());
    if (!from.isValid() || !to.isValid() || from.isAfter(to)) {
      return error(res, 'Invalid date range', 400);
    }
    const range = [from.format('YYYY-MM-DD'), to.format('YYYY-MM-DD')];
    const { liveHostelsFor, listRent } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    if (scope) {
      const { rows: listed } = await listRent(scope, { hostelId: req.query.hostelId }, { all: true });
      const entries = listed
        .filter((row) => row.paid_date && row.paid_date >= range[0] && row.paid_date <= range[1] && Number(row.paid_amount) > 0)
        .map((row) => ({
          id: `r${row.hostel_id}-${row.id}`,
          date: row.paid_date,
          amount: Number(row.paid_amount) || 0,
          method: 'cash',
          reference: '',
          type: 'Rent',
          rent_payment_id: row.id,
          invoice_number: row.invoice_number,
          month_year: row.month_year,
          tenant_name: row.tenant?.full_name || row.full_name || '—',
          tenant_phone: '',
          hostel_name: row.hostel?.name || '—',
          room_number: row.room?.room_number || '—',
        }))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
      return historyResponse(res, range, entries);
    }
    const owned = await require('../helpers/hostelAccess').listableHostelIds(req);
    if (owned) {
      const { getModelsForHostels } = require('../helpers/hostelContext');
      const { mapLimit } = require('../utils/mapLimit');
      const requested = req.query.hostelId ? Number(req.query.hostelId) : null;
      const ids = requested ? (owned.includes(requested) ? [requested] : []) : owned;
      const contexts = (await getModelsForHostels(ids)).filter((ctx) => ctx.hostel);
      const entries = (await mapLimit(contexts, (ctx) => historyEntriesForHostel(ctx, range))).flat();
      entries.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      return historyResponse(res, range, entries);
    }
    const hostelWhere = req.query.hostelId ? { hostel_id: Number(req.query.hostelId) } : {};
    await require('../services/rentLedger').backfillRentLedger(require('../models'));

    const txns = await FinanceTransaction.findAll({
      where: {
        ...hostelWhere,
        type: 'income',
        reference_type: 'rent_payment',
        transaction_date: { [Op.between]: range },
      },
      order: [['transaction_date', 'DESC'], ['id', 'DESC']],
    });
    const txnPaymentIds = [...new Set(txns.map((ft) => ft.reference_id).filter(Boolean))];
    const payments = txnPaymentIds.length
      ? await RentPayment.findAll({ where: { id: { [Op.in]: txnPaymentIds } }, include: LIST_INCLUDES() })
      : [];
    const byId = new Map(payments.map((p) => [p.id, p]));

    const entries = txns.map((ft) => {
      const p = byId.get(ft.reference_id);
      const desc = ft.description || '';
      const methodMatch = /\(([^)]+)\)/.exec(desc);
      const refMatch = / - Ref (.+)$/.exec(desc);
      return {
        id: `t${ft.id}`,
        date: ft.transaction_date,
        amount: Number(ft.amount) || 0,
        method: (methodMatch && METHOD_BY_LABEL[methodMatch[1]]) || p?.payment_method || 'cash',
        reference: refMatch ? refMatch[1] : (p?.payment_reference || ''),
        type: desc.startsWith('Registration') ? 'Registration' : 'Rent',
        ...invoiceInfo(p),
      };
    }).sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const byMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, { amount: 0, count: 0 }]));
    entries.forEach((entry) => {
      const bucket = byMethod[entry.method] || (byMethod[entry.method] = { amount: 0, count: 0 });
      bucket.amount += entry.amount;
      bucket.count += 1;
    });

    return success(res, {
      from: range[0],
      to: range[1],
      entries,
      summary: {
        total: entries.reduce((sum, entry) => sum + entry.amount, 0),
        count: entries.length,
        by_method: byMethod,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Unpaid invoices grouped by how close/far they are from the due date:
 * reminder = due today or within the next 2 days, pending = 1-3 days late (grace), overdue = more than 3 days late.
 */
exports.getDueTracker = async (req, res, next) => {
  try {
    // Run rent cycle in the background so list requests don't block on N+1 invoice generation.
    runRentCycle().catch(() => {});
    const { liveHostelsFor, listRent } = require('../services/liveScope');
    const scope = await liveHostelsFor(req);
    let rows;
    if (scope) {
      ({ rows } = await listRent(scope, { hostelId: req.query.hostelId, status: 'unpaid' }, { all: true }));
    } else {
    const where = { status: { [Op.in]: UNPAID_STATUSES } };
    if (req.query.hostelId) where.hostel_id = Number(req.query.hostelId);
    await require('../helpers/hostelAccess').applyHostelScope(req, where);

    rows = await require('../helpers/deskDb').listAcross(req, 'RentPayment', (ctx) => ({
      where,
      include: [
        ctx.models.Tenant ? { model: ctx.models.Tenant, as: 'tenant', required: false } : null,
        ctx.models.Hostel ? { model: ctx.models.Hostel, as: 'hostel', attributes: ['id', 'name'], required: false } : null,
        ctx.models.Room ? { model: ctx.models.Room, as: 'room', attributes: ['id', 'room_number'], required: false } : null,
      ].filter(Boolean),
      order: [['due_date', 'ASC']],
    }));
    }
    rows.sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')));
    const today = dayjs().startOf('day');
    const buckets = { reminder: [], pending: [], overdue: [] };
    const byTenant = new Map();

    rows.forEach((p) => {
      const total = Number(p.total_amount) || 0;
      const paid = Number(p.paid_amount) || 0;
      const balance = Math.round((total - paid) * 100) / 100;
      if (balance <= 0 || !p.due_date) return;

      const daysPastDue = today.diff(dayjs(p.due_date).startOf('day'), 'day');
      let bucket = null;
      if (daysPastDue > PENDING_GRACE_DAYS) bucket = 'overdue';
      else if (daysPastDue >= 1) bucket = 'pending';
      else if (daysPastDue >= -REMINDER_DAYS) bucket = 'reminder';
      if (!bucket) return;

      if (daysPastDue >= 1) {
        const stats = byTenant.get(p.tenant_id) || { months: 0, amount: 0, oldest: p.due_date };
        stats.months += 1;
        stats.amount = round2(stats.amount + balance);
        if (p.due_date < stats.oldest) stats.oldest = p.due_date;
        byTenant.set(p.tenant_id, stats);
      }

      buckets[bucket].push({
        id: p.id,
        hostel_id: p.hostel_id,
        tenant_id: p.tenant_id,
        due_date: p.due_date,
        original_due_date: p.original_due_date,
        extension_days: p.extension_days || 0,
        extension_charge: Number(p.extension_charge) || 0,
        status: p.status,
        total_amount: total,
        paid_amount: paid,
        balance,
        days_past_due: daysPastDue,
        months_past_due: today.diff(dayjs(p.due_date).startOf('day'), 'month'),
        days_until_due: Math.max(0, -daysPastDue),
        grace_days_left: bucket === 'pending' ? PENDING_GRACE_DAYS - daysPastDue : null,
        ...invoiceInfo(p),
      });
    });

    Object.values(buckets).flat().forEach((item) => {
      const stats = byTenant.get(item.tenant_id);
      item.tenant_months_due = stats?.months || 0;
      item.tenant_total_due = stats?.amount || 0;
      item.tenant_oldest_due = stats?.oldest || null;
    });

    buckets.overdue.sort((a, b) => b.days_past_due - a.days_past_due);
    const summary = Object.fromEntries(Object.entries(buckets).map(([key, list]) => [
      key,
      { count: list.length, amount: list.reduce((sum, item) => sum + item.balance, 0) },
    ]));

    return success(res, {
      today: today.format('YYYY-MM-DD'),
      grace_days: PENDING_GRACE_DAYS,
      reminder_days: REMINDER_DAYS,
      buckets,
      summary,
    });
  } catch (err) {
    next(err);
  }
};

/** Generic Excel export: { title, columns: [{ header, key, width?, type? }], rows, summary?: [[label, value]] } */
exports.exportExcel = async (req, res, next) => {
  try {
    const ExcelJS = require('exceljs');
    const { title = 'Export', subtitle = '', columns = [], rows = [], summary = [] } = req.body || {};
    if (!Array.isArray(columns) || !columns.length || !Array.isArray(rows)) {
      return error(res, 'Columns and rows are required', 400);
    }
    if (rows.length > 20000) return error(res, 'Too many rows to export', 400);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'VitaStay';
    const sheet = workbook.addWorksheet(String(title).slice(0, 31).replace(/[\\/?*[\]:]/g, '-'));

    sheet.mergeCells(1, 1, 1, columns.length);
    sheet.getCell(1, 1).value = title;
    sheet.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF002D62' } };
    sheet.mergeCells(2, 1, 2, columns.length);
    sheet.getCell(2, 1).value = subtitle || `Generated on ${dayjs().format('DD MMM YYYY, hh:mm A')}`;
    sheet.getCell(2, 1).font = { italic: true, size: 10, color: { argb: 'FF6B7C8F' } };

    let rowIndex = 4;
    if (Array.isArray(summary) && summary.length) {
      summary.forEach(([label, value]) => {
        sheet.getCell(rowIndex, 1).value = label;
        sheet.getCell(rowIndex, 1).font = { bold: true };
        sheet.getCell(rowIndex, 2).value = value;
        rowIndex += 1;
      });
      rowIndex += 1;
    }

    const headerRow = sheet.getRow(rowIndex);
    columns.forEach((col, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = col.header;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002D62' } };
      cell.alignment = { vertical: 'middle' };
      sheet.getColumn(i + 1).width = col.width || Math.max(12, String(col.header).length + 4);
    });
    sheet.views = [{ state: 'frozen', ySplit: rowIndex }];

    rows.forEach((row) => {
      rowIndex += 1;
      const excelRow = sheet.getRow(rowIndex);
      columns.forEach((col, i) => {
        const cell = excelRow.getCell(i + 1);
        const value = row?.[col.key];
        if (col.type === 'currency') {
          cell.value = Number(value) || 0;
          cell.numFmt = '"₹"#,##0.00';
        } else if (col.type === 'number') {
          cell.value = Number(value) || 0;
        } else {
          cell.value = value == null ? '' : String(value);
        }
      });
    });

    const safeName = String(title).replace(/[^\w-]+/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${safeName}_${dayjs().format('YYYY-MM-DD')}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
};

exports.getPending = async (req, res, next) => {
  try {
    const where = { status: { [Op.in]: ['pending', 'partial', 'overdue'] } };
    await require('../helpers/hostelAccess').applyHostelScope(req, where);

    const payments = await RentPayment.findAll({
      where,
      include: [{ model: Tenant, as: 'tenant', include: [{ model: User, as: 'user', attributes: ['first_name', 'last_name', 'phone'] }] }],
      order: [['due_date', 'ASC']],
    });

    return success(res, payments);
  } catch (err) {
    next(err);
  }
};

exports.applyCoupon = async (req, res, next) => {
  try {
    const payment = await RentPayment.findByPk(req.params.id);
    if (!payment) return error(res, 'Payment not found', 404);
    const ownership = await assertTenantOwnsRecord(req, res, payment.tenant_id);
    if (ownership.forbidden) return ownership.response;
    if (!UNPAID_STATUSES.includes(payment.status)) return error(res, 'Invoice is not open', 422);
    const { CouponCode, CouponRedemption } = require('../models');
    const code = String(req.body.code || '').trim().toUpperCase();
    const coupon = await CouponCode.findOne({ where: { code, active: true } });
    if (!coupon) return error(res, 'Coupon not found', 404);
    if (coupon.hostel_id && Number(coupon.hostel_id) !== Number(payment.hostel_id)) {
      return error(res, 'Coupon is for another hostel', 422);
    }
    if (Number(coupon.used_count) >= Number(coupon.max_uses)) return error(res, 'Coupon is used up', 422);
    const prior = await CouponRedemption.findOne({
      where: { coupon_id: coupon.id, tenant_id: payment.tenant_id },
    });
    if (prior) return error(res, 'You already used this coupon', 422);
    const base = Number(payment.total_amount);
    const off = coupon.kind === 'percent'
      ? round2(base * Number(coupon.value) / 100)
      : round2(coupon.value);
    const discount = Math.min(off, base);
    await payment.update({
      discount_amount: round2(Number(payment.discount_amount) + discount),
      total_amount: round2(base - discount),
    });
    await CouponRedemption.create({
      coupon_id: coupon.id,
      tenant_id: payment.tenant_id,
      rent_payment_id: payment.id,
      amount: discount,
    });
    await coupon.increment('used_count');
    return success(res, payment, 'Coupon applied');
  } catch (err) {
    next(err);
  }
};
