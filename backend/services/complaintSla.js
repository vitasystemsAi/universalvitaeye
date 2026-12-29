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

module.exports = { HOURS, dueByFor, isOverdue, decorate };
