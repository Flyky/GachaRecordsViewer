import { sql } from 'drizzle-orm';
import type { CommunityHistoryTask } from '@gacha/contracts';
import type { SqlExecutor } from './types.js';

// All event times are UTC ISO strings. A late completion must not move the clock backwards.
export async function recordActivity(tx: SqlExecutor, owner: string, event: 'login' | 'refresh' | 'checkin', at: string) {
  const column = sql.identifier(`last_${event}_at`);
  await tx.execute(sql`UPDATE users SET ${column}=${at} WHERE id=${owner} AND (${column} IS NULL OR ${column}<${at})`);
}

export function signedAt(entry: CommunityHistoryTask) {
  return entry?.kind === 'checkin' && entry.finishedAt && entry.counts?.signed && entry.counts.signed > 0
    ? entry.finishedAt : null;
}
