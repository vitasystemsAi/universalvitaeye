/**
 * BIC-062 — raise a maintenance ticket when a plan is inside its lead window, then roll next_on.
 */
const dayjs = require('dayjs');

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const createPlan = async ({ hostelId, body }) => {
  const every = Number(body.every_days);
  if (!(every >= 1)) httpError(422, 'every_days must be at least 1');
  const { PreventivePlan } = require('../models');
  return PreventivePlan.create({
    hostel_id: hostelId,
    name: String(body.name || '').trim().slice(0, 120) || 'Service',
    kind: ['ac', 'ro', 'pest', 'tank', 'fire', 'other'].includes(body.kind) ? body.kind : 'other',
    every_days: every,
    lead_days: Number(body.lead_days) >= 0 ? Number(body.lead_days) : 3,
    next_on: body.next_on || dayjs().format('YYYY-MM-DD'),
  });
};

const runDue = async (today = dayjs()) => {
  const { PreventivePlan, Maintenance, Hostel } = require('../models');
  const plans = await PreventivePlan.findAll({ where: { active: true } });
  let created = 0;
  for (const plan of plans) {
    const openFrom = dayjs(today).add(plan.lead_days, 'day');
    if (dayjs(plan.next_on).isAfter(openFrom, 'day')) continue;
    const hostel = await Hostel.findByPk(plan.hostel_id);
    if (!hostel) continue;
    await Maintenance.create({
      hostel_id: plan.hostel_id,
      type: 'other',
      title: plan.name,
      description: `Preventive ${plan.kind} every ${plan.every_days} days`,
      status: 'scheduled',
      priority: 'medium',
      scheduled_date: plan.next_on,
      created_by: hostel.owner_id,
      notes: `preventive_plan:${plan.id}`,
    });
    await plan.update({
      next_on: dayjs(plan.next_on).add(plan.every_days, 'day').format('YYYY-MM-DD'),
    });
    created += 1;
  }
  return { created };
};

module.exports = { createPlan, runDue };
