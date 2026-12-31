import { recordActivity } from './activity.js';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { PersistenceError, type DatabaseConnection, type InstallationState, type SqlExecutor } from './types.js';

export interface UserRow {
  id: string; username: string; password_hash: string; is_initial_password: number; session_version: number; created_at: string;
}
export interface ProfileRow {
  id: string; owner_id: string; game: string; uid: string; region: string; timezone: number;
  lang: string | null; community_account_id: string | null; history_status: string; data_version: number;
}
export interface RecordInput {
  id: string; itemId: string | null; gachaType: string; pityGroup: string; timeLocal: string; timeUtc: string;
  name?: string; itemType?: string; rank?: number; source: string;
}

export function repositories(connection: DatabaseConnection) {
  const query = connection.executor.query;
  return {
    sessions: {
      async adminVersion() {
        return (await query<{ admin_session_version: string }>(sql`SELECT admin_session_version FROM app_state WHERE id='primary'`))[0]?.admin_session_version;
      },
      async remove(idHash: string) {
        await connection.executor.execute(sql`DELETE FROM sessions WHERE id_hash=${idHash}`);
      },
      async removeExpired(now: string) {
        await connection.executor.execute(sql`DELETE FROM sessions WHERE expires_at<=${now}`);
      },
      async create(input: { idHash: string; kind: 'admin' | 'user'; ownerId?: string; authVersion: string; expiresAt: string; loginAt?: string }) {
        await connection.transaction(async (tx) => {
          if (input.kind === 'user' && input.ownerId && input.loginAt) await recordActivity(tx, input.ownerId, 'login', input.loginAt);
          await tx.execute(sql`INSERT INTO sessions (id_hash, kind, owner_id, auth_version, expires_at)
            VALUES (${input.idHash}, ${input.kind}, ${input.ownerId ?? null}, ${input.authVersion}, ${input.expiresAt})`);
        });
      },
      async get(idHash: string) {
        return (await query<{ id_hash: string; kind: string; owner_id: string | null; auth_version: string; expires_at: string }>(sql`SELECT * FROM sessions WHERE id_hash=${idHash}`))[0];
      },
    },
    users: {
      async create(input: { id?: string; username: string; passwordHash: string }) {
        const id = input.id ?? randomUUID();
        const username = input.username.trim().toLowerCase();
        const user = (await query<UserRow>(sql`INSERT INTO users (id, username, password_hash, created_at)
          VALUES (${id}, ${username}, ${input.passwordHash}, ${new Date().toISOString()})
          ON CONFLICT (username) DO NOTHING RETURNING *`))[0];
        if (!user) throw new PersistenceError('USERNAME_TAKEN');
        return user;
      },
      async findById(id: string) {
        return (await query<UserRow>(sql`SELECT * FROM users WHERE id=${id}`))[0];
      },
      list: () => query<UserRow>(sql`SELECT * FROM users ORDER BY username`),
      async setPassword(id: string, input: { passwordHash: string; isInitialPassword: boolean; expectedVersion?: number }) {
        return connection.transaction(async (tx) => {
          const condition = input.expectedVersion === undefined ? sql`` : sql` AND session_version=${input.expectedVersion}`;
          const user = (await tx.query<UserRow>(sql`UPDATE users SET password_hash=${input.passwordHash},
            is_initial_password=${input.isInitialPassword ? 1 : 0}, session_version=session_version+1
            WHERE id=${id}${condition} RETURNING *`))[0];
          if (user) await tx.execute(sql`DELETE FROM sessions WHERE owner_id=${id}`);
          return user;
        });
      },
      async findByUsername(username: string) {
        return (await query<UserRow>(sql`SELECT * FROM users WHERE username=${username.trim().toLowerCase()}`))[0];
      },
    },
    profiles: {
      async create(ownerId: string, input: { id?: string; game: string; uid: string; region?: string; timezone: number; lang?: string }) {
        return (await query<ProfileRow>(sql`INSERT INTO game_profiles (id, owner_id, game, uid, region, timezone, lang)
          VALUES (${input.id ?? randomUUID()}, ${ownerId}, ${input.game}, ${input.uid}, ${input.region ?? 'unknown'}, ${input.timezone}, ${input.lang ?? null}) RETURNING *`))[0]!;
      },
      get: (ownerId: string, profileId: string) => ownedProfile(connection.executor, ownerId, profileId),
      list: (ownerId: string) => query<ProfileRow>(sql`SELECT * FROM game_profiles WHERE owner_id=${ownerId} ORDER BY id`),
    },
    records: {
      async insertBatch(ownerId: string, profileId: string, records: RecordInput[]) {
        return connection.transaction(async (tx) => {
          if (!await ownedProfile(tx, ownerId, profileId)) throw new PersistenceError('OWNER_MISMATCH');
          for (const record of records) {
            await tx.execute(sql`INSERT INTO gacha_records (owner_id, profile_id, record_id, item_id, gacha_type, pity_group, time_local, time_utc, name, item_type, rank, source)
              VALUES (${ownerId}, ${profileId}, ${record.id}, ${record.itemId}, ${record.gachaType}, ${record.pityGroup}, ${record.timeLocal}, ${record.timeUtc}, ${record.name ?? null}, ${record.itemType ?? null}, ${record.rank ?? null}, ${record.source})`);
          }
          if (records.length) await tx.execute(sql`UPDATE game_profiles SET data_version=data_version+1 WHERE owner_id=${ownerId} AND id=${profileId}`);
        });
      },
      async count(ownerId: string, profileId: string) {
        const rows = await query<{ count: number | string }>(sql`SELECT count(*) AS count FROM gacha_records WHERE owner_id=${ownerId} AND profile_id=${profileId}`);
        return Number(rows[0]!.count);
      },
    },
  };
}

async function ownedProfile(executor: SqlExecutor, ownerId: string, profileId: string) {
  return (await executor.query<ProfileRow>(sql`SELECT * FROM game_profiles WHERE owner_id=${ownerId} AND id=${profileId}`))[0];
}

export async function bindInstallation(connection: DatabaseConnection, input: {
  installationId: string; keyFingerprint: string; adminFingerprint: string;
}) {
  return connection.transaction(async (tx) => {
    if (connection.kind === 'postgres') await tx.execute(sql`SELECT pg_advisory_xact_lock(72403004)`);
    const existing = (await tx.query<InstallationState>(sql`SELECT * FROM app_state WHERE id='primary'`))[0];
    if (existing && existing.installation_id !== input.installationId) throw new PersistenceError('INSTALLATION_MISMATCH');
    const keyChanged = existing !== undefined && existing.key_fingerprint !== input.keyFingerprint;
    if (keyChanged) {
      // A database initialized during setup has no encrypted values to preserve.
      // Rebind only in that case; keep all user/profile/history rows intact.
      const credentials = await tx.query<{ id: string }>(sql`SELECT id FROM credentials LIMIT 1`);
      const payments = await tx.query<{ id: string }>(sql`SELECT id FROM payment_orders WHERE encrypted_value IS NOT NULL LIMIT 1`);
      const fgo = await tx.query(sql`SELECT id FROM fgo_accounts LIMIT 1`);
      if (credentials.length || payments.length || fgo.length) throw new PersistenceError('KEY_MISMATCH');
      await tx.execute(sql`DELETE FROM sessions`);
    }
    if (!keyChanged && existing?.admin_fingerprint === input.adminFingerprint) return existing.admin_session_version;
    const version = randomUUID();
    if (existing) {
      await tx.execute(sql`UPDATE app_state SET key_fingerprint=${input.keyFingerprint}, admin_fingerprint=${input.adminFingerprint}, admin_session_version=${version} WHERE id='primary'`);
      await tx.execute(sql`DELETE FROM sessions WHERE kind='admin'`);
    } else {
      await tx.execute(sql`INSERT INTO app_state (id, installation_id, key_fingerprint, admin_fingerprint, admin_session_version)
        VALUES ('primary', ${input.installationId}, ${input.keyFingerprint}, ${input.adminFingerprint}, ${version})`);
    }
    return version;
  });
}
