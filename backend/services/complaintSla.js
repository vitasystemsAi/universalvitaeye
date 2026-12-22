/**
 * BIC-061 — complaint due-by from priority. Overdue is computed, not stored.
 */
const dayjs = require('dayjs');

const HOURS = { urgent: 4, high: 24, medium: 72, low: 168 };

const dueByFor = (priority, from = new Date()) => dayjs(from).add(HOURS[priority] || HOURS.medium, 'hour').toDate();

const isOverdue = (complaint, now = new Date()) => {
  if (!complaint?.due_by) return false;
  if (['resolved', 'closed', 'rejected'].includes(complaint.status)) return false;
  return new Date(complaint.due_by) < now;
};

const decorate = (row) => {
  const json = typeof row.toJSON === 'function' ? row.toJSON() : { ...row };
  json.overdue = isOverdue(json);
  json.sla_hours = HOURS[json.priority] || HOURS.medium;
  return json;
};

const notifyTenant = async (complaint, message) => {
  const { Tenant, Notification } = require('../models');
  const tenant = await Tenant.findByPk(complaint.tenant_id);
  if (!tenant?.user_id) return;
  await Notification.create({
    user_id: tenant.user_id,
    title: `Complaint · ${complaint.title}`,
    message,
    type: 'complaint',
    data: { kind: 'complaint_sla', complaint_id: complaint.id, status: complaint.status },
  }).catch(() => null);
};

module.exports = { HOURS, dueByFor, isOverdue, decorate, notifyTenant };
