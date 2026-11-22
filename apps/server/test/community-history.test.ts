import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { CommunityHistoryTask } from '@gacha/contracts';
import { communityHistoryRepository } from '@gacha/db';
import { ProbeError } from '@gacha/providers';
import { temporaryDirectory } from '../../../packages/db/test/helpers.js';
import { initializeDeployment } from '../src/deployment.js';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/security.js';

const origin = 'https://history.example.test', prefix = '/gacha/api', secret = 'fixture-private-history-token';
type Session = { cookie: string; 'x-csrf-token': string };
let fixture: Awaited<ReturnType<typeof temporaryDirectory>>, deployment: Awaited<ReturnType<typeof initializeDeployment>>, app: Awaited<ReturnType<typeof buildApp>>;
let a: Session, b: Session, admin: Session, mode: string, calls: number, account: string;
let gate: Promise<void> | undefined, release: (() => void) | undefined;
const input = { accountId: '12345', mid: 'fixture-private-mid', stoken: secret };
const open = async () => {
  app = await buildApp({ database: deployment.connection,
    auth: { connection: deployment.connection, credentialKey: deployment.credentialKey, adminPassword: deployment.config.adminPassword,
      adminSessionVersion: deployment.adminSessionVersion, publicUrl: `${origin}/gacha/` },
    community: { client: () => ({ getCookieToken: async () => {
      calls++; if (mode === 'invalid') throw new ProbeError('upstream', 'exchange', -464); return 'fixture-private-cookie';
    }, getLToken: async () => 'fixture-private-ltoken', verifyLToken: async () => ({ accountId: '12345', mid: input.mid }),
    listRoles: async () => [{ uid: '123456789', region: 'cn_gf01', gameBiz: 'hk4e_cn' }], generateAuthKey: async () => 'fixture-private-authkey' }),
    qr: { client: () => ({ createQr: async () => ({ ticket: secret, url: 'https://user.mihoyo.com/qr?ticket=fixture-private-qr', expiresAt: Date.now() + 180000 }),
      queryQr: async () => ({ status: 'confirmed', credentials: input }) }) },
    sync: { wait: async () => undefined, client: () => ({ getCookieToken: async () => {
      if (mode === 'sync-error') throw new ProbeError('auth_invalid', 'exchange', -3260); return 'fixture-private-cookie';
    }, listRoles: async () => [{ uid: '123456789', region: 'cn_gf01', gameBiz: 'hk4e_cn' }], generateAuthKey: async () => 'fixture-private-authkey',
    getWishPage: async () => ({ records: [], nextId: null }),
    }) },
    checkin: { automatic: { start: false }, wait: async () => undefined, client: () => ({ getCookieToken: async () => 'fixture-private-cookie',
      listRoles: async () => { await gate; return [{ uid: '123456789', region: 'cn_gf01', gameBiz: 'hk4e_cn', nickname: null }]; },
      status: async () => { if (mode === 'checkin-error') throw new ProbeError('upstream', 'checkin', -100); return { signed: true, firstBind: false }; }, sign: async () => false,
    }) },
    },
  });
};
const post = (path: string, payload: object = {}, session = a) => app.inject({ method: 'POST', url: prefix + path, payload, headers: { origin, ...session } });
const get = (path: string, session = a) => app.inject({ url: prefix + path, headers: session });
beforeEach(async () => {
  fixture = await temporaryDirectory(); mode = 'good'; calls = 0; gate = undefined; release = undefined;
  deployment = await initializeDeployment({ dataDirectory: fixture.directory, env: {} });
  const passwordHash = await hashPassword('12345678');
  for (const id of ['a', 'b']) await deployment.repositories.users.create({ id, username: `history_${id}`, passwordHash });
  await open();
  async function login(kind: string, username: string, password: string) {
    const response = await post(`/${kind}/login`, { username, password }, {} as Session);
    expect(response.statusCode).toBe(200); return { cookie: String(response.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': response.json().csrfToken as string };
  }
  a = await login('auth', 'history_a', '12345678'); b = await login('auth', 'history_b', '12345678'); admin = await login('admin', 'admin', deployment.config.adminPassword);
  const response = await post('/community/accounts', { input: JSON.stringify(input) });
  expect(response.statusCode).toBe(201); account = response.json().account.id;
});
afterEach(async () => { release?.(); await app?.close(); deployment?.credentialKey.fill(0); await fixture?.cleanup(); });

it('serves cached owner-scoped states and paginated history without requesting Miyoushe or exposing credentials', async () => {
  const before = calls;
  const response = await get('/community/history'); expect(response.statusCode).toBe(200); expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json()).toMatchObject({ total: 1, page: 1, pageSize: 10, tasks: [{ kind: 'authorization', status: 'completed', accountId: '12345' }] });
  expect(response.body).not.toMatch(/fixture-private|encrypted_value/);
  expect((await get('/community/history', b)).json()).toMatchObject({ accounts: [], tasks: [], total: 0 });
  expect((await get('/community/history', admin)).statusCode).toBe(401);
  expect((await app.inject({ url: prefix + '/community/history' })).statusCode).toBe(401);
  expect((await get('/community/history?owner=b')).statusCode).toBe(400);
  expect((await get('/community/history?page=0')).statusCode).toBe(400);
  const diagnostic = await get('/community/diagnostics'); expect(diagnostic.statusCode).toBe(200);
  expect(diagnostic.body).not.toMatch(/fixture-private|encrypted_value|communityAccountId|profileId|"12345"|"123456789"/);
  expect(diagnostic.json()).toMatchObject({ format: 'GachaRecordsViewer.diagnostics', accounts: [{ account: '12***45' }] });
  expect(calls).toBe(before);
  expect((await post(`/community/accounts/${account}/validate`)).statusCode).toBe(200);
  const seed = (await get('/community/history?kind=validation')).json().tasks[0] as CommunityHistoryTask;
  const journal = communityHistoryRepository(deployment.connection);
  for (let index = 0; index < 10; index++) await journal.save('a', { ...seed, id: 'validation:' + randomUUID() });
  const page = (await get('/community/history?kind=validation&page=2')).json();
  expect(page).toMatchObject({ page: 2, total: 11 }); expect(page.tasks).toHaveLength(1);
  expect((await get(`/community/history?account=${randomUUID()}`)).json().tasks).toEqual([]);
  expect(JSON.stringify(await journal.list('a'))).not.toContain(secret);
});

it('persists failed validation details and per-game check-in results across restarts, and masks diagnostic identifiers', async () => {
  mode = 'invalid'; expect((await post(`/community/accounts/${account}/validate`)).statusCode).toBe(502);
  const validation = (await get('/community/history?kind=validation')).json().tasks[0];
  expect(validation).toMatchObject({ status: 'failed', failure: { code: 'MIYOUSHE_UPSTREAM', stage: 'exchange', upstreamCode: -464 } });
  mode = 'checkin-error'; expect((await post('/community/checkin/jobs')).statusCode).toBe(202);
  await expect.poll(async () => (await get('/community/history?kind=checkin')).json().tasks[0]?.status).toBe('partial');
  const checkin = (await get('/community/history?kind=checkin')).json().tasks[0];
  expect(checkin).toMatchObject({ counts: { failed: 1 }, details: [{ accountId: '12345', uid: '123456789', game: 'hk4e_cn', failure: { stage: 'checkin', upstreamCode: -100 } }] });
  const before = (await get('/community/history')).json().total;
  await app.close(); deployment = await initializeDeployment({ dataDirectory: fixture.directory, env: {} }); await open();
  expect((await get('/community/history')).json().total).toBe(before);
  expect((await get('/community/history?kind=checkin')).json().tasks[0]).toEqual(checkin);
  expect((await get('/community/diagnostics')).body).not.toMatch(/fixture-private|"12345"|"123456789"/);
});

it('records queued cancellation and shutdown once, retains successful results, and does not restart interrupted work', async () => {
  expect((await post('/community/accounts', { input: JSON.stringify(input) }, b)).statusCode).toBe(201);
  gate = new Promise<void>((resolve) => { release = resolve; });
  expect((await post('/community/checkin/jobs')).statusCode).toBe(202);
  expect((await post('/community/checkin/jobs', {}, b)).statusCode).toBe(202);
  expect((await post('/community/checkin/job/cancel', {}, b)).statusCode).toBe(200);
  await expect.poll(async () => (await get('/community/history?kind=checkin', b)).json().tasks[0]?.status).toBe('cancelled');
  expect((await get('/community/history?kind=checkin', b)).json().total).toBe(1);
  release!(); gate = undefined;
  await expect.poll(async () => (await get('/community/history?kind=checkin')).json().tasks[0]?.status).toBe('completed');
  expect((await get('/community/history')).json().latest[0].checkin).toEqual(expect.any(String));
  const repo = communityHistoryRepository(deployment.connection), at = new Date().toISOString();
  await repo.save('a', { id: 'validation:' + randomUUID(), kind: 'validation', source: 'manual', status: 'running', createdAt: at, finishedAt: null,
    communityAccountId: account, accountId: '12345', uid: null, counts: {}, details: [] });
  await app.close(); deployment = await initializeDeployment({ dataDirectory: fixture.directory, env: {} }); await open();
  expect((await get('/community/history?kind=validation')).json().tasks[0]).toMatchObject({ status: 'interrupted', failure: { code: 'SERVER_RESTARTED' } });
});

it('bounds the journal and preserves completed state when a delayed queued snapshot arrives', async () => {
  const repo = communityHistoryRepository(deployment.connection), base = Date.now();
  let latest!: CommunityHistoryTask;
  for (let index = 0; index < 104; index++) {
    const at = new Date(base + index).toISOString();
    latest = { id: 'validation:' + randomUUID(), kind: 'validation', source: 'manual', status: 'completed', createdAt: at, finishedAt: at,
      communityAccountId: account, accountId: '12345', uid: null, counts: {}, details: [] };
    await repo.save('a', latest);
  }
  await repo.save('a', { ...latest, status: 'queued', finishedAt: null });
  const rows = await repo.list('a'); expect(rows).toHaveLength(100); expect(rows[0]!.status).toBe('completed');
  expect((await get('/community/history')).json().total).toBe(100);
  expect((await get('/community/history', b)).json().total).toBe(0);
});

it('includes native persisted sync results and safe protocol failure details without copying cursors or auth keys', async () => {
  const profile = (await get('/community/accounts')).json().accounts[0].profiles[0].id as string;
  expect((await post(`/profiles/${profile}/sync`, { pools: ['301'] })).statusCode).toBe(202);
  await expect.poll(async () => (await get('/community/history?kind=sync')).json().tasks[0]?.status).toBe('completed');
  const success = (await get('/community/history?kind=sync')).json();
  expect(success.tasks[0]).toMatchObject({ kind: 'sync', uid: '123456789', accountId: '12345', counts: { inserted: 0 }, details: [{ pool: '301', status: 'completed' }] });
  expect(success.latest[0].sync).toEqual(expect.any(String));
  mode = 'sync-error'; expect((await post(`/profiles/${profile}/sync`, { pools: ['301'] })).statusCode).toBe(202);
  await expect.poll(async () => (await get('/community/history?kind=sync')).json().tasks[0]?.status).toBe('failed');
  const result = await get('/community/history?kind=sync');
  expect(result.json().tasks[0]).toMatchObject({ failure: { stage: 'exchange', code: 'MIYOUSHE_AUTH_INVALID', upstreamCode: -3260 } });
  expect(result.body).not.toMatch(/fixture-private|credentialId|"authkey"\s*:|cursor|checkpoint/);
});
