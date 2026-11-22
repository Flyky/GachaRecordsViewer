import { randomUUID } from 'node:crypto';
import type { CheckinJob, CommunityAccount, CommunityHistoryResponse, CommunityHistoryTask, CommunityTaskFailure, CommunityTaskKind, MiyousheQrSession } from '@gacha/contracts';
import { communityHistoryRepository, syncRepository, syncState, type DatabaseConnection, type StoredJob } from '@gacha/db';
import { failureDetails } from '../tasks.js';

type Task = CommunityHistoryTask;
const active = (task: Task) => ['queued', 'running'].includes(task.status);
const numberId = (value: unknown) => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value) ? value : null;
const code = (value: unknown) => typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(value) ? value : 'OPERATION_FAILED';
const stages = new Set(['createQr', 'queryQr', 'exchange', 'verifyLtoken', 'roles', 'authkey', 'history', 'checkin', 'checkin_roles', 'credentials', 'credential_input', 'saveAuthorization', 'operation']);
function failure(value: CommunityTaskFailure): CommunityTaskFailure {
  return { code: code(value.code), ...(value.stage && stages.has(value.stage) ? { stage: value.stage } : {}),
    ...(Number.isSafeInteger(value.upstreamCode) ? { upstreamCode: value.upstreamCode! } : {}) };
}
/** Explicit projection at both storage and response boundaries; never spread an upstream/job object. */
function project(value: Task): Task {
  const counts: Task['counts'] = {};
  for (const key of ['fetched', 'inserted', 'duplicates', 'enriched', 'signed', 'alreadySigned', 'failed'] as const) {
    const count = value.counts[key]; if (Number.isSafeInteger(count) && count! >= 0) counts[key] = count!;
  }
  return { id: value.id, kind: value.kind, source: value.source, status: value.status, createdAt: value.createdAt, finishedAt: value.finishedAt,
    communityAccountId: value.communityAccountId, accountId: numberId(value.accountId), uid: numberId(value.uid),
    ...(value.failure ? { failure: failure(value.failure) } : {}), counts,
    details: value.details.slice(0, 512).map((row) => ({ status: row.status,
      ...(numberId(row.accountId) ? { accountId: row.accountId } : {}), ...(numberId(row.uid) ? { uid: row.uid } : {}),
      ...(row.game && ['hk4e_cn', 'hkrpg_cn', 'nap_cn'].includes(row.game) ? { game: row.game } : {}),
      ...(row.pool && ['100', '200', '301', '302', '500'].includes(row.pool) ? { pool: row.pool } : {}),
      ...(row.failure ? { failure: failure(row.failure) } : {}),
    })),
  };
}
function fromSync(row: StoredJob): Task {
  const state = syncState(row), counts: Task['counts'] = { fetched: 0, inserted: 0, duplicates: 0, enriched: 0 };
  for (const pool of state.pools) for (const key of ['fetched', 'inserted', 'duplicates', 'enriched'] as const) counts[key]! += pool[key];
  return project({ id: `sync:${row.id}`, kind: 'sync', source: 'manual', status: row.status === 'retrying' ? 'running' : row.status,
    createdAt: row.created_at, finishedAt: state.finishedAt, communityAccountId: state.communityAccountId, accountId: null, uid: state.uid,
    counts, ...(row.failure_code ? { failure: state.failure ?? { code: row.failure_code } } : {}),
    details: state.pools.map((pool) => ({ pool: pool.pool, status: pool.status, ...(pool.code ? { failure: pool.failure ?? { code: pool.code } } : {}) })),
  });
}
export async function communityHistoryService(connection: DatabaseConnection, accounts: (owner: string) => Promise<CommunityAccount[]>, now = Date.now) {
  const repo = communityHistoryRepository(connection), sync = syncRepository(connection), pending = new Set<Promise<void>>();
  let storageWarning = false;
  try { await repo.recover(new Date(now()).toISOString()); } catch { storageWarning = true; }
  const timestamp = () => new Date(now()).toISOString();
  function record(owner: string, task: Task) {
    const safe = project(task);
    const work = repo.save(owner, safe).catch(() => { storageWarning = true; });
    pending.add(work); void work.finally(() => pending.delete(work)); return work;
  }
  function checkin(owner: string, job: CheckinJob, automatic: boolean) {
    return record(owner, { id: `checkin:${job.id}`, kind: 'checkin', source: automatic ? 'automatic' : 'manual',
      status: job.code === 'SERVER_STOPPED' ? 'interrupted' : job.status, createdAt: job.createdAt, finishedAt: job.finishedAt,
      communityAccountId: null, accountId: null, uid: null, ...(job.code ? { failure: { code: job.code } } : {}),
      counts: { signed: job.results.filter((r) => r.status === 'signed').length, alreadySigned: job.results.filter((r) => r.status === 'already_signed').length,
        failed: job.results.filter((r) => ['failed', 'verification_required'].includes(r.status)).length },
      details: job.results.map((row) => ({ accountId: row.accountId, ...(row.uid ? { uid: row.uid } : {}), ...(row.game ? { game: row.game } : {}),
        status: row.status, ...(row.failure || row.code ? { failure: row.failure ?? { code: row.code! } } : {}) })),
    });
  }
  return {
    checkin,
    qr: (owner: string, session: MiyousheQrSession & { createdAt: string; accountId?: string }) => record(owner, {
      id: `qr:${session.id}`, kind: 'authorization', source: 'qr', status: session.code === 'SERVER_STOPPED' ? 'interrupted' : session.status === 'confirmed' ? 'completed'
        : ['creating', 'waiting', 'scanned', 'confirming'].includes(session.status) ? 'running' : session.status as Task['status'],
      createdAt: session.createdAt, finishedAt: ['creating', 'waiting', 'scanned', 'confirming'].includes(session.status) ? null : timestamp(),
      communityAccountId: session.communityAccountId ?? null, accountId: session.accountId ?? null, uid: null, counts: {}, details: [],
      ...(session.code ? { failure: { code: session.code, ...session.failure } } : {}),
    }),
    async track(owner: string, kind: 'authorization' | 'validation', communityAccountId: string | undefined, action: () => Promise<CommunityAccount>) {
      const task: Task = { id: `${kind}:${randomUUID()}`, kind, source: 'manual', status: 'running', createdAt: timestamp(), finishedAt: null,
        communityAccountId: communityAccountId ?? null, accountId: null, uid: null, counts: {}, details: [] };
      await record(owner, task);
      try {
        const account = await action(); task.status = 'completed'; task.communityAccountId = account.id; task.accountId = account.accountId; return account;
      } catch (error) {
        task.failure = failureDetails(error); task.status = task.failure.code === 'MIYOUSHE_VERIFICATION_REQUIRED' ? 'verification_required' : 'failed'; throw error;
      } finally { task.finishedAt = timestamp(); await record(owner, task); }
    },
    async list(owner: string, filter: { page?: number; kind?: CommunityTaskKind; account?: string } = {}): Promise<CommunityHistoryResponse> {
      await Promise.all(pending);
      const [saved, linked, jobs] = await Promise.all([repo.list(owner).catch(() => { storageWarning = true; return []; }), accounts(owner), sync.history(owner)]);
      const byId = new Map(linked.map((account) => [account.id, account]));
      const read = <T>(values: T[], convert: (value: T) => Task) => values.flatMap((value) => {
        try { return [convert(value)]; } catch { storageWarning = true; return []; }
      });
      const order = (a: Task, b: Task) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
      const sorted = [...read(saved, project), ...read(jobs, fromSync)].sort(order);
      const all = [...sorted.filter(active), ...sorted.filter((task) => !active(task))].slice(0, 100).sort(order);
      for (const task of all) task.accountId ??= task.communityAccountId ? byId.get(task.communityAccountId)?.accountId ?? null : null;
      const selected = filter.account ? byId.get(filter.account) : undefined;
      const tasks = all.filter((task) => (!filter.kind || task.kind === filter.kind) && (!filter.account || task.communityAccountId === filter.account
        || selected && task.details.some((row) => row.accountId === selected.accountId)));
      const pageSize = 10, total = tasks.length, page = Math.min(filter.page ?? 1, Math.max(1, Math.ceil(total / pageSize)));
      return { generatedAt: timestamp(), accounts: linked, tasks: tasks.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize,
        active: all.filter(active), storageWarning,
        latest: linked.map((account) => {
          const success = (kind: CommunityTaskKind) => all.find((task) => task.kind === kind && task.status === 'completed'
            && (task.communityAccountId === account.id || task.details.some((r) => r.accountId === account.accountId)))?.finishedAt ?? null;
          const authorizations = [success('authorization'), success('validation'), account.capabilities.lastValidation.status === 'verified' ? account.capabilities.lastValidation.checkedAt : null]
            .filter((value): value is string => !!value).sort().reverse();
          const checkinSuccess = all.find((task) => task.kind === 'checkin' && task.finishedAt && task.details.some((r) => r.accountId === account.accountId && ['signed', 'already_signed'].includes(r.status))
            && !task.details.some((r) => r.accountId === account.accountId && ['failed', 'verification_required', 'pending'].includes(r.status)))?.finishedAt ?? null;
          return { communityAccountId: account.id, authorization: authorizations[0] ?? null, sync: success('sync'), checkin: checkinSuccess };
        }),
      };
    },
    async close() { await Promise.all(pending); },
  };
}

export function diagnosticReport(state: CommunityHistoryResponse) {
  const mask = (value: string | null | undefined) => value ? `${value.slice(0, 2)}***${value.slice(-2)}` : null;
  return { format: 'GachaRecordsViewer.diagnostics', version: 1, generatedAt: state.generatedAt, storageWarning: state.storageWarning,
    accounts: state.accounts.map((account) => ({ account: mask(account.accountId), capabilities: {
      identity: account.capabilities.identity.status, roles: account.capabilities.roles.status, wish: account.capabilities.wish.status,
      lastValidation: { status: account.capabilities.lastValidation.status, checkedAt: account.capabilities.lastValidation.checkedAt,
        ...(account.capabilities.lastValidation.code ? { code: code(account.capabilities.lastValidation.code) } : {}) },
      tokens: Object.fromEntries(Object.entries(account.capabilities.tokens).map(([kind, value]) => [kind, value.status])),
    } })),
    tasks: state.tasks.map((task) => ({ kind: task.kind, source: task.source, status: task.status, createdAt: task.createdAt, finishedAt: task.finishedAt,
      account: mask(task.accountId), uid: mask(task.uid), failure: task.failure, counts: task.counts,
      details: task.details.map((row) => ({ account: mask(row.accountId), uid: mask(row.uid), game: row.game, pool: row.pool, status: row.status, failure: row.failure })),
    })),
  };
}
