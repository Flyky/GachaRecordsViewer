import { sql } from 'drizzle-orm';
import type { DatabaseConnection } from './types.js';
import type { CredentialAuthorization } from './community.js';

export interface StoredFgoAccount {
  id: string; mid: string; revision: string; authorized_at: string; expires_at: string | null; encrypted_value: string;
}

export function fgoAccountRepository(connection: DatabaseConnection) {
  return {
    list(owner: string) {
      return connection.executor.query<Omit<StoredFgoAccount, 'revision' | 'encrypted_value'>>(sql`
        SELECT id,mid,authorized_at,expires_at FROM fgo_accounts WHERE owner_id=${owner} ORDER BY authorized_at DESC,id`);
    },
    async get(owner: string, id: string) {
      return (await connection.executor.query<StoredFgoAccount>(sql`
        SELECT * FROM fgo_accounts WHERE owner_id=${owner} AND id=${id}`))[0];
    },
    async remove(owner: string, id: string) {
      const removed = await connection.executor.query(sql`DELETE FROM fgo_accounts WHERE owner_id=${owner} AND id=${id} RETURNING id`);
      return removed.length === 1;
    },
    async save(owner: string, row: StoredFgoAccount, previous: string | null, auth: CredentialAuthorization) {
      return connection.transaction(async tx => {
        // Recheck the session under a lock in case logout or password reset raced with the QR confirmation.
        const lock = connection.kind === 'postgres' ? sql`FOR SHARE OF s,u` : sql``;
        const [session] = await tx.query<{ expires_at: string; auth_version: string; session_version: number }>(sql`
          SELECT s.expires_at,s.auth_version,u.session_version FROM sessions s JOIN users u ON u.id=s.owner_id
          WHERE s.id_hash=${auth.sessionHash} AND s.kind='user' AND s.owner_id=${owner} ${lock}`);
        if (!session || session.auth_version !== String(session.session_version)
          || !(Date.parse(session.expires_at) > auth.now())) return 'invalid-session';
        auth.claim();
        const result = previous === null
          ? await tx.query(sql`INSERT INTO fgo_accounts (id,owner_id,mid,revision,encrypted_value,authorized_at,expires_at)
            VALUES (${row.id},${owner},${row.mid},${row.revision},${row.encrypted_value},${row.authorized_at},${row.expires_at})
            ON CONFLICT (owner_id,mid) DO NOTHING RETURNING id`)
          : await tx.query(sql`UPDATE fgo_accounts SET revision=${row.revision},encrypted_value=${row.encrypted_value},
            authorized_at=${row.authorized_at},expires_at=${row.expires_at}
            WHERE id=${row.id} AND owner_id=${owner} AND mid=${row.mid} AND revision=${previous} RETURNING id`);
        return result.length ? 'saved' : 'conflict';
      });
    },
  };
}
