import { createHash, randomUUID } from 'node:crypto';
import { decodeFgoLogin, fgoInteger, isFgoFriendPool, type FgoServer, type FgoSyncJob } from '@gacha/contracts';
import { fgoRepository, snapshotRepository, type FgoSummonInput } from '@gacha/db';
import { fgoGameClient, FgoGameError, type FgoGameClient } from '@gacha/providers';
import type { FastifyInstance } from 'fastify';
import type { AuthOptions } from './auth/routes.js';
import { ApiError, AuthLimiter } from './auth/security.js';
import type { fgoAccounts } from './fgo-accounts.js';
import type { fgoResourceService } from './fgo-resources.js';

type Input = { accountId: string; server: FgoServer; confirmLogoutRisk: true; poolId?: string };
type Accounts = ReturnType<typeof fgoAccounts>;
type Resources = Awaited<ReturnType<typeof fgoResourceService>>;
const key = (owner: string) => 'fgo-sync:' + owner;
const windowSeconds = 90 * 86400;

export function parseSummons(rows: unknown[], masterId: string, gachaId: string, captured: number) {
  const values = new Map<string, FgoSummonInput>(), offsets = new Map<string, number>();
  for (const value of rows) {
    const row = value as Record<string, unknown>;
    if (!row || String(row.gachaId) !== gachaId || (row.userId != null && String(row.userId) !== masterId)) {
      throw new FgoGameError('response');
    }
    const seconds = fgoInteger(row.createdAt ?? row.drawAt), item = fgoInteger(row.objectId ?? row.svtId);
    const copies = fgoInteger(row.num ?? 1);
    if (!item || seconds < 1400000000 || seconds > captured + 300 || copies < 1 || copies > 100) throw new FgoGameError('response');
    // The server can return several identical cards at the same second. Prefer
    // its index. Without an index, preserve multiplicity per timestamp and item.
    const group = seconds + ':' + item;
    const historyId = row.idx == null ? group + ':occ:' + (offsets.get(group) ?? 0) : seconds + ':idx:' + fgoInteger(row.idx);
    offsets.set(group, (offsets.get(group) ?? 0) + 1);
    for (let slot = 0; slot < copies; slot++) {
      const id = historyId + '/' + slot;
      const previous = values.get(id);
      if (previous && previous.itemId !== String(item)) throw new FgoGameError('response');
      values.set(id, { gachaId, historyId, slot, drawnAt: new Date(seconds * 1000).toISOString(),
        itemId: String(item), itemType: 'card', source: 'online' });
      if (values.size > 50000) throw new FgoGameError('response');
    }
  }
  return [...values.values()];
}

export function registerFgoSync(app: FastifyInstance, auth: AuthOptions, accounts: Accounts, resources: Resources,
  client: FgoGameClient = fgoGameClient()) {
  const now = auth.now ?? Date.now, timestamp = () => new Date(now()).toISOString();
  const limiter = new AuthLimiter(now), store = snapshotRepository(auth.connection);
  const friendPool = (id: string) => resources.banners.get(id)?.type === 'friendPoint';
  const repo = fgoRepository(auth.connection, friendPool);
  const active = new Map<string, FgoSyncJob[]>(), mids = new Set<string>(), workers = new Set<Promise<void>>();
  const shutdown = new AbortController();
  app.addHook('onClose', async () => {
    shutdown.abort();
    await Promise.allSettled(workers);
  });

  async function previous(owner: string) {
    const jobs = (await store.load(key(owner)) ?? []) as FgoSyncJob[];
    // Only a live worker can own a running job. Never resume a game login.
    for (const job of jobs) if (job.state === 'running') {
      job.state = 'interrupted'; job.reason = 'interrupted';
    }
    return jobs;
  }

  async function run(owner: string, input: Input, credential: Awaited<ReturnType<Accounts['forRefresh']>>,
    job: FgoSyncJob, jobs: FgoSyncJob[]) {
    const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(10 * 60000)]);
    async function check() {
      if (signal.aborted) throw new ApiError(409, 'INTERRUPTED');
      if (!await accounts.isCurrent(owner, input.accountId, credential.revision)) throw new ApiError(409, 'FGO_ACCOUNT_CHANGED');
    }
    let storing = false;
    try {
      const session = await client.login({
        server: job.server, mid: credential.mid, accessToken: credential.accessToken,
        deviceId: createHash('sha256').update('fgo-device:' + credential.revision).digest('hex').slice(0, 32), signal,
        async before(stage) { await check(); job.stage = stage; },
      });
      job.stage = 'snapshot';
      const data = decodeFgoLogin(session.document, friendPool);
      const seconds = Date.parse(data.capturedAt) / 1000;
      if (data.masterId !== session.masterId || seconds > now() / 1000 + 300) throw new FgoGameError('response');
      await check();
      storing = true;
      const saved = await repo.saveLogin(owner, { source: 'online', capturedAt: data.capturedAt, cache: data.cache });
      job.profileId = saved.id; job.masterId = data.masterId; job.updated = saved.updated;
      job.stage = 'history';
      const counts = new Map((await repo.pools(owner, saved.id)).map(p => [p.gacha_id, p.recorded]));
      const dates = new Map<string, number>();
      for (const section of [data.cache.replaced, data.cache.updated]) for (const row of section.userGacha ?? []) {
        const id = String(row.gachaId);
        dates.set(id, Number(row.updatedAt ?? dates.get(id) ?? row.createdAt) || 0);
      }
      const candidates: string[] = [];
      for (const [id, pool] of data.counts) {
        if (isFgoFriendPool(id) || friendPool(id) || !pool.num) continue;
        if (input.poolId && input.poolId !== id) continue;
        if (!input.poolId) {
          if ((counts.get(id) ?? 0) >= pool.num) { job.complete++; continue; }
          const last = dates.get(id) || resources.banners.get(id)?.closedAt;
          if (last && last < seconds - windowSeconds) { job.skipped++; continue; }
        }
        candidates.push(id);
      }
      candidates.sort((a, b) => (dates.get(b) ?? 0) - (dates.get(a) ?? 0));
      job.total = candidates.length;
      if (input.poolId && !job.total) job.reason = 'missingPool';
      await store.save(key(owner), jobs);
      storing = false;
      let failures = 0;
      for (const id of candidates) {
        await check();
        if (friendPool(id)) { job.skipped++; job.total--; continue; }
        try {
          const records = parseSummons(await session.history(id), data.masterId, id, seconds);
          await check();
          storing = true;
          const inserted = await repo.insertSummons(owner, saved.id, records);
          job.inserted += inserted;
          job.duplicates += records.length - inserted;
          if ((counts.get(id) ?? 0) + inserted < data.counts.get(id)!.num) job.incomplete++;
          storing = false; failures = 0;
        } catch (error) {
          if (error instanceof ApiError || signal.aborted || storing) throw error;
          job.failedPools.push(id);
          job.reason = error instanceof FgoGameError ? error.reason : 'response';
          failures++;
        }
        job.checked++;
        if (failures >= 3) break;
        storing = true;
        await store.save(key(owner), jobs);
        storing = false;
      }
      job.state = job.reason || job.incomplete ? 'partial' : 'success';
    } catch (error) {
      if (signal.aborted) { job.reason = 'interrupted'; job.state = 'interrupted'; }
      else {
        job.state = job.profileId ? 'partial' : 'failed';
        job.reason = storing ? 'storage' : error instanceof ApiError ? 'authorization'
          : error instanceof FgoGameError ? error.reason : 'response';
      }
    }
    job.finishedAt = timestamp();
    await store.save(key(owner), jobs);
  }

  const base = '/api/fgo/sync';
  app.get(base, { onRequest: app.authenticateUser }, async (request, reply) => {
    const owner = request.principal!.user!.id;
    reply.header('Cache-Control', 'no-store');
    return { jobs: active.get(owner) ?? await previous(owner) };
  });
  app.post<{ Body: Input }>(base, { onRequest: app.authenticateUser, bodyLimit: 1024, schema: { body: {
    type: 'object', additionalProperties: false, required: ['accountId', 'server', 'confirmLogoutRisk'],
    properties: { accountId: { type: 'string', minLength: 1, maxLength: 128 }, server: { enum: ['android', 'ios'] },
      confirmLogoutRisk: { const: true }, poolId: { type: 'string', pattern: '^[1-9][0-9]{0,9}$' } },
  } } }, async (request, reply) => {
    const owner = request.principal!.user!.id, input = request.body;
    if (input.confirmLogoutRisk !== true) throw new ApiError(400, 'FGO_CONFIRM_REQUIRED');
    limiter.consume(request.ip, 'fgo-sync:' + owner);
    const credential = await accounts.forRefresh(owner, input.accountId);
    if (active.has(owner) || mids.has(credential.mid)) throw new ApiError(409, 'FGO_SYNC_BUSY');
    const release = () => { active.delete(owner); mids.delete(credential.mid); };
    const job: FgoSyncJob = {
      id: randomUUID(), mid: credential.mid, server: input.server, startedAt: timestamp(), finishedAt: null,
      stage: 'version', state: 'running', ...(input.poolId ? { poolId: input.poolId } : {}),
      total: 0, checked: 0, inserted: 0, duplicates: 0, complete: 0, skipped: 0, incomplete: 0, failedPools: [],
    };
    const jobs = [job];
    mids.add(credential.mid);
    active.set(owner, jobs);
    try {
      jobs.push(...(await previous(owner)).slice(0, 19));
      await store.save(key(owner), jobs);
    } catch (error) { release(); throw error; }
    const worker = run(owner, input, credential, job, jobs)
      .catch(() => app.log.error('FGO task history could not be saved'))
      .finally(() => { release(); workers.delete(worker); });
    workers.add(worker);
    return reply.header('Cache-Control', 'no-store').code(202).send({ job });
  });
}
