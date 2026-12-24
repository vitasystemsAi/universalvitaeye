const applyNoticePeriod = (payload) => {
  if (!payload) return payload;
  const hasChoice = payload.notice_period_unit != null || payload.notice_period_value != null;
  if (!hasChoice) return payload;
  const unit = payload.notice_period_unit === 'days' ? 'days' : 'months';
  const raw = payload.notice_period_value ?? (unit === 'days' ? payload.notice_period_days : payload.notice_period_months);
  const value = Math.max(0, parseInt(raw, 10) || 0);
  payload.notice_period_unit = unit;
  if (unit === 'days') {
    payload.notice_period_days = value;
    payload.notice_period_months = 0;
  } else {
    payload.notice_period_months = value;
    payload.notice_period_days = null;
  }
  delete payload.notice_period_value;
  return payload;
};

const noticePeriodOf = (hostel) => {
  if (hostel?.notice_period_unit === 'days') {
    const amount = Math.max(0, Number(hostel.notice_period_days) || 0);
    return { amount, unit: 'day', label: `${amount} day${amount === 1 ? '' : 's'}` };
  }
  const months = hostel?.notice_period_months == null || hostel.notice_period_months === ''
    ? 1
    : Number(hostel.notice_period_months);
  const amount = Number.isFinite(months) ? months : 1;
  return { amount, unit: 'month', label: `${amount} month${amount === 1 ? '' : 's'}` };
};

module.exports = { applyNoticePeriod, noticePeriodOf };
