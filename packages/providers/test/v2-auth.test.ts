import { describe, expect, it } from 'vitest';
import { MiyousheClient, GameCheckinClient, parseCredentials, type Transport } from '../src/index.js';
import { createDevice, protocol, signDs } from '../src/miyoushe/protocol.js';

const credentials = { accountId: '12345', mid: 'fixture-mid', stoken: 'v2_fixture-private==' };
describe('V2 passport and web credentials', () => {
  it('exchanges both token types with body-bound passport DS and stable device/lifecycle, never in URL or Cookie', async () => {
    const calls: { url: URL; init: RequestInit }[] = [];
    const client = new MiyousheClient({ device: createDevice(), transport: async (url, init) => {
      calls.push({ url, init }); const body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ retcode: 0, data: { token: { token_type: body.dst_token_type, token: `web-${body.dst_token_type}` },
        user_info: { aid: credentials.accountId, mid: credentials.mid } } }));
    } });
    expect(await client.getCookieToken(credentials)).toBe('web-4');
    expect(await client.getLToken(credentials)).toBe('web-2');
    for (const [index, call] of calls.entries()) {
      expect(call.url.href).toBe('https://passport-api.mihoyo.com/account/ma-cn-session/app/exchange');
      expect(call.init.redirect).toBe('error');
      expect(JSON.parse(String(call.init.body))).toEqual({ dst_token_type: index ? 2 : 4, src_token: { token: credentials.stoken, token_type: 1 }, mid: credentials.mid });
      const h = new Headers(call.init.headers), [time, nonce] = h.get('ds')!.split(',');
      expect(h.get('ds')).toBe(signDs('v2', protocol.passportSalt, String(call.init.body), '', Number(time), nonce));
      expect(h.get('cookie')).toBeNull(); expect(h.get('x-rpc-client_type')).toBe('2');
      expect(h.get('x-rpc-sdk_version')).toBe('2.44.0');
      expect(h.get('x-rpc-device_id')).toBe(new Headers(calls[0]!.init.headers).get('x-rpc-device_id'));
      expect(h.get('x-rpc-lifecycle_id')).toBe(new Headers(calls[0]!.init.headers).get('x-rpc-lifecycle_id'));
    }
  });
  it.each([
    { token: { token_type: 2, token: 'private' } },
    { token: { token_type: 4, token: '' } },
    { token: { token_type: 4, token: 'private' }, user_info: { aid: '99999' } },
    { token: { token_type: 4, token: 'private' }, user_info: { mid: 'different-mid' } },
  ])('rejects wrong token type, empty tokens and mismatching identities without disclosing secrets (%#)', async (data) => {
    const client = new MiyousheClient({ transport: async () => new Response(JSON.stringify({ retcode: 0, data })) });
    try { await client.getCookieToken(credentials); throw new Error('unexpected success'); }
    catch (error) { expect(error).toHaveProperty('stage', 'exchange'); expect(JSON.stringify(error)).not.toMatch(/private|fixture-mid/); }
  });
  it('parses the MID aliases, rejects cross-account fields and sends matching V2 cookies to roles and all three games', async () => {
    expect(parseCredentials('account_id_v2=12345;account_mid_v2=fixture-mid;cookie_token_v2=web-cookie;ltmid_v2=fixture-mid;'))
      .toEqual({ accountId: '12345', mid: 'fixture-mid', cookieToken: 'web-cookie' });
    expect(() => parseCredentials('account_id_v2=12345;account_mid_v2=mid-a;ltmid_v2=mid-b;cookie_token_v2=private;')).toThrow();
    const calls: { url: URL; headers: Headers }[] = [];
    const transport: Transport = async (url, init) => {
      calls.push({ url, headers: new Headers(init.headers) });
      return new Response(JSON.stringify({ retcode: 0, data: url.pathname.endsWith('/info') ? { is_sign: true } : { list: [] } }));
    };
    const client = new MiyousheClient({ transport });
    await client.listRoles('12345', 'web-cookie', 'fixture-mid');
    const checkin = new GameCheckinClient({ transport });
    for (const gameBiz of ['hk4e_cn', 'hkrpg_cn', 'nap_cn'] as const) await checkin.status({ ...credentials, cookieToken: 'web-cookie', ltoken: 'web-ltoken' },
      { gameBiz, uid: '123456789', region: 'cn_gf01', nickname: null });
    for (const { headers } of calls) {
      const cookie = headers.get('cookie')!;
      expect(cookie).toContain('account_mid_v2=fixture-mid;'); expect(cookie).toContain('account_id_v2=12345;');
      expect(cookie).toContain('cookie_token_v2=web-cookie;'); expect(cookie).not.toMatch(/(?:^|;)(account_id|cookie_token|ltoken|ltuid)=/);
    }
    expect(calls.slice(1).map((c) => c.headers.get('x-rpc-signgame'))).toEqual(['hk4e', 'hkrpg', 'zzz']);
    const before = calls.length;
    await expect(client.listRoles('12345', 'web-cookie')).rejects.toMatchObject({ code: 'protocol', stage: 'credentials' });
    expect(calls).toHaveLength(before);
  });
});
