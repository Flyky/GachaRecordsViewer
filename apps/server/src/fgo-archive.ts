import { decodeFgoArchive, FGO_ARCHIVE_FORMAT, fgoLoginDocument, isFgoFriendPool, MAX_FGO_ARCHIVE_BYTES,
  validateFgoHistory, type FgoArchive, type FgoMergeResult } from '@gacha/contracts';
import type { fgoRepository } from '@gacha/db';
import type { FastifyInstance } from 'fastify';
import { ApiError } from './auth/security.js';

function validate<T>(read: () => T) {
  try { return read(); }
  catch (error) {
    const reason = error instanceof Error ? error.message : '';
    throw new ApiError(400, ['FGO_INVALID_TIME', 'FGO_MASTER_MISMATCH', 'FGO_DRAW_CONFLICT'].includes(reason)
      ? reason : 'FGO_INVALID_ARCHIVE');
  }
}

async function merge(work: () => Promise<FgoMergeResult>) {
  try { return await work(); }
  catch (error) {
    if (error instanceof Error && error.message === 'FGO_DRAW_CONFLICT') throw new ApiError(409, error.message);
    throw error;
  }
}

export function registerFgoArchive(app: FastifyInstance, repo: ReturnType<typeof fgoRepository>,
  friend: (id: string) => boolean, now: () => number) {
  const upload = { onRequest: app.authenticateUser, bodyLimit: MAX_FGO_ARCHIVE_BYTES };
  app.get<{ Params: { id: string } }>('/api/fgo/profiles/:id/archive', { onRequest: app.authenticateUser }, async (request, reply) => {
    const owner = request.principal!.user!.id, id = request.params.id;
    const profile = await repo.get(owner, id);
    if (!profile) throw new ApiError(404, 'PROFILE_NOT_FOUND');
    const snapshot = await repo.snapshot(owner, id);
    if (!snapshot) throw new ApiError(404, 'FGO_SNAPSHOT_MISSING');
    const { counts, draws } = await repo.records(owner, id);
    if ((await repo.get(owner, id))?.data_version !== profile.data_version) throw new ApiError(409, 'FGO_ARCHIVE_CHANGED');
    const include = (row: { gacha_id: string }) => !isFgoFriendPool(row.gacha_id) && !friend(row.gacha_id);
    const archive: FgoArchive = {
      format: FGO_ARCHIVE_FORMAT, version: 1, masterId: profile.master_id,
      loginSource: snapshot.source, login: fgoLoginDocument(snapshot, friend),
      counts: counts.filter(include).map(r => ({ gachaId: r.gacha_id, num: r.num, tenNum: r.ten_num, observedAt: r.observed_at })),
      draws: draws.filter(include).map(r => ({ gachaId: r.gacha_id, historyId: r.history_id, slot: r.slot,
        drawnAt: r.drawn_at, itemId: r.item_id, itemType: r.item_type, source: r.source })),
    };
    reply.header('Cache-Control', 'no-store');
    reply.header('Content-Disposition', 'attachment; filename="fgo-cn-backup-' + profile.master_id + '.json"');
    return archive;
  });

  app.post('/api/fgo/archive/restore', upload, async request => {
    const { archive, input } = validate(() => decodeFgoArchive(request.body, friend, now()));
    return merge(() => repo.restore(request.principal!.user!.id, input, archive));
  });

  app.post<{ Params: { id: string } }>('/api/fgo/profiles/:id/history/import', upload, async request => {
    const owner = request.principal!.user!.id, id = request.params.id;
    const profile = await repo.get(owner, id);
    if (!profile) throw new ApiError(404, 'PROFILE_NOT_FOUND');
    const { draws } = validate(() => validateFgoHistory(request.body, profile.master_id, friend, now()));
    if (!draws.length) throw new ApiError(400, 'FGO_INVALID_ARCHIVE');
    for (const draw of draws) draw.source = 'file';
    return merge(async () => {
      const inserted = await repo.insertSummons(owner, id, draws, true);
      return { id, inserted, duplicates: draws.length - inserted, updated: false, addedPools: 0, updatedPools: 0 };
    });
  });
}
