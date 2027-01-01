/**
 * Small in-process cache for rows that rarely change (plans, settings, city lists).
 * `clearOn` empties it when a model is written here. With several server processes the others
 * catch up when the entry expires, so never keep permissions, money or bed counts in it.
 */
const WRITE_HOOKS = [
  'afterCreate', 'afterUpdate', 'afterDestroy', 'afterRestore', 'afterUpsert',
  'afterBulkCreate', 'afterBulkUpdate', 'afterBulkDestroy', 'afterBulkRestore',
];

const createTtlCache = ({ ttlMs = 60 * 1000, max = 500 } = {}) => {
  const entries = new Map();
  let generation = 0;

  const clear = () => {
    generation += 1;
    entries.clear();
  };

  /** Callers must treat the value as read-only: it is shared. */
  const get = (key, load) => {
    const hit = entries.get(key);
    if (hit && hit.expires > Date.now()) return hit.promise;
    const startedAt = generation;
    const promise = Promise.resolve().then(load);
    if (entries.size >= max) entries.delete(entries.keys().next().value);
    const entry = { promise, expires: Date.now() + ttlMs };
    entries.set(key, entry);
    promise.then(
      () => { if (startedAt !== generation && entries.get(key) === entry) entries.delete(key); },
      () => { if (entries.get(key) === entry) entries.delete(key); },
    );
    return promise;
  };

  const clearOn = (...models) => {
    models.forEach((model) => WRITE_HOOKS.forEach((hook) => {
      model.addHook(hook, (...args) => {
        clear();
        // Inside a transaction the old row is still visible until commit, so clear again then.
        const options = args.find((arg) => arg && arg.transaction);
        options?.transaction?.afterCommit?.(clear);
      });
    }));
  };

  return { get, clear, clearOn };
};

module.exports = { createTtlCache };
