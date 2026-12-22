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
  const updated = new Date(row.updated_at || row.created_at).getTime();
  if (!Number.isFinite(updated)) return false;
  return now - updated > STUCK_AFTER_MS;
};

module.exports = {
  OFFLINE_AFTER_MS,
  STUCK_AFTER_MS,
  readerOffline,
  commandStuck,
};
