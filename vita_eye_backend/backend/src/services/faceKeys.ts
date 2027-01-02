import { logger } from '../config/logger';
import { redis } from '../config/redis';

/**
 * Which sightings are the same unregistered person. Kept in Redis because it only matters for the
 * current day: a lost key means that sighting is shown as a card of its own, nothing more.
 */
const KEEP_SEC = 2 * 24 * 3600;
const READ_TIMEOUT_MS = 1500;
const READ_BATCH = 1000;

const keyOf = (eventId: string) => `vita:face:event:${eventId}`;

export function rememberFaceKey(eventId: string, faceKey: string) {
  redis.set(keyOf(eventId), faceKey, 'EX', KEEP_SEC).catch((err: Error) => logger.warn({ err: err.message, eventId }, 'Face key not stored'));
}

/** Face keys by event id. Events without one, or all of them when Redis does not answer, are left out. */
export async function readFaceKeys(eventIds: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!eventIds.length) return found;
  const read = async () => {
    for (let i = 0; i < eventIds.length; i += READ_BATCH) {
      const ids = eventIds.slice(i, i + READ_BATCH);
      const values = await redis.mget(ids.map(keyOf));
      ids.forEach((id, n) => values[n] && found.set(id, values[n]));
    }
  };
  // The client waits for a lost connection without a limit, and the screen must not wait with it.
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Redis did not answer')), READ_TIMEOUT_MS);
  });
  try {
    await Promise.race([read(), timeout]);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Face keys unavailable; sightings are shown one by one');
  } finally {
    clearTimeout(timer);
  }
  return new Map(found);
}
