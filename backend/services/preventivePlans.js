/**
 * BIC-062 — raise a maintenance ticket when a plan is inside its lead window, then roll next_on.
 */
const dayjs = require('dayjs');
const logger = require('../config/logger');

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const createPlan = async ({ hostelId, body }) => {
  const every = Math.floor(Number(body.every_days));
  if (!(every >= 1 && every <= 3650)) httpError(422, 'every_days must be at least 1');
  if (body.next_on && !dayjs(body.next_on).isValid()) httpError(422, 'Enter a valid date');
  const { PreventivePlan } = require('../models');
  return PreventivePlan.create({
    hostel_id: hostelId,
    name: String(body.name || '').trim().slice(0, 120) || 'Service',
    kind: ['ac', 'ro', 'pest', 'tank', 'fire', 'other'].includes(body.kind) ? body.kind : 'other',
    every_days: every,
    lead_days: Number(body.lead_days) >= 0 ? Math.floor(Number(body.lead_days)) : 3,
    next_on: body.next_on ? dayjs(body.next_on).format('YYYY-MM-DD') : require('./gateSync').indiaDate(),
  });
};

/** Raise one job for each plan that is close to its date, in the PG's own records. */
const runDue = async (today = dayjs(require('./gateSync').indiaDate())) => {
  const { PreventivePlan, Hostel } = require('../models');
  const { getModelsForHostel } = require('../helpers/hostelContext');
  const plans = await PreventivePlan.findAll({ where: { active: true } });
  const hostels = plans.length
    ? await Hostel.findAll({ where: { id: [...new Set(plans.map((plan) => plan.hostel_id))] } })
    : [];
  const hostelById = new Map(hostels.map((hostel) => [Number(hostel.id), hostel]));
  let created = 0;
  for (const plan of plans) {
    try {
      const openFrom = dayjs(today).add(plan.lead_days, 'day');
      if (dayjs(plan.next_on).isAfter(openFrom, 'day')) continue;
      const hostel = hostelById.get(Number(plan.hostel_id));
      if (!hostel) continue;
      const servicedOn = plan.next_on;
      // Catch up to a future date, so a plan that slept for months raises one job and not many.
      let next = dayjs(servicedOn).add(plan.every_days, 'day');
      while (!next.isAfter(dayjs(today), 'day')) next = next.add(plan.every_days, 'day');
      const [claimed] = await PreventivePlan.update(
        { next_on: next.format('YYYY-MM-DD') },
        { where: { id: plan.id, next_on: servicedOn } },
      );
      if (!claimed) continue;
      try {
        const { models } = await getModelsForHostel(hostel);
        await models.Maintenance.create({
          hostel_id: plan.hostel_id,
          type: 'other',
          title: plan.name,
          description: `Preventive ${plan.kind} every ${plan.every_days} days`,
          status: 'scheduled',
          priority: 'medium',
          scheduled_date: servicedOn,
          created_by: hostel.owner_id,
          notes: `preventive_plan:${plan.id}`,
        });
      } catch (err) {
        await PreventivePlan.update({ next_on: servicedOn }, { where: { id: plan.id } });
        throw err;
      }
      created += 1;
      await require('./deskNotify').notifyManagers(hostel.id, 'maintenance', {
        title: 'Servicing is due', message: `${plan.name} on ${dayjs(servicedOn).format('DD/MM/YYYY')}`, type: 'maintenance', data: { kind: 'plan_due' },
      });
    } catch (err) {
      logger.warn(`Repeat servicing ${plan.id} skipped: ${err.message}`);
    }
  }
  return { created };
};

let timer = null;
const startPreventiveSchedule = () => {
  if (timer) return;
  const run = () => runDue().catch((err) => logger.warn(`Repeat servicing failed: ${err.message}`));
  setTimeout(run, 20 * 1000).unref();
  timer = setInterval(run, 6 * 60 * 60 * 1000);
  timer.unref();
};

module.exports = { createPlan, runDue, startPreventiveSchedule };
