/** Online while the reader has called in during its normal one-minute upload cycle. */
const OFFLINE_AFTER_MS = 10 * 60 * 1000;
/** A command still waiting after this is not the usual next-poll delay. */
const STUCK_AFTER_MS = 10 * 60 * 1000;

const readerOffline = (lastSeenAt, now = Date.now()) => {
  if (!lastSeenAt) return true;
  const seen = new Date(lastSeenAt).getTime();
  if (!Number.isFinite(seen)) return true;
  return now - seen > OFFLINE_AFTER_MS;
};

const commandStuck = (row, now = Date.now()) => {
  if (!row) return false;
  if (row.state === 'failed') return true;
  if (row.state !== 'pending') return false;
  const updated = new Date(row.updated_at || row.updatedAt || row.created_at || row.createdAt).getTime();
  if (!Number.isFinite(updated)) return false;
  return now - updated > STUCK_AFTER_MS;
};

const slotOf = (body) => {
  const text = String(body || '');
  const table = text.match(/^DATA (?:UPDATE|DELETE|QUERY) (\w+)/i)?.[1]?.toLowerCase() || text.slice(0, 32);
  return `${table}:${text.match(/\bPIN=(\d+)/i)?.[1] || ''}`;
};
const isDoorBody = (body) => /^DATA (?:UPDATE|DELETE) userauthorize\b/i.test(String(body || ''));

/**
 * Only commands someone must act on. A failed row that a newer command replaced was cancelled or sent
 * again, and a reader with no door table refuses every door command but follows the user record.
 */
const commandsNeedingAttention = (rows, { doorReaders = new Set(), now = Date.now() } = {}) => {
  const latest = new Map();
  (rows || []).forEach((row) => {
    if (isDoorBody(row.body) && !doorReaders.has(row.device_id)) return;
    const key = `${row.device_id}:${slotOf(row.body)}`;
    if (!latest.has(key) || row.id > latest.get(key).id) latest.set(key, row);
  });
  return [...latest.values()].filter((row) => commandStuck(row, now)).sort((a, b) => b.id - a.id);
};

module.exports = {
  commandsNeedingAttention,
  OFFLINE_AFTER_MS,
  STUCK_AFTER_MS,
  readerOffline,
  commandStuck,
};
