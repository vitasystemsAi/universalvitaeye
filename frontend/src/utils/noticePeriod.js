export const noticePeriodLabel = (source) => {
  if (!source) return '—';
  if (source.notice_period_unit === 'days') {
    const days = Number(source.notice_period_days);
    if (!Number.isFinite(days)) return '—';
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  const months = source.notice_period_months;
  if (months == null || months === '') return '—';
  const amount = Number(months);
  if (!Number.isFinite(amount)) return '—';
  return `${amount} month${amount === 1 ? '' : 's'}`;
};
