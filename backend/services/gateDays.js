const dayjs = require('dayjs');

const clock = (value) => dayjs(value).format('hh:mm:ss a');

const spanLabel = (first, last) => {
  const mins = Math.max(0, dayjs(last).diff(dayjs(first), 'minute'));
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours && rest) return `${hours}h ${rest}m active`;
  if (hours) return `${hours}h active`;
  return `${rest}m active`;
};

/** Group gate punches into one row per calendar day, newest day first. */
const groupScansByDay = (scans) => {
  const buckets = new Map();
  for (const scan of scans || []) {
    const at = dayjs(scan.scanned_at);
    if (!at.isValid()) continue;
    const key = at.format('YYYY-MM-DD');
    const row = buckets.get(key) || { date: key, events: [], device: '', serial: '' };
    row.events.push({
      at: at.toISOString(),
      result: scan.result || '',
    });
    row.device = scan.device_name || scan.device?.name || row.device;
    row.serial = scan.device_serial || scan.device?.serial || row.serial;
    buckets.set(key, row);
  }

  const days = [...buckets.values()].map((row) => {
    const events = [...row.events].sort((a, b) => (a.at < b.at ? -1 : 1));
    const first = events[0].at;
    const last = events[events.length - 1].at;
    return {
      date: row.date,
      label: dayjs(first).format('ddd, DD MMM, YYYY'),
      punches: events.length,
      first_in: clock(first),
      last_out: clock(last),
      span: spanLabel(first, last),
      device: row.device,
      serial: row.serial,
      events: events.map((event) => ({ time: clock(event.at), result: event.result })),
    };
  }).sort((a, b) => (a.date < b.date ? 1 : -1));

  const latest = days[0];
  return {
    days,
    totals: {
      punches: days.reduce((sum, day) => sum + day.punches, 0),
      active_days: days.length,
      latest_label: latest ? `${dayjs(latest.date).format('DD MMM')}, ${latest.last_out}` : null,
    },
  };
};

module.exports = { groupScansByDay, spanLabel };
