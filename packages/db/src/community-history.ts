import { recordActivity, signedAt } from './activity.js';
import { sql } from 'drizzle-orm';
import type { CommunityHistoryTask } from '@gacha/contracts';
import type { DatabaseConnection, SqlExecutor } from './types.js';

export const COMMUNITY_HISTORY_LIMIT = 100;
const prefix = 'community-history:';
function entries(raw: string | undefined): CommunityHistoryTask[] {
  if (!raw) return [];
  const value = JSON.parse(raw) as { version: number; entries: CommunityHistoryTask[] };
  if (value.version !== 1 || !Array.isArray(value.entries)) throw new Error('Invalid community history');
  return value.entries;
}
/** Bounded owner-scoped journal; it contains projected status data, never credentials. */
export function communityHistoryRepository(connection: DatabaseConnection) {
  const load = async (tx: SqlExecutor, owner: string) => entries((await tx.query<{ payload_json: string }>(sql`
    SELECT s.payload_json FROM shared_snapshots s JOIN users u ON s.key=(${prefix} || u.id) WHERE u.id=${owner}`))[0]?.payload_json);
  const write = async (tx: SqlExecutor, owner: string, items: CommunityHistoryTask[]) => {
    const payload = JSON.stringify({ version: 1, entries: items });
    await tx.execute(sql`INSERT INTO shared_snapshots (key,payload_json) VALUES (${prefix + owner},${payload})
      ON CONFLICT (key) DO UPDATE SET payload_json=excluded.payload_json`);
  };
  return {
    list: (owner: string) => load(connection.executor, owner),
    save: (owner: string, entry: CommunityHistoryTask) => connection.transaction(async (tx) => {
      if (connection.kind === 'postgres') await tx.execute(sql`SELECT pg_advisory_xact_lock(72407001, hashtext(${owner}))`);
      if (!(await tx.query(sql`SELECT id FROM users WHERE id=${owner}`)).length) return;
      const items = await load(tx, owner), previous = items.find((item) => item.id === entry.id);
      // A queued snapshot can arrive after a very fast completion. Never regress terminal state.
      if (previous && !['queued', 'running'].includes(previous.status) && ['queued', 'running'].includes(entry.status)) return;
      const order = (a: CommunityHistoryTask, b: CommunityHistoryTask) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
      const sorted = [...items.filter((item) => item.id !== entry.id), entry].sort(order);
      const active = (item: CommunityHistoryTask) => ['queued', 'running'].includes(item.status);
      const next = [...sorted.filter(active), ...sorted.filter((item) => !active(item))].slice(0, COMMUNITY_HISTORY_LIMIT).sort(order);
      await write(tx, owner, next);
      const at = signedAt(entry);
      if (at) await recordActivity(tx, owner, 'checkin', at);
    }),
    async recover(timestamp: string) {
      const owners = await connection.executor.query<{ id: string }>(sql`SELECT u.id FROM users u JOIN shared_snapshots s ON s.key=(${prefix} || u.id)`);
      for (const { id } of owners) await connection.transaction(async (tx) => {
        if (connection.kind === 'postgres') await tx.execute(sql`SELECT pg_advisory_xact_lock(72407001, hashtext(${id}))`);
        const items = await load(tx, id);
        if (items.some((item) => ['queued', 'running'].includes(item.status))) await write(tx, id, items.map((item) => ['queued', 'running'].includes(item.status)
          ? { ...item, status: 'interrupted', finishedAt: timestamp, failure: { code: 'SERVER_RESTARTED' } } : item));
      });
    },
  };
}
