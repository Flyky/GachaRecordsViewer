import { expect, it } from 'vitest';
import { decodeFgoArchive, decodeFgoHistory, decodeFgoLogin, fgoLoginDocument } from '@gacha/contracts';
import { fgoRepository } from '@gacha/db';
import { temporaryDirectory } from '../../../packages/db/test/helpers.js';
import { buildApp } from '../src/app.js';
import { initializeDeployment } from '../src/deployment.js';
import { fgoResourceService } from '../src/fgo-resources.js';

const master = '9007199254740993007', secret = 'do-not-retain';
const capture = (time = 1700000200, userId = master) => ({
  response: [{ nid: 'login', resCode: '00', usk: secret, success: { token: secret } }], sign: secret,
  cache: {
    serverTime: time,
    replaced: {
      userGame: [{ userId, name: '御主', lv: '150', friendCode: '000123456', usk: secret, appuid: secret, deviceinfo: secret }],
      mstTotalLogin: [{ script: 'biligame.net/' + secret }],
      userGacha: [{ gachaId: '1', num: '8900' }, { gachaId: '5004541', num: '521' }, { gachaId: '25', num: '18' }],
      userSvt: [{ id: '12', svtId: '106500', userId, skillLv1: '8', extra: secret }],
      userSvtCollection: [{ svtId: '106500', costumeIds: [10] }], userItem: [{ userId, itemId: '1', num: '444' }],
    },
    updated: { user: [{ authKey: secret, secretKey: secret }], userGacha: [{ gachaId: '19', num: 30 }] },
  },
});

const draw = { gachaId: '5004541', objectId: '101', createdAt: 1700000100, userId: '9', num: 2, idx: 15 };
it('projects history files before upload and checks ownership, conflicts and unindexed multiplicity', () => {
  const unindexed = { ...draw, idx: undefined, userId: undefined, num: 1, auth: secret };
  const parsed = decodeFgoHistory({ cache: { replaced: { userGachaDrawHistory: [draw, { ...draw, gachaId: 1 }] },
    updated: { userGachaDrawHistory: [unindexed, unindexed, { ...draw, gachaId: 25 }] } }, sign: secret }, '9', id => id === '25');
  expect(parsed.unidentified).toBe(true);
  expect(parsed.history.draws.map(d => d.historyId)).toEqual([
    '1700000100:idx:15', '1700000100:idx:15', '1700000100:101:occ:1', '1700000100:101:occ:2',
  ]);
  expect(JSON.stringify(parsed)).not.toContain(secret);
  expect(() => decodeFgoHistory([draw, { ...draw, userId: '42' }], '9')).toThrow('FGO_MASTER_MISMATCH');
  expect(() => decodeFgoHistory({ masterId: '42', userGachaDrawHistory: [unindexed] }, '9')).toThrow('FGO_MASTER_MISMATCH');
  expect(() => decodeFgoHistory([draw, { ...draw, objectId: 102 }], '9')).toThrow('FGO_DRAW_CONFLICT');
  expect(() => decodeFgoHistory(capture(), '9')).toThrow();
});

it('projects a reusable CN login response before upload, excluding secrets and friendship summons', () => {
  const decoded = decodeFgoLogin(capture());
  expect([...decoded.counts.keys()]).toEqual(['5004541', '25']);
  const doc = fgoLoginDocument({ ...decoded, source: 'file' });
  expect(JSON.stringify(doc)).not.toContain(secret);
  expect(doc.response).toEqual([{ nid: 'login', resCode: '00', success: {} }]);
  expect(doc.cache.replaced.userGame[0]?.appuid).toBeNull();
  expect(doc.cache.replaced.mstTotalLogin?.[0]?.script).toContain('biligame.net');
  expect(doc.cache.updated.userGacha).toEqual([]);
  expect(decodeFgoLogin(doc)).toEqual(decoded);
  const bad = capture(); bad.cache.replaced.userItem[0]!.userId = '9';
  expect(() => decodeFgoLogin(bad)).toThrow('FGO_MASTER_MISMATCH');
  expect(() => decodeFgoLogin({ ...capture(), response: [] })).toThrow('FGO_INVALID_LOGIN');
});

it('merges only the signed-in user’s FGO data, backfills absent pools and exports only the newest projected snapshot', async () => {
  const dir = await temporaryDirectory(), origin = 'https://viewer.example.test';
  const deployment = await initializeDeployment({ dataDirectory: dir.directory, env: {} });
  const resources = await fgoResourceService(deployment.connection);
  await resources.dictionary.refresh([JSON.stringify([
    { id: 101, type: 'normal', name: '从者甲', rarity: 5, collectionNo: 1 },
    { id: 102, type: 'servantEquip', name: '礼装乙', rarity: 3, collectionNo: 2 },
  ]), JSON.stringify([{ id: 103, name: '纹章', rarity: 2, collectionNo: 1 }])]);
  await resources.banners.refresh([JSON.stringify([{ id: 25, name: '友情点召唤', type: 'friendPoint', openedAt: 1, closedAt: 2,
    pickupId: 0, featuredSvtIds: [] }])]);
  const app = await buildApp({ database: deployment.connection, auth: {
    connection: deployment.connection, credentialKey: deployment.credentialKey, adminPassword: deployment.config.adminPassword,
    adminSessionVersion: deployment.adminSessionVersion, publicUrl: origin + '/gacha/',
  } });
  const url = '/gacha/api/fgo/';
  const login = async (username: string, admin = false) => {
    const response = await app.inject({ method: 'POST', url: '/gacha/api/' + (admin ? 'admin' : 'auth') + '/login', headers: { origin },
      payload: { username, password: admin ? deployment.config.adminPassword : '12345678' } });
    return { origin, cookie: String(response.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': response.json().csrfToken as string };
  };
  try {
    const admin = await login('admin', true);
    for (const username of ['test_a', 'test_b']) {
      await app.inject({ method: 'POST', url: '/gacha/api/admin/users', headers: admin, payload: { username } });
    }
    const a = await login('test_a'), b = await login('test_b');
    const save = (document: unknown, headers: Record<string, string> = a) =>
      app.inject({ method: 'POST', url: url + 'login/import', headers, payload: { document } });
    expect((await save(capture(), { origin })).statusCode).toBe(401);
    expect((await save(capture(), { cookie: a.cookie, origin })).statusCode).toBe(403);
    expect((await save(capture(9999999999))).statusCode).toBe(400);
    const saved = await save(capture());
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ updated: true, addedPools: 1 });
    const id = saved.json().id as string, download = url + 'profiles/' + id + '/login';
    const old = capture(1700000100);
    old.cache.replaced.userGacha = [{ gachaId: '5004541', num: '2' }, { gachaId: '9000', num: '14' }];
    expect((await save(old)).json()).toEqual({ id, updated: false, addedPools: 1 });
    expect((await save(capture())).json()).toEqual({ id, updated: false, addedPools: 0 });
    const owner = (await deployment.repositories.users.findByUsername('test_a'))!.id;
    const repo = fgoRepository(deployment.connection);
    expect(await repo.pools(owner, id)).toMatchObject([{ gacha_id: '5004541', num: 521, recorded: 0 }, { gacha_id: '9000', num: 14 }]);
    expect(await repo.insertSummons(owner, id, [{ gachaId: '2', historyId: '1', slot: 0, drawnAt: '2023-01-01', itemId: '10', itemType: 'card', source: 'online' }])).toBe(0);
    expect(JSON.stringify(await repo.snapshot(owner, id))).not.toContain(secret);
    const summary = (await app.inject({ url: url + 'profiles', headers: a })).json();
    expect(summary).toMatchObject({ profiles: [{ masterId: master, friendCode: '000123456', poolCount: 2 }], friendPoolIds: ['25'] });
    const overviewUrl = url + 'profiles/' + id + '/overview';
    const servantsUrl = url + 'profiles/' + id + '/servants';
    expect((await app.inject(servantsUrl)).statusCode).toBe(401);
    expect((await app.inject({ url: servantsUrl, headers: b })).statusCode).toBe(404);
    const servants = await app.inject({ url: servantsUrl, headers: a });
    expect(servants.headers['cache-control']).toBe('no-store');
    expect(servants.json()).toMatchObject({ entries: [{ no: 1, obtained: false }], unidentifiedCards: 1 });
    expect(servants.body).not.toContain(secret);
    expect(servants.body).not.toContain('userSvt');
    expect((await app.inject(overviewUrl)).statusCode).toBe(401);
    expect((await app.inject({ url: overviewUrl, headers: b })).statusCode).toBe(404);
    const overview = await app.inject({ url: overviewUrl, headers: a });
    expect(overview.headers['cache-control']).toBe('no-store');
    expect(overview.json()).toMatchObject({
      login: { totalDays: null, streakDays: null },
      inventory: { cards: 1, unidentified: 1 },
      summons: { pools: 2, reported: 535, recorded: 0, unnamed: 2,
        top: [{ id: '5004541', name: null, count: 521 }, { id: '9000', name: null, count: 14 }] },
    });
    expect(overview.body).not.toContain('userSvt');
    expect(overview.body).not.toContain(secret);
    const recordsUrl = url + 'profiles/' + id + '/records';
    expect((await app.inject(recordsUrl)).statusCode).toBe(401);
    expect((await app.inject({ url: recordsUrl, headers: b })).statusCode).toBe(404);
    const analysisUrl = recordsUrl + '?analysis=1';
    expect((await app.inject({ url: analysisUrl, headers: b })).statusCode).toBe(404);
    const analysis = await app.inject({ url: analysisUrl, headers: a });
    expect(analysis.json().pools[0].analysis).toMatchObject({ status: 'unknown', target: null, counter: null });
    expect(analysis.body).not.toContain('userGacha');
    expect(analysis.body).not.toContain(secret);
    const summon = { gachaId: '5004541', drawnAt: '2023-01-01T02:00:00Z', slot: 0, itemType: 'card', source: 'online' as const };
    await repo.insertSummons(owner, id, [
      { ...summon, historyId: '1:idx:9', itemId: '102' },
      { ...summon, historyId: '1:idx:10', itemId: '101' },
      { ...summon, historyId: '1:idx:10', itemId: '101', slot: 1 },
      { ...summon, historyId: '1:idx:11', itemId: '103', gachaId: '25' },
      { ...summon, historyId: 'old', itemId: '999', gachaId: '555', drawnAt: '2022-12-30' },
    ]);
    const records = await app.inject({ url: recordsUrl, headers: a });
    expect(records.headers['cache-control']).toBe('no-store');
    expect(records.json()).toMatchObject({
      pools: [
        { id: '5004541', reported: 521, recorded: 3, name: null },
        { id: '9000', reported: 14, recorded: 0 },
        { id: '555', reported: null, recorded: 1 },
      ],
      cards: [
        { id: '101', name: '从者甲', kind: 'servant', rarity: 5 },
        { id: '102', name: '礼装乙', kind: 'equip', rarity: 3 },
        { id: '999', name: null, kind: 'unknown', rarity: null },
      ],
      draws: [{ itemId: '101' }, { itemId: '101' }, { itemId: '102' }, { itemId: '999' }],
    });
    expect(records.body).not.toContain('idx:');
    expect(records.body).not.toContain(secret);
    expect(records.body).not.toContain('userGame');
    expect((await app.inject({ url: url + 'profiles', headers: b })).json().profiles).toEqual([]);
    expect((await app.inject({ url: download, headers: b })).statusCode).toBe(404);
    const result = await app.inject({ url: download, headers: a });
    expect(result.headers['cache-control']).toBe('no-store');
    expect(result.body).not.toContain(secret);
    const exported = decodeFgoLogin(result.json());
    expect(exported.counts.size).toBe(1);
    expect(exported.cache.replaced.userSvt?.[0]?.skillLv1).toBe('8');
    expect((await save(result.json(), b)).json().id).not.toBe(id);
    const second = (await save(capture(1700000300, '9'))).json().id as string;
    expect(second).not.toBe(id);
    expect((await app.inject({ url: url + 'profiles', headers: a })).json().profiles).toHaveLength(2);

    const earlier = capture(1700000200, '9');
    earlier.cache.replaced.userGacha = [{ gachaId: '9000', num: '14' }];
    await save(earlier);
    const endpoint = url + 'profiles/' + second;
    const history = decodeFgoHistory([draw], '9').history;
    const upload = (headers: typeof a, payload: object) =>
      app.inject({ method: 'POST', url: endpoint + '/history/import', headers, payload });
    expect((await upload(b, history)).statusCode).toBe(404);
    expect((await upload(a, { ...history, masterId: master })).statusCode).toBe(400);
    expect((await upload(a, history)).json()).toMatchObject({ inserted: 2, duplicates: 0 });
    expect((await upload(a, history)).json()).toMatchObject({ inserted: 0, duplicates: 2 });
    const users = (await app.inject({ url: '/gacha/api/admin/users', headers: admin })).json().users;
    expect(users).toMatchObject([{ fgoProfileCount: 2, fgoAccountCount: 0 }, { fgoProfileCount: 1, fgoAccountCount: 0 }]);
    expect(JSON.stringify(users)).not.toContain(master);
    const details = await app.inject({ url: '/gacha/api/admin/users/' + owner, headers: admin });
    expect(details.json().fgoProfiles).toContainEqual({ masterId: '9', name: '御主', level: 150,
      capturedAt: new Date(1700000300000).toISOString(), recordCount: 2 });
    expect(details.body).not.toMatch(/userGame|userSvt|friendCode|historyId|itemId|do-not-retain/);
    expect((await app.inject({ url: endpoint + '/archive', headers: b })).statusCode).toBe(404);
    const backup = await app.inject({ url: endpoint + '/archive', headers: a });
    expect(backup.headers['cache-control']).toBe('no-store');
    expect(backup.body).not.toContain(secret);
    const { archive } = decodeFgoArchive(backup.json());
    expect(archive.counts).toHaveLength(2);
    expect(archive.counts.find(c => c.gachaId === '9000')).toMatchObject({ observedAt: new Date(1700000200000).toISOString() });
    expect(archive.draws).toHaveLength(2);
    const restore = (payload: object) => app.inject({ method: 'POST', url: url + 'archive/restore', headers: b, payload });
    expect((await restore({ ...archive, version: 2 })).statusCode).toBe(400);
    expect((await restore({ ...archive, counts: [] })).statusCode).toBe(400);
    const restored = (await restore(archive)).json();
    expect(restored).toMatchObject({ updated: true, addedPools: 2, inserted: 2 });
    expect(restored.id).not.toBe(second);
    expect((await restore(archive)).json()).toMatchObject({ updated: false, addedPools: 0, inserted: 0, duplicates: 2 });
    const readBack = async () => (await app.inject({ url: url + 'profiles/' + restored.id + '/archive', headers: b })).json();
    const before = await readBack();
    expect(before.draws).toEqual(expect.arrayContaining(archive.draws));
    expect(before.counts).toEqual(expect.arrayContaining(archive.counts));
    const newer = capture(1700000400, '9');
    newer.cache.replaced.userGacha = [{ gachaId: '5004541', num: '522' }];
    await save(newer);
    const next = (await app.inject({ url: endpoint + '/archive', headers: a })).json();
    next.draws[0].itemId = '102';
    expect((await restore(next)).statusCode).toBe(409);
    expect(await readBack()).toEqual(before);
    next.draws[0].itemId = '101';
    expect((await restore(next)).json()).toMatchObject({ updated: true, updatedPools: 1, inserted: 0 });
    expect((await restore(archive)).json()).toMatchObject({ updated: false, updatedPools: 0 });
    expect((await readBack()).counts).toContainEqual(expect.objectContaining({ num: 522 }));
  } finally { await app.close(); deployment.credentialKey.fill(0); await dir.cleanup(); }
});
