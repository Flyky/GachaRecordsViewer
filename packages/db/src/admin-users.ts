import { sql } from 'drizzle-orm';
import type { AdminUserDetail, AdminUserSummary } from '@gacha/contracts';
import type { DatabaseConnection, SqlExecutor } from './types.js';
import { signedAt } from './activity.js';
import { communityHistoryRepository } from './community-history.js';

type SummaryRow = {
  id: string; username: string; created_at: string; is_initial_password: number;
  last_login_at: string | null; community_count: number | string;
  fgo_account_count: number | string; fgo_profile_count: number | string;
};
const columns = sql`u.id, u.username, u.created_at, u.is_initial_password, u.last_login_at,
  (SELECT count(*) FROM community_accounts a WHERE a.owner_id=u.id AND a.provider='cn') AS community_count,
  (SELECT count(*) FROM fgo_accounts a WHERE a.owner_id=u.id) AS fgo_account_count,
  (SELECT count(*) FROM fgo_profiles p WHERE p.owner_id=u.id) AS fgo_profile_count`;
const summary = (row: SummaryRow): AdminUserSummary => ({
  id: row.id, username: row.username, createdAt: row.created_at, isInitialPassword: row.is_initial_password === 1,
  communityCount: Number(row.community_count), lastLoginAt: row.last_login_at,
  fgoAccountCount: Number(row.fgo_account_count), fgoProfileCount: Number(row.fgo_profile_count),
});

// Pre-migration activity can only be recovered where the original task / import still exists.
async function previousRefresh(tx: SqlExecutor, owner: string) {
  const batch = (await tx.query<{ at: string | null }>(sql`SELECT max(created_at) AS at FROM import_batches
    WHERE owner_id=${owner} AND status='completed'`))[0]?.at ?? null;
  const job = (await tx.query<{ progress_json: string }>(sql`SELECT progress_json FROM sync_jobs
    WHERE owner_id=${owner} AND status IN ('completed','partial') ORDER BY created_at DESC LIMIT 1`))[0];
  if (job) {
    try {
      const at: unknown = JSON.parse(job.progress_json).finishedAt;
      if (typeof at === 'string' && Number.isFinite(Date.parse(at)) && (!batch || at > batch)) return new Date(at).toISOString();
    } catch { /* Missing legacy progress cannot establish a refresh time. */ }
  }
  return batch;
}

export function adminUsersRepository(connection: DatabaseConnection) {
  const tx = connection.executor;
  return {
    list: async () => (await tx.query<SummaryRow>(sql`SELECT ${columns} FROM users u ORDER BY u.username`)).map(summary),
    async detail(owner: string): Promise<AdminUserDetail | undefined> {
      const row = (await tx.query<SummaryRow & { last_refresh_at: string | null; last_checkin_at: string | null }>(
        sql`SELECT ${columns}, u.last_refresh_at, u.last_checkin_at FROM users u WHERE u.id=${owner}`))[0];
      if (!row) return;
      const accounts = await tx.query<{ account_id: string }>(sql`SELECT account_id FROM community_accounts
        WHERE owner_id=${owner} AND provider='cn' ORDER BY account_id`);
      const profiles = await tx.query<{ account_id: string | null; uid: string; region: string; total: number | string }>(sql`
        SELECT a.account_id, p.uid, p.region,
          (SELECT count(*) FROM gacha_records r WHERE r.owner_id=p.owner_id AND r.profile_id=p.id) AS total
        FROM game_profiles p LEFT JOIN community_accounts a ON a.owner_id=p.owner_id AND a.id=p.community_account_id AND a.provider='cn'
        WHERE p.owner_id=${owner} AND p.game='hk4e' ORDER BY p.uid, p.region`);
      // Bilibili authorizations do not establish a persistent link to a master.
      const masters = await tx.query<{
        master_id: string; name: string; level: number | null; captured_at: string | null; total: number | string;
      }>(sql`SELECT p.master_id,p.name,p.level,s.captured_at,
          (SELECT count(*) FROM fgo_summons r WHERE r.owner_id=p.owner_id AND r.profile_id=p.id) AS total
        FROM fgo_profiles p LEFT JOIN fgo_login_snapshots s ON s.owner_id=p.owner_id AND s.profile_id=p.id
        WHERE p.owner_id=${owner} ORDER BY p.created_at,p.id`);
      let lastCheckinAt = row.last_checkin_at;
      if (!lastCheckinAt) {
        const history = await communityHistoryRepository(connection).list(owner).catch(() => []);
        lastCheckinAt = history.map(signedAt).filter((at): at is string => !!at && Number.isFinite(Date.parse(at))).sort().at(-1) ?? null;
      }
      return {
        ...summary(row), communityCount: accounts.length, lastCheckinAt,
        lastRefreshAt: row.last_refresh_at ?? await previousRefresh(tx, owner),
        communityAccounts: accounts.map((a) => a.account_id),
        fgoProfileCount: masters.length,
        fgoProfiles: masters.map(p => ({ masterId: p.master_id, name: p.name, level: p.level,
          capturedAt: p.captured_at, recordCount: Number(p.total) })),
        profiles: profiles.map((p) => ({ accountId: p.account_id, uid: p.uid, region: p.region, recordCount: Number(p.total) })),
      };
    },
  };
}
