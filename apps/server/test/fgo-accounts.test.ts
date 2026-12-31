import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { bindInstallation, fgoAccountRepository, fgoRepository, openConnection, repositories, snapshotRepository } from '@gacha/db';
import { featureService } from '../src/features.js';
import { biliQrClient, type BiliQrClient } from '@gacha/providers';
import { buildApp } from '../src/app.js';
import { fgoAccounts } from '../src/fgo-accounts.js';
import { CredentialVault } from '../src/community/vault.js';
import { hashPassword } from '../src/auth/security.js';

const origin = 'https://example.test', base = '/gacha/api/fgo/accounts', secret = 'fixture-access-token-only';

it('only accepts matching Passport tickets and selects the minimum fields from Bilibili responses', async () => {
  const ticket = 'a'.repeat(32);
  let body: unknown;
  const client = biliQrClient(async (url, options) => {
    expect(String(url)).toMatch(/^https:\/\/passport\.bilibili\.com\/x\/passport-tv-login\/qrcode\/(auth_code|poll)$/);
    expect(options?.redirect).toBe('error');
    expect(options?.credentials).toBe('omit');
    return Response.json(body);
  });
  const signal = new AbortController().signal;
  body = { code: 0, data: { url: 'https://example.test/?auth_code=' + ticket, auth_code: ticket } };
  await expect(client.create(signal)).rejects.toThrow('BILI_QR_INVALID');
  body = { code: 0, data: { url: 'https://passport.bilibili.com/x/passport-tv-login/h5/qrcode/auth?auth_code=' + ticket, auth_code: ticket } };
  const created = await client.create(signal);
  expect(created.image).toMatch(/^data:image\/png;base64,/);
  for (const [code, status] of [[86039, 'waiting'], [86101, 'waiting'], [86090, 'scanned'], [86038, 'expired']]) {
    body = { code };
    expect(await client.poll(ticket, signal)).toEqual({ status });
  }
  body = { code: 0, data: { cookie_info: { cookies: ['private'] }, token_info: { access_token: secret, refresh_token: 'private', mid: 1234, expires_in: 4000 } } };
  expect(await client.poll(ticket, signal)).toEqual({ status: 'authorized', accessToken: secret, mid: '1234', expiresIn: 4000 });
  body = { code: 0, data: { mid: '1234', access_token: secret } };
  expect(await client.poll(ticket, signal)).toMatchObject({ status: 'authorized', expiresIn: null });
  body = { code: 0, data: { mid: '1234' } };
  await expect(client.poll(ticket, signal)).rejects.toThrow('BILI_QR_INVALID');
});

it('isolates QR sessions, requires explicit save, persists only encrypted credentials and keeps archives after removal', async () => {
  const connection = await openConnection({ driver: 'sqlite', filename: ':memory:' });
  await connection.migrate();
  const installation = { installationId: 'fixture', keyFingerprint: 'key', adminFingerprint: 'admin' };
  const adminSessionVersion = await bindInstallation(connection, installation);
  const credentialKey = randomBytes(32);
  let time = Date.now(), mid = '501', calls = 0;
  const auth = { connection, credentialKey, adminSessionVersion, now: () => time, publicUrl: origin + '/gacha/', adminPassword: 'fixture' };
  const repo = repositories(connection), accounts = fgoAccountRepository(connection), passwordHash = await hashPassword('12345678');
  const user = await repo.users.create({ username: 'test_one', passwordHash });
  await repo.users.create({ username: 'test_two', passwordHash });
  const profile = await fgoRepository(connection).saveLogin(user.id, { source: 'file', capturedAt: new Date(time).toISOString(),
    cache: { replaced: { userGame: [{ userId: '10', name: 'fixture' }] } } });
  const client: BiliQrClient = {
    create: async () => { calls++; return { code: 'private-ticket', image: 'fixture-image' }; },
    poll: async () => ({ status: 'authorized', mid, accessToken: secret, expiresIn: 1800 }),
  };
  const app = await buildApp({ auth, fgoQr: client });
  const login = async (username: string) => {
    const response = await app.inject({ method: 'POST', url: '/gacha/api/auth/login', headers: { origin }, payload: { username, password: '12345678' } });
    return { cookie: String(response.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': response.json().csrfToken as string, origin };
  };
  try {
    const a = await login('test_one'), b = await login('test_two'), otherSession = await login('test_one');
    const post = (path: string, payload: object = {}, headers: Record<string, string> = a) =>
      app.inject({ method: 'POST', url: base + path, headers, payload });
    const start = async (payload = {}) => {
      const response = await post('/qr', payload);
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toContain('private-ticket');
      return '/qr/' + response.json().session.id;
    };
    expect((await post('/qr', {}, { origin })).statusCode).toBe(401);
    expect((await post('/qr', {}, { cookie: a.cookie, origin })).statusCode).toBe(403);
    expect((await app.inject({ url: base, headers: a })).json()).toEqual({ accounts: [], onlineEnabled: true });
    expect(calls).toBe(0);
    const path = await start();
    expect((await post(path + '/poll', {}, b)).statusCode).toBe(404);
    expect((await post(path + '/poll', {}, otherSession)).statusCode).toBe(404);
    expect((await post(path + '/poll')).json().status).toBe('waiting');
    expect((await post(path + '/save')).statusCode).toBe(409);
    time += 2100;
    const poll = await post(path + '/poll');
    expect(poll.json()).toMatchObject({ status: 'authorized', mid });
    expect(poll.body).not.toContain(secret);
    expect(await accounts.list(user.id)).toEqual([]);
    const save = await post(path + '/save'), id = save.json().id as string;
    expect(save.statusCode).toBe(200);
    expect(save.body).not.toContain(secret);
    expect((await post(path + '/save')).statusCode).toBe(404);
    expect((await app.inject({ url: base, headers: b })).json()).toEqual({ accounts: [], onlineEnabled: true });
    expect((await post('/' + id + '/remove', {}, b)).statusCode).toBe(404);
    const stored = (await accounts.get(user.id, id))!;
    expect(stored.encrypted_value).not.toContain(secret);
    const adminLogin = await app.inject({ method: 'POST', url: '/gacha/api/admin/login', headers: { origin },
      payload: { username: 'admin', password: auth.adminPassword } });
    const admin = { cookie: String(adminLogin.headers['set-cookie']).split(';')[0]!, 'x-csrf-token': adminLogin.json().csrfToken as string, origin };
    const detail = await app.inject({ url: '/gacha/api/admin/users/' + user.id, headers: admin });
    expect(detail.json()).toMatchObject({ fgoAccountCount: 1, fgoProfileCount: 1, fgoProfiles: [{ masterId: '10', recordCount: 0 }] });
    expect(detail.body).not.toMatch(/fixture-access-token|encrypted|payload_json|mid|revision|friendCode/i);
    const setting = '/gacha/api/admin/features/fgo-online';
    const toggle = (enabled: boolean, headers = admin) => app.inject({ method: 'POST', url: setting, headers, payload: { enabled } });
    expect((await toggle(false, a)).statusCode).toBe(401);
    expect((await toggle(false)).json()).toMatchObject({ fgoOnline: false, genshinTopup: true });
    expect((await featureService(connection)).fgoOnlineEnabled()).toBe(false);
    const count = calls;
    for (const suffix of ['/qr', path + '/poll', path + '/save']) {
      expect((await post(suffix)).json().error.code).toBe('FGO_ONLINE_DISABLED');
    }
    expect(calls).toBe(count);
    const blocked = await app.inject({ method: 'POST', url: '/gacha/api/fgo/sync', headers: a,
      payload: { accountId: 'not-a-real-account', server: 'android', confirmLogoutRisk: true } });
    expect(blocked.json().error.code).toBe('FGO_ONLINE_DISABLED');
    expect((await app.inject({ url: base, headers: a })).json()).toMatchObject({ onlineEnabled: false, accounts: [{ id }] });
    expect((await app.inject({ url: '/gacha/api/fgo/profiles/' + profile.id + '/records', headers: a })).statusCode).toBe(200);
    expect((await toggle(true)).json().fgoOnline).toBe(true);
    const miyoushe = new CredentialVault(credentialKey);
    expect(() => miyoushe.open(stored.encrypted_value, user.id, mid, stored.revision)).toThrow('CREDENTIAL_DECRYPT_FAILED');
    miyoushe.destroy();
    const reopened = fgoAccounts(auth, client);
    try {
      expect(await reopened.forRefresh(user.id, id)).toEqual({ mid, accessToken: secret, revision: expect.any(String) });
      await expect(bindInstallation(connection, { ...installation, keyFingerprint: 'other' })).rejects.toMatchObject({ code: 'KEY_MISMATCH' });
      const mismatch = await start({ accountId: id });
      mid = '502'; time += 2200;
      expect((await post(mismatch + '/poll')).json().error.code).toBe('FGO_ACCOUNT_MISMATCH');
      expect((await accounts.get(user.id, id))?.revision).toBe(stored.revision);
      const renew = await start({ accountId: id });
      mid = '501'; time += 2200;
      await post(renew + '/poll');
      expect((await post(renew + '/save')).json().id).toBe(id);
      expect((await accounts.get(user.id, id))?.revision).not.toBe(stored.revision);
      const cancelled = await start();
      expect((await post(cancelled + '/cancel')).statusCode).toBe(204);
      expect((await post(cancelled + '/poll')).statusCode).toBe(404);
      const expired = await start();
      time += 1801000;
      expect((await post(expired + '/poll')).statusCode).toBe(404);
      await expect(reopened.forRefresh(user.id, id)).rejects.toThrow('FGO_AUTH_EXPIRED');
      await toggle(false);
      expect((await post('/' + id + '/remove')).statusCode).toBe(204);
      expect(await accounts.get(user.id, id)).toBeUndefined();
      expect(await fgoRepository(connection).get(user.id, profile.id)).toBeDefined();
      // A valid request may still lose its login session while waiting for the database lock.
      const sessionHash = 'temporary-session';
      await repo.sessions.create({ idHash: sessionHash, kind: 'user', ownerId: user.id, authVersion: '1',
        expiresAt: new Date(time + 60000).toISOString() });
      const subject = { owner: user.id, sessionHash };
      const temp = await reopened.create(subject);
      time += 2200;
      await reopened.poll(subject, temp.session.id);
      await repo.sessions.remove(sessionHash);
      await expect(reopened.save(subject, temp.session.id)).rejects.toThrow('SESSION_CHANGED');
      expect(await accounts.list(user.id)).toEqual([]);
    } finally { reopened.close(); }
  } finally { await app.close(); credentialKey.fill(0); await connection.close(); }
});

it('upgrades legacy feature settings without enabling a disabled top-up or losing FGO preferences', async () => {
  const connection = await openConnection({ driver: 'sqlite', filename: ':memory:' });
  try {
    await connection.migrate();
    await snapshotRepository(connection).save('feature-settings', { genshinTopup: false, updatedAt: new Date().toISOString() });
    const features = await featureService(connection);
    expect(features.status()).toMatchObject({ genshinTopup: false, fgoOnline: true });
    await features.set('fgoOnline', false);
    await features.set('genshinTopup', true);
    expect((await featureService(connection)).status()).toMatchObject({ genshinTopup: true, fgoOnline: false });
  } finally { await connection.close(); }
});
