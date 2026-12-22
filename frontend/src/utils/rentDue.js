import dayjs from 'dayjs';

const onJoinDay = (date, day) => {
  const month = dayjs(date).startOf('month');
  return month.date(Math.min(day, month.daysInMonth()));
};

/** Next rent date on the same day of the month as the joining date. */
export function nextRentDueDate(tenant, today = dayjs()) {
  const join = tenant?.move_in_date ? dayjs(tenant.move_in_date) : null;
  const day = join?.isValid() ? join.date() : (Number(tenant?.rent_due_day) || null);
  if (!day) return null;
  const now = dayjs(today).startOf('day');
  let cursor = join?.isValid() ? join.startOf('day') : onJoinDay(now, day);
  if (cursor.isAfter(now)) return cursor;
  for (let i = 0; i < 240 && !cursor.isAfter(now); i += 1) {
    const next = cursor.add(1, 'month');
    cursor = next.date(Math.min(day, next.daysInMonth()));
  }
  return cursor;
}

export function rentDueLabel(tenant, today = dayjs()) {
  const due = nextRentDueDate(tenant, today);
  if (!due) return null;
  const now = dayjs(today).startOf('day');
  return {
    text: due.format('DD/MM/YYYY'),
    due: !due.isAfter(now),
  };
}
