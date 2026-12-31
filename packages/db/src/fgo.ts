import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { fgoDrawKey, fgoInteger, isFgoFriendPool, prepareLogin, type FgoArchive, type FgoDraw, type FgoProfileSummary, type FgoLoginInput } from '@gacha/contracts';
import { PersistenceError, type DatabaseConnection, type SqlExecutor } from './types.js';

export interface FgoProfileRow {
  id: string; owner_id: string; master_id: string; friend_code: string | null;
  name: string; level: number | null; created_at: string; data_version: number;
}

export type FgoSummonInput = FgoDraw;

interface SnapshotRow {
  captured_at: string; source: FgoLoginInput['source']; payload_json: string;
}

interface PoolRow {
  gacha_id: string; num: number | null; ten_num: number | null; observed_at: string | null;
  recorded: number | string;
}

// Bound each INSERT below SQLite's traditional 999-parameter limit.
function* batches<T>(rows: T[], values: (record: T) => SQL) {
  for (let i = 0; i < rows.length; i += 100) yield sql.join(rows.slice(i, i + 100).map(values), sql`, `);
}

export function fgoRepository(connection: DatabaseConnection, friendPool?: (id: string) => boolean) {
  const { query } = connection.executor;

  async function writeLogin(tx: SqlExecutor, owner: string, input: FgoLoginInput, backup?: FgoArchive['counts']) {
    const data = prepareLogin(input, friendPool);
    await tx.execute(sql`INSERT INTO fgo_profiles (id,owner_id,master_id,name,created_at)
      VALUES (${randomUUID()},${owner},${data.masterId},${data.name},${new Date().toISOString()})
      ON CONFLICT (owner_id,master_id) DO NOTHING`);
    const { id } = (await tx.query<{ id: string }>(sql`SELECT id FROM fgo_profiles
      WHERE owner_id=${owner} AND master_id=${data.masterId}`))[0]!;
    // Compare capture times in the database so concurrent or late uploads
    // cannot roll back the current master, counters or snapshot.
    const saved = await tx.query(sql`INSERT INTO fgo_login_snapshots (owner_id,profile_id,captured_at,source,payload_json)
      VALUES (${owner},${id},${data.capturedAt},${input.source},${JSON.stringify({ cache: data.cache })})
      ON CONFLICT (profile_id) DO UPDATE SET captured_at=excluded.captured_at,source=excluded.source,payload_json=excluded.payload_json
      WHERE fgo_login_snapshots.captured_at < excluded.captured_at RETURNING profile_id`);
    const existing = new Map((await tx.query<{ gacha_id: string; observed_at: string }>(
      sql`SELECT gacha_id,observed_at FROM fgo_gacha_counts WHERE owner_id=${owner} AND profile_id=${id}`))
      .map(row => [row.gacha_id, row.observed_at]));
    const updated = saved.length > 0;
    // A backup includes older pools that are absent from the latest login.
    // Compare their own observation times, never the file creation time.
    const counts = backup ?? [...data.counts].map(([gachaId, count]) => ({ gachaId, ...count, observedAt: data.capturedAt }));
    const changed = counts.filter(row => {
      const previous = existing.get(row.gachaId);
      return !previous || ((backup !== undefined || updated) && previous < row.observedAt);
    });
    const addedPools = changed.filter(row => !existing.has(row.gachaId)).length;
    if (updated) {
      await tx.execute(sql`UPDATE fgo_profiles SET name=${data.name},level=${data.level},friend_code=${data.friendCode},
        data_version=data_version+1 WHERE owner_id=${owner} AND id=${id}`);
    } else if (changed.length) {
      await tx.execute(sql`UPDATE fgo_profiles SET data_version=data_version+1 WHERE owner_id=${owner} AND id=${id}`);
    }
    const counters = batches(changed, row =>
      sql`(${owner},${id},${row.gachaId},${row.num},${row.tenNum},${row.observedAt})`);
    for (const values of counters) {
      await tx.execute(sql`INSERT INTO fgo_gacha_counts (owner_id,profile_id,gacha_id,num,ten_num,observed_at)
        VALUES ${values} ON CONFLICT (profile_id,gacha_id) DO UPDATE
        SET num=excluded.num,ten_num=excluded.ten_num,observed_at=excluded.observed_at
        WHERE fgo_gacha_counts.observed_at < excluded.observed_at`);
    }
    return { id, updated, addedPools, updatedPools: changed.length - addedPools };
  }

  async function writeSummons(tx: SqlExecutor, owner: string, id: string, records: FgoSummonInput[], strict = false) {
    if (!(await tx.query(sql`SELECT id FROM fgo_profiles WHERE owner_id=${owner} AND id=${id}`)).length) {
      throw new PersistenceError('OWNER_MISMATCH');
    }
    const rows = records.filter(row => !isFgoFriendPool(row.gachaId) && !friendPool?.(row.gachaId));
    const groups = batches(rows, record => {
      const { gachaId, historyId, itemId, itemType, source } = record;
      if (![gachaId, historyId, itemId, itemType].every(value => typeof value === 'string' && value.trim())) {
        throw new Error('FGO_INVALID_SUMMON');
      }
      return sql`(${owner},${id},${gachaId},${historyId},${fgoInteger(record.slot)},
        ${new Date(record.drawnAt).toISOString()},${itemId},${itemType},${source})`;
    });
    let inserted = 0;
    for (const values of groups) {
      const result = await tx.query(sql`INSERT INTO fgo_summons
        (owner_id,profile_id,gacha_id,history_id,slot,drawn_at,item_id,item_type,source) VALUES ${values}
        ON CONFLICT (profile_id,gacha_id,history_id,slot) DO NOTHING RETURNING slot`);
      inserted += result.length;
    }
    if (inserted) await tx.execute(sql`UPDATE fgo_profiles SET data_version=data_version+1 WHERE owner_id=${owner} AND id=${id}`);
    if (strict && inserted < rows.length) {
      const saved = await tx.query<{ gacha_id: string; history_id: string; slot: number; item_id: string }>(sql`
        SELECT gacha_id,history_id,slot,item_id FROM fgo_summons WHERE owner_id=${owner} AND profile_id=${id}`);
      const items = new Map(saved.map(r => [fgoDrawKey({ gachaId: r.gacha_id, historyId: r.history_id, slot: r.slot }), r.item_id]));
      if (rows.some(draw => items.get(fgoDrawKey(draw)) !== draw.itemId)) throw new Error('FGO_DRAW_CONFLICT');
    }
    return inserted;
  }

  return {
    list: (owner: string) => query<FgoProfileRow>(sql`SELECT * FROM fgo_profiles WHERE owner_id=${owner} ORDER BY created_at,id`),
    async summaries(owner: string): Promise<FgoProfileSummary[]> {
      const rows = await query<FgoProfileRow & { captured_at: string | null; source: FgoLoginInput['source'] | null; pools: string | number }>(
        sql`SELECT p.*,s.captured_at,s.source,
          (SELECT count(*) FROM fgo_gacha_counts c WHERE c.owner_id=p.owner_id AND c.profile_id=p.id) AS pools
          FROM fgo_profiles p LEFT JOIN fgo_login_snapshots s ON s.owner_id=p.owner_id AND s.profile_id=p.id
          WHERE p.owner_id=${owner} ORDER BY p.created_at,p.id`);
      return rows.map(row => ({ id: row.id, masterId: row.master_id, friendCode: row.friend_code, level: row.level,
        name: row.name, source: row.source, capturedAt: row.captured_at, poolCount: Number(row.pools), dataVersion: row.data_version }));
    },
    async get(owner: string, id: string) {
      return (await query<FgoProfileRow>(sql`SELECT * FROM fgo_profiles WHERE owner_id=${owner} AND id=${id}`))[0];
    },
    async snapshot(owner: string, id: string) {
      const row = (await query<SnapshotRow>(sql`SELECT captured_at,source,payload_json FROM fgo_login_snapshots
        WHERE owner_id=${owner} AND profile_id=${id}`))[0];
      if (!row) return undefined;
      const { cache } = JSON.parse(row.payload_json) as Pick<FgoLoginInput, 'cache'>;
      return { capturedAt: row.captured_at, source: row.source, cache };
    },
    async saveLogin(owner: string, input: FgoLoginInput) {
      const { id, updated, addedPools } = await connection.transaction(tx => writeLogin(tx, owner, input));
      return { id, updated, addedPools };
    },
    async restore(owner: string, input: FgoLoginInput, archive: FgoArchive) {
      return connection.transaction(async tx => {
        const result = await writeLogin(tx, owner, input, archive.counts);
        const inserted = await writeSummons(tx, owner, result.id, archive.draws, true);
        return { ...result, inserted, duplicates: archive.draws.length - inserted };
      });
    },
    async insertSummons(owner: string, id: string, records: FgoSummonInput[], strict = false) {
      return connection.transaction(tx => writeSummons(tx, owner, id, records, strict));
    },
    // History can be incomplete, or available before a counter. Never add the two.
    async records(owner: string, id: string) {
      const counts = await query<{ gacha_id: string; num: number; ten_num: number; observed_at: string }>(sql`
        SELECT gacha_id,num,ten_num,observed_at FROM fgo_gacha_counts WHERE owner_id=${owner} AND profile_id=${id}`);
      const draws = await query<{
        gacha_id: string; history_id: string; slot: number; drawn_at: string; item_id: string; item_type: string; source: FgoSummonInput['source'];
      }>(sql`SELECT gacha_id,history_id,slot,drawn_at,item_id,item_type,source FROM fgo_summons
        WHERE owner_id=${owner} AND profile_id=${id}`);
      return { counts, draws };
    },
    async pools(owner: string, id: string) {
      const rows = await query<PoolRow>(sql`WITH counts AS (
          SELECT gacha_id,num,ten_num,observed_at FROM fgo_gacha_counts WHERE owner_id=${owner} AND profile_id=${id}
        ), history AS (
          SELECT gacha_id,count(*) AS recorded FROM fgo_summons WHERE owner_id=${owner} AND profile_id=${id} GROUP BY gacha_id
        )
        SELECT pools.gacha_id,num,ten_num,observed_at,coalesce(recorded,0) AS recorded
        FROM (SELECT gacha_id FROM counts UNION SELECT gacha_id FROM history) pools
        LEFT JOIN counts ON counts.gacha_id=pools.gacha_id LEFT JOIN history ON history.gacha_id=pools.gacha_id
        ORDER BY pools.gacha_id`);
      return rows.map(row => ({ ...row, recorded: Number(row.recorded) }));
    },
  };
}
