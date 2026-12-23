const { Op } = require('sequelize');
const dayjs = require('dayjs');
const logger = require('../config/logger');
const { generateReceiptNumber, generateInvoiceNumber } = require('../helpers/token');

/** Invoices are raised this many days before the due date so they appear in Reminders. */
const GENERATE_AHEAD_DAYS = 2;
const MAX_BACKFILL_MONTHS = 12;
const MIN_RUN_INTERVAL_MS = 10 * 60 * 1000;
const SCHEDULE_INTERVAL_MS = 60 * 60 * 1000;

/** Same day-of-month as `day` in the month of `date`, clamped to the month's last day (31 → 28/29/30). */
const alignToDay = (date, day) => {
  const month = dayjs(date).startOf('month');
  return month.date(Math.min(day, month.daysInMonth()));
};

/** First billing date on `day` strictly after `date`. */
const nextCycleAfter = (date, day) => {
  const d = dayjs(date).startOf('day');
  const sameMonth = alignToDay(d, day);
  return sameMonth.isAfter(d) ? sameMonth : alignToDay(d.add(1, 'month'), day);
};

const billingDayOf = (tenant) => {
  if (tenant.rent_due_day) return Number(tenant.rent_due_day);
  return tenant.move_in_date ? dayjs(tenant.move_in_date).date() : null;
};

const isUniqueViolation = (err) => err?.name === 'SequelizeUniqueConstraintError';

const createCycleInvoice = async (db, tenant, dueDate, day) => {
  const periodEnd = nextCycleAfter(dueDate, day).subtract(1, 'day');
  const rent = Number(tenant.monthly_rent) || 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await db.RentPayment.create({
        tenant_id: tenant.id,
        hostel_id: tenant.hostel_id,
        room_id: tenant.room_id,
        amount: rent,
        total_amount: rent,
        paid_amount: 0,
        due_date: dueDate.format('YYYY-MM-DD'),
        month_year: dueDate.format('YYYY-MM'),
        status: 'pending',
        invoice_number: generateInvoiceNumber(),
        receipt_number: generateReceiptNumber(),
        notes: `Monthly rent for ${dueDate.format('DD MMM YYYY')} – ${periodEnd.format('DD MMM YYYY')}`,
      });
    } catch (err) {
      if (!isUniqueViolation(err) || attempt === 4) throw err;
    }
  }
  return null;
};

/**
 * Raise every rent invoice that has come due (up to GENERATE_AHEAD_DAYS ahead) for active tenants
 * in one database. Safe to run repeatedly: a tenant never gets two invoices for the same month.
 */
const generateForDatabase = async (db, today = dayjs()) => {
  const horizon = dayjs(today).startOf('day').add(GENERATE_AHEAD_DAYS, 'day');
  const backfillLimit = dayjs(today).startOf('day').subtract(MAX_BACKFILL_MONTHS, 'month');
  const tenants = await db.Tenant.findAll({
    where: { status: 'active', monthly_rent: { [Op.gt]: 0 }, move_in_date: { [Op.ne]: null } },
  });

  let created = 0;
  for (const tenant of tenants) {
    const day = billingDayOf(tenant);
    if (!day) continue;

    let next = tenant.next_rent_due_date ? dayjs(tenant.next_rent_due_date) : null;
    if (!next) {
      const latest = await db.RentPayment.max('due_date', {
        where: { tenant_id: tenant.id, status: { [Op.ne]: 'cancelled' } },
      });
      next = latest ? nextCycleAfter(latest, day) : alignToDay(tenant.move_in_date, day);
    }
    while (next.isBefore(backfillLimit)) next = nextCycleAfter(next, day);

    while (!next.isAfter(horizon)) {
      const monthYear = next.format('YYYY-MM');
      const exists = await db.RentPayment.count({
        where: { tenant_id: tenant.id, month_year: monthYear, status: { [Op.ne]: 'cancelled' } },
      });
      if (!exists) {
        await createCycleInvoice(db, tenant, next, day);
        created += 1;
      }
      next = nextCycleAfter(next, day);
    }

    const nextStr = next.format('YYYY-MM-DD');
    if (Number(tenant.rent_due_day) !== day || tenant.next_rent_due_date !== nextStr) {
      await tenant.update({ rent_due_day: day, next_rent_due_date: nextStr });
    }
  }
  return created;
};

let running = null;
let lastRunAt = 0;

/** Generate due invoices in the master DB and every branch DB. Throttled unless `force`. */
const runRentCycle = ({ force = false } = {}) => {
  if (running) return running;
  if (!force && Date.now() - lastRunAt < MIN_RUN_INTERVAL_MS) return Promise.resolve(0);

  running = (async () => {
    const masterDb = require('../models');
    const { getHostelConnection } = require('./hostelDatabase');
    let total = await generateForDatabase(masterDb);

    const branches = await masterDb.Hostel.findAll({ attributes: ['id', 'database_name'] });
    for (const hostel of branches.filter((h) => h.database_name)) {
      try {
        const conn = await getHostelConnection(hostel.database_name);
        total += await generateForDatabase(conn.models);
      } catch (err) {
        logger.warn(`Rent cycle skipped for ${hostel.database_name}: ${err.message}`);
      }
    }
    if (total) logger.info(`Rent cycle: raised ${total} monthly invoice(s)`);
    return total;
  })().finally(() => {
    running = null;
    lastRunAt = Date.now();
  });
  return running;
};

const startRentCycleScheduler = () => {
  const run = () => runRentCycle({ force: true }).catch((err) => logger.error(`Rent cycle failed: ${err.message}`));
  run();
  setInterval(run, SCHEDULE_INTERVAL_MS).unref();
};

module.exports = {
  GENERATE_AHEAD_DAYS,
  alignToDay,
  nextCycleAfter,
  billingDayOf,
  generateForDatabase,
  runRentCycle,
  startRentCycleScheduler,
};
