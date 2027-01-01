/**
 * Run `fn` over `items` a few at a time and keep the results in order.
 * Each PG has its own database, so reads for many PGs cannot be one query; this stops them queueing.
 */
const PG_CONCURRENCY = 4;

const mapLimit = async (items, fn, limit = PG_CONCURRENCY) => {
  const list = [...items];
  const out = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const index = next;
      next += 1;
      out[index] = await fn(list[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
};

module.exports = { mapLimit, PG_CONCURRENCY };
