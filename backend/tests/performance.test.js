/** Speed work: caches must never serve an old value after a write, and lists must not query per row. */
const db = require('../models');
const { createTtlCache } = require('../utils/ttlCache');
const { mapLimit } = require('../utils/mapLimit');

const countQueries = async (fn) => {
  let count = 0;
  const before = db.sequelize.options.logging;
  db.sequelize.options.logging = () => { count += 1; };
  try {
    await fn();
  } finally {
    db.sequelize.options.logging = before;
  }
  return count;
};

describe('mapLimit', () => {
  it('keeps order and never runs more than the limit', async () => {
    let running = 0;
    let most = 0;
    const out = await mapLimit([5, 1, 4, 2, 3], async (n) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, n));
      running -= 1;
      return n * 2;
    }, 2);
    expect(out).toEqual([10, 2, 8, 4, 6]);
    expect(most).toBe(2);
  });
});

describe('ttlCache', () => {
  it('loads once, and does not keep a failure', async () => {
    const cache = createTtlCache();
    const load = jest.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(7);
    await expect(cache.get('a', load)).rejects.toThrow('down');
    await expect(cache.get('a', load)).resolves.toBe(7);
    await expect(cache.get('a', load)).resolves.toBe(7);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('drops a value that was being read while it was cleared', async () => {
    const cache = createTtlCache();
    let release;
    const first = cache.get('a', () => new Promise((resolve) => { release = resolve; }));
    await Promise.resolve();
    cache.clear();
    release('old');
    await first;
    await expect(cache.get('a', async () => 'new')).resolves.toBe('new');
  });

  it('shows new notification settings straight after a save', async () => {
    const { getNotificationSettings } = require('../services/notifySettings');
    const hostel = await db.Hostel.findOne();
    expect((await getNotificationSettings(hostel.id)).rent_reminder_days).toBe(3);
    await db.Setting.upsert({ hostel_id: hostel.id, group: 'notifications', key: 'rent_reminder_days', value: '9', type: 'number' });
    expect((await getNotificationSettings(hostel.id)).rent_reminder_days).toBe(9);
  });

  it('shows a new plan price after the transaction commits', async () => {
    const { listCatalog } = require('../services/ownerPlan');
    await listCatalog();
    await db.sequelize.transaction(async (transaction) => {
      await db.Plan.update({ monthly_inr: 4321 }, { where: { code: 'gold' }, transaction });
      await listCatalog();
    });
    expect(Number((await listCatalog()).find((plan) => plan.code === 'gold').monthly_inr)).toBe(4321);
  });
});

describe('indexes', () => {
  it('adds them once and is safe to run again', async () => {
    const { ensurePerformanceIndexes } = require('../database/migrate-performance-indexes');
    const messages = [];
    expect(await ensurePerformanceIndexes(db.sequelize, (msg) => messages.push(msg))).toBeGreaterThan(20);
    expect(messages.filter((msg) => /skipped/.test(msg))).toEqual([]);
    expect(await ensurePerformanceIndexes(db.sequelize, () => {})).toBe(0);
  });
});

describe('query counts', () => {
  it('reads PG contexts with one hostel query', async () => {
    const { getModelsForHostels } = require('../helpers/hostelContext');
    const ids = (await db.Hostel.findAll({ where: { database_name: null }, attributes: ['id'] })).map((row) => row.id);
    expect(ids.length).toBeGreaterThan(1);
    let contexts;
    const queries = await countQueries(async () => { contexts = await getModelsForHostels([...ids].reverse()); });
    expect(queries).toBe(1);
    expect(contexts.map((ctx) => ctx.hostel.id)).toEqual([...ids].reverse());
  });

  it('does not query once per tenant in the rent cycle when nothing is due', async () => {
    const { generateForDatabase } = require('../services/rentCycle');
    await generateForDatabase(db);
    const active = await db.Tenant.count({ where: { status: 'active' } });
    expect(active).toBeGreaterThan(0);
    let created;
    const queries = await countQueries(async () => { created = await generateForDatabase(db); });
    expect(created).toBe(0);
    expect(queries).toBeLessThanOrEqual(2);
  });
});
