import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, it } from 'vitest';
import type { FgoSyncJob } from '@gacha/contracts';
import { bindInstallation, fgoAccountRepository, fgoRepository, openConnection, repositories, snapshotRepository } from '@gacha/db';
import { fgoGameClient } from '@gacha/providers';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/security.js';
import { fgoResourceService } from '../src/fgo-resources.js';
import { parseSummons } from '../src/fgo-sync.js';

const seconds = 1800000000, master = '1999', secret = 'fake-sensitive-value';
const card = { userId: master, gachaId: '5004541', objectId: 504500, createdAt: seconds - 60, num: 1 };

it('preserves repeated cards but rejects foreign or malformed rows before inserting a pool', () => {
  expect(parseSummons([card, card, { ...card, num: '2' }], master, card.gachaId, seconds)).toHaveLength(4);
  expect(parseSummons([{ ...card, idx: 1 }, { ...card, idx: 1 }], master, card.gachaId, seconds)).toHaveLength(1);
  for (const bad of [{ userId: 2 }, { gachaId: 5 }, { num: -1 }, { objectId: null }, { createdAt: seconds + 3600 }]) {
    expect(() => parseSummons([card, { ...card, ...bad }], master, card.gachaId, seconds)).toThrow();
  }
});

it('requires consent and owner, logs in once, merges recent ended pools, and retains only safe job history', async () => {
  const connection = await openConnection({ driver: 'sqlite', filename: ':memory:' });
  await connection.migrate();
  const adminSessionVersion = await bindInstallation(connection, { installationId: 'test', keyFingerprint: 'key', adminFingerprint: 'admin' });
  const origin = 'https://test.example', base = '/gacha/api/fgo/', credentialKey = randomBytes(32);
  let accountId: string;
  let time = seconds * 1000, requests = 0, failLogin = false, revoke = false;
  const auth = { connection, credentialKey, adminSessionVersion, now: () => time, publicUrl: origin + '/gacha/', adminPassword: 'fixture' };
  const passwordHash = await hashPassword('12345678'), users = repositories(connection).users;
  const owner = (await users.create({ username: 'owner', passwordHash })).id;
  await users.create({ username: 'other', passwordHash });
  const resources = await fgoResourceService(connection);
  await resources.banners.refresh([JSON.stringify([25, 5004541].map(id => ({
    id, name: 'fixture', type: id === 25 ? 'friendPoint' : 'payGacha', openedAt: 1, closedAt: seconds - 10,
    pickupId: 0, featuredSvtIds: [],
  })))]);
  const calls: string[] = [], keys: string[] = [], unexpected: string[] = [];
  let unblock: () => void = () => {};
  const pending = new Promise<void>(resolve => { unblock = resolve; });
  const fgoSync = fgoGameClient(async (input, init) => {
    requests++;
    const url = new URL(String(input)), form = new URLSearchParams(String(init?.body));
    if (init?.redirect !== 'error' || init.credentials !== 'omit') unexpected.push('redirect');
    if (url.host === 'static.biligame.com' && !init?.body) return new Response('gwzd_2.129.1_example');
    if (url.host !== 'line3-s2-bili-fate.bilibiligame.net' || form.get('appVer') !== '2.129.1') unexpected.push('host');
    const result = (nid: string, success = {}, cache = {}) => {
      const body = { response: [{ nid, success, resCode: '00', usk: secret + requests }], cache };
      return new Response(encodeURIComponent(Buffer.from(JSON.stringify(body)).toString('base64')));
    };
    if (url.pathname.endsWith('/logintomembercenter.php')) {
      if (form.get('access_token') !== secret) unexpected.push('token');
      return result('login_to_membercenter', { rguid: '23', rgusk: secret, dateVer: 1, dataVer: 2 });
    }
    if (form.has('access_token')) unexpected.push('leak');
    if (url.pathname.endsWith('/login.php')) {
      await pending;
      if (failLogin) return new Response(secret, { status: 503 });
      return result('', { sguid: master, sgusk: secret });
    }
    keys.push(form.get('usk')!);
    if (form.get('key') === 'toplogin') return result('login', {}, {
      serverTime: seconds, replaced: {
        userGame: [{ userId: master, name: '御主', token: secret }], userSvt: [{ id: 1, svtId: 2 }],
        userItem: [], userSvtCollection: [],
        userGacha: [1, 25, 5004541, 42, 43].map(gachaId => ({ gachaId, num: gachaId === 5004541 ? 521 : 1,
          updatedAt: gachaId === 42 ? seconds - 100 * 86400 : seconds - 50 })),
      },
    });
    if (form.get('key') !== 'gachadrawhistory') unexpected.push('action');
    const id = form.get('gachaId')!;
    calls.push(id);
    if (revoke) await fgoAccountRepository(connection).remove(owner, accountId);
    return result('gacha_draw_history', {}, { updated: {
      userGachaDrawHistory: id === '5004541' ? Array.from({ length: 510 }, (_, idx) => ({ ...card, idx }))
        : [{ ...card, gachaId: id, idx: '1' }],
    } });
  }, 0);
  const app = await buildApp({ auth, fgoSync, fgoQr: {
    create: async () => ({ code: 'ticket', image: 'fixture' }),
    poll: async () => ({ status: 'authorized', mid: '701', accessToken: secret, expiresIn: 3600 }),
  } });
  const login = async (username: string) => {
    const response = await app.inject({ method: 'POST', url: '/gacha/api/auth/login', headers: { origin }, payload: { username, password: '12345678' } });
    return { cookie: String(response.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': response.json().csrfToken as string, origin };
  };
  try {
    const a = await login('owner'), b = await login('other');
    const post = (path: string, payload = {}, headers = a) => app.inject({ method: 'POST', url: base + path, headers, payload });
    const read = async (headers = a) => (await app.inject({ url: base + 'sync', headers })).json().jobs as FgoSyncJob[];
    const finish = async () => {
      for (let i = 0; i < 150; i++) {
        const job = (await read())[0]!;
        if (job.state !== 'running') return job;
        await wait(10);
      }
      throw new Error('unfinished');
    };
    const path = 'accounts/qr/' + (await post('accounts/qr')).json().session.id;
    time += 2200;
    await post(path + '/poll');
    accountId = (await post(path + '/save')).json().id;
    const input = { accountId, server: 'android', confirmLogoutRisk: true };
    expect(await read()).toEqual([]);
    expect((await post('sync', { ...input, confirmLogoutRisk: false })).statusCode).toBe(400);
    expect((await post('sync', input, b)).statusCode).toBe(404);
    expect(requests).toBe(0);
    expect((await post('sync', input)).statusCode).toBe(202);
    expect((await post('sync', input)).statusCode).toBe(409);
    unblock();
    const first = await finish();
    expect(first).toMatchObject({ state: 'partial', checked: 2, inserted: 511, skipped: 1, incomplete: 1, updated: true });
    expect(calls).toEqual(['5004541', '43']);
    expect(new Set(keys).size).toBe(3);
    expect(await read(b)).toEqual([]);
    const repo = fgoRepository(connection);
    expect(await repo.pools(owner, first.profileId!)).toContainEqual(expect.objectContaining({ gacha_id: '5004541', recorded: 510, num: 521 }));
    const exported = await app.inject({ url: base + 'profiles/' + first.profileId + '/login', headers: a });
    expect(exported.statusCode).toBe(200);
    expect(exported.body).not.toContain(secret);
    expect((await repo.snapshot(owner, first.profileId!))?.source).toBe('online');
    await post('sync', input);
    expect(await finish()).toMatchObject({ inserted: 0, duplicates: 510, complete: 1, checked: 1 });
    await post('sync', { ...input, poolId: '42' });
    expect(await finish()).toMatchObject({ inserted: 1, total: 1, state: 'success' });
    failLogin = true;
    await post('sync', input);
    expect(await finish()).toMatchObject({ state: 'failed', reason: 'network', stage: 'login' });
    failLogin = false; revoke = true;
    await post('sync', input);
    expect(await finish()).toMatchObject({ state: 'partial', reason: 'authorization', inserted: 0 });
    expect(unexpected).toEqual([]);
    const history = await read();
    expect(history).toHaveLength(5);
    expect(JSON.stringify(history)).not.toContain(secret);
    const store = snapshotRepository(connection);
    await store.save('fgo-sync:' + owner, [{ ...first, state: 'running' }]);
    expect((await read())[0]?.state).toBe('interrupted');
  } finally { unblock(); await app.close(); credentialKey.fill(0); await connection.close(); }
});
