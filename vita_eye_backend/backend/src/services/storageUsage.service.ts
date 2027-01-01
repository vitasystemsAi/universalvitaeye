import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveStorage } from './evidence.service';

const TTL_MS = 30_000;
const cache = new Map<string, { value: Promise<number>; at: number }>();

/**
 * Bytes used by one organization's private evidence prefix. Missing directories count as zero.
 * Measuring walks every evidence file and is asked for on each detection, so the answer is kept
 * for 30 seconds and shared by callers that ask at the same time.
 */
export async function organizationStorageBytes(organizationId: string): Promise<number> {
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return 0;
  const hit = cache.get(organizationId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = measure(organizationId);
  const entry = { value, at: Date.now() };
  cache.set(organizationId, entry);
  value.catch(() => { if (cache.get(organizationId) === entry) cache.delete(organizationId); });
  return value;
}

async function measure(organizationId: string): Promise<number> {
  const root = resolveStorage(organizationId);
  let total = 0;
  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) total += (await fs.stat(child)).size;
    }
  }
  await walk(root);
  return total;
}
