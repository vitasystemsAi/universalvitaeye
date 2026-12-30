import { logger } from '../config/logger';
import { redis } from '../config/redis';

const key = (personId: string) => `vita:suspension:${personId}`;
const KEEP_SECONDS = 7 * 24 * 3600;

/** Vita Stay's hold reason, refreshed on every sync. Losing it only makes the label less specific. */
export async function rememberSuspension(personId: string, status: string | null | undefined, reason: string | null | undefined) {
  try {
    if (status === 'SUSPENDED' && reason) await redis.set(key(personId), String(reason).slice(0, 255), 'EX', KEEP_SECONDS);
    else if (status && status !== 'SUSPENDED') await redis.del(key(personId));
  } catch (err) {
    logger.warn({ err: (err as Error).message, personId }, 'Suspension reason not stored');
  }
}

export async function suspensionReason(personId: string): Promise<string | null> {
  return redis.get(key(personId)).catch(() => null);
}
