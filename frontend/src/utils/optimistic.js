/**
 * Show the result of a click at once, then save it. If saving fails, `undo` puts the screen back
 * and the error is thrown so the caller can show it.
 *
 * Use it only for changes that are harmless to take back (read, saved, status labels). Money, gate
 * access, deletes, bookings and logins must wait for the server's answer.
 *
 * Clicks with the same `key` are sent one after another, so a quick second click cannot overtake
 * the first. `undo` must only take back its own change, because a later click may already be shown.
 */
const queues = new Map();

export const isSettled = (key) => !queues.has(key);

export const optimistic = async ({ key, apply, send, undo }) => {
  apply();
  const before = key ? queues.get(key) : null;
  const work = before ? before.then(send) : Promise.resolve().then(send);
  const tail = work.then(() => {}, () => {});
  if (key) queues.set(key, tail);
  try {
    return await work;
  } catch (err) {
    undo?.(err);
    throw err;
  } finally {
    if (key && queues.get(key) === tail) queues.delete(key);
  }
};

/** Copy of `rows` where the row with this id has `patch`. */
export const patchRow = (rows, id, patch, idKey = 'id') => rows.map(
  (row) => (row[idKey] === id ? { ...row, ...patch } : row),
);

/** Takes back `patch` on one row, but only the fields nobody has changed since. */
export const unpatchRow = (rows, before, patch, idKey = 'id') => rows.map((row) => {
  if (row[idKey] !== before[idKey]) return row;
  const next = { ...row };
  Object.keys(patch).forEach((field) => { if (next[field] === patch[field]) next[field] = before[field]; });
  return next;
});
