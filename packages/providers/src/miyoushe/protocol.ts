import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { ProbeError } from './errors.js';

/** TeyvatGuide 72c3f37, with V2 passport exchange researched at cce4ad58; see notices. */
export const protocol = {
  appVersion: '2.115.0',
  appId: 'bll8iq97cem8',
  x4Salt: 'xV8v4Qu54lUKrEYFZkJhB8cuOh9Asafs',
  x6Salt: 't0qEgfub6cvueAPgR5m9aQWWVciEer7v',
  lk2Salt: 'b99b74d9023a6511231be2c7209b6fdb',
  passportSalt: 'JwYDpKvLj6MrMqqYU6jTKF17KNO2PXoS',
  passportSdkVersion: '2.44.0',
};

export interface DeviceContext {
  id: string;
  fingerprint: string;
  name: string;
  model: string;
}

export function createDevice(): DeviceContext {
  return {
    id: randomUUID(),
    fingerprint: '0000000000000',
    name: randomBytes(6).toString('hex').toUpperCase(),
    model: randomBytes(3).toString('hex').toUpperCase(),
  };
}

/** MD5 is required by the upstream DS protocol, not used for password storage. */
export function signDs(
  kind: 'v1' | 'v2',
  salt: string,
  body = '',
  query = '',
  time = Math.floor(Date.now() / 1000),
  nonce = kind === 'v1' ? randomBytes(3).toString('hex') : String(randomInt(100000, 200001)),
): string {
  const base = `salt=${salt}&t=${time}&r=${nonce}`;
  const input = kind === 'v1' ? base : `${base}&b=${body}&q=${query}`;
  return `${time},${nonce},${createHash('md5').update(input).digest('hex')}`;
}

export function sortedQuery(params: Record<string, string>): string {
  return Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&');
}

export function cookieHeader(params: Record<string, string>): string {
  return Object.keys(params).sort().map((key) => `${key}=${params[key]};`).join('');
}

/** Web V2 credentials must carry their matching MID; never mix cached V1 tokens. */
export function webCookies(session: { accountId: string; mid?: string; cookieToken?: string; ltoken?: string }): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (session.cookieToken) Object.assign(cookies, {
    account_id_v2: session.accountId, account_mid_v2: session.mid ?? '', cookie_token_v2: session.cookieToken,
  });
  if (session.ltoken) Object.assign(cookies, {
    ltuid_v2: session.accountId, ltmid_v2: session.mid ?? '', ltoken_v2: session.ltoken,
  });
  if (!session.mid || !/^\d{1,20}$/.test(session.accountId) || !Object.keys(cookies).length
    || Object.values(cookies).some((value) => !/^[\x21-\x7e]{1,8192}$/.test(value) || value.includes(';'))) {
    throw new ProbeError('protocol', 'credentials');
  }
  return cookies;
}
