import { expect, it } from 'vitest';
import { FGO_RESOURCES } from '@gacha/contracts';
import { openConnection, snapshotRepository } from '@gacha/db';
import { temporaryDirectory } from '../../../packages/db/test/helpers.js';
import { buildApp } from '../src/app.js';
import { initializeDeployment } from '../src/deployment.js';
import { fgoResourceService } from '../src/fgo-resources.js';

const cards = [
  { id: 100, type: 'normal', name: '测试从者', className: 'saber', collectionNo: 10, rarity: 0 },
  { id: 101, type: 'servantEquip', name: '测试礼装', collectionNo: 1, rarity: 5 },
  { id: 102, type: 'combineMaterial', name: '种火', collectionNo: 0, rarity: 4 },
  { id: 103, type: 'servantEquip', name: '', collectionNo: 0, rarity: 1 },
];
const codes = [{ id: 200, name: '测试纹章', collectionNo: 1, rarity: 2 }];
const banner = { id: 5004541, name: '测试召唤', type: 'stone', openedAt: 1000, closedAt: 2000, pickupId: 99, featuredSvtIds: [100, 404] };
const banners = [banner, { ...banner, id: 30, openedAt: 2000, featuredSvtIds: [] }];
const files = [cards, codes].map(data => JSON.stringify(data));

it('restricts FGO refresh to the admin and fixed public CN endpoints, with independent persistent resources', async () => {
  const fixture = await temporaryDirectory(), origin = 'https://resources.example.test';
  const deployment = await initializeDeployment({ dataDirectory: fixture.directory, env: {} });
  const calls: string[] = [];
  let blocked = false;
  const app = await buildApp({ database: deployment.connection, auth: {
    connection: deployment.connection, credentialKey: deployment.credentialKey, adminPassword: deployment.config.adminPassword,
    adminSessionVersion: deployment.adminSessionVersion, publicUrl: origin + '/gacha/',
  }, fgoResources: { fetch: async (url, init) => {
    calls.push(String(url));
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).has('cookie')).toBe(false);
    if (blocked) return new Response('blocked', { status: 403 });
    return Response.json(String(url).endsWith('nice_gacha.json') ? banners : String(url).endsWith('basic_svt.json') ? cards : codes);
  } } });
  try {
    const prefix = '/gacha/api/admin/fgo/';
    const login = await app.inject({ method: 'POST', url: '/gacha/api/admin/login', headers: { origin },
      payload: { username: 'admin', password: deployment.config.adminPassword } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const headers = { cookie, origin, 'x-csrf-token': login.json().csrfToken as string };
    const post = (path: string, payload: object = {}, auth: Record<string, string> = headers) =>
      app.inject({ method: 'POST', url: prefix + path, payload, headers: auth });
    expect((await app.inject(prefix + 'dictionary')).statusCode).toBe(401);
    expect((await post('banners/refresh', {}, { origin, cookie })).statusCode).toBe(403);
    expect((await post('dictionary/import', { sources: files }, { origin })).statusCode).toBe(401);
    expect((await post('dictionary/refresh', { url: 'https://example.test' })).statusCode).toBe(400);
    expect((await app.inject({ url: prefix + 'dictionary', headers })).json()).toMatchObject({ updatedAt: null, count: 0 });
    expect(calls).toEqual([]);
    expect((await post('banners/refresh')).json()).toMatchObject({ count: 2, featuredPools: 1 });
    expect((await post('dictionary/refresh')).json()).toMatchObject({ source: 'direct', count: 4, servants: 1, equips: 1, commandCodes: 1 });
    expect(calls).toEqual([...FGO_RESOURCES.banners, ...FGO_RESOURCES.dictionary].map(file => file.url));
    blocked = true;
    expect((await post('banners/refresh')).statusCode).toBe(502);
    expect((await post('dictionary/import', { sources: [...files].reverse() })).statusCode).toBe(400);
    expect((await post('banners/import', { sources: [JSON.stringify([banner, banner])] })).statusCode).toBe(400);
    expect((await post('banners/import', { sources: [JSON.stringify([{ ...banner, name: '修正名称', flags: ['pcMessage'] }])] })).json())
      .toMatchObject({ count: 2, retained: 1, source: 'manual' });
    expect((await post('dictionary/import', { sources: files })).json()).toMatchObject({ source: 'manual', count: 4 });
    const restored = await fgoResourceService(deployment.connection);
    expect(restored.banners.get('5004541')).toMatchObject({ name: '修正名称', featuredSvtIds: [100, 404], pcMessage: true });
    expect(restored.banners.get('30')).toBeDefined();
    expect(restored.dictionary.get('100')).toMatchObject({ name: '测试从者', rarity: 0 });
    expect(restored.dictionary.get('404')).toBeUndefined();
    expect(restored.dictionary.get('200')?.type).toBe('commandCode');
  } finally {
    await app.close(); deployment.credentialKey.fill(0); await fixture.cleanup();
  }
});

it('recovers a broken cache and prevents concurrent changes or a partial replacement', async () => {
  const db = await openConnection({ driver: 'sqlite', filename: ':memory:' });
  try {
    await db.migrate();
    await snapshotRepository(db).save('fgo-cn-dictionary-v1', { invalid: true });
    const { dictionary } = await fgoResourceService(db);
    expect(dictionary.status().cacheWarning).toBe(true);
    const saved = dictionary.refresh(files);
    expect(() => dictionary.refresh(files)).toThrow('FGO_RESOURCE_BUSY');
    const first = await saved;
    expect(first.cacheWarning).toBe(false);
    await expect(dictionary.refresh([files[0]!, '[]'])).rejects.toThrow('FGO_RESOURCE_INVALID');
    expect(dictionary.status()).toEqual(first);
    expect(dictionary.get('101')?.name).toBe('测试礼装');
  } finally { await db.close(); }
});
