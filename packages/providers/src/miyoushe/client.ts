import { ProbeError, upstreamError } from './errors.js';
import { cookieHeader, createDevice, protocol, signDs, sortedQuery, webCookies, type DeviceContext } from './protocol.js';
import { randomBytes, randomUUID } from 'node:crypto';
import type { ParsedWishLink } from './wish-link.js';

const passport = 'https://passport-api.mihoyo.com';
const endpoints = {
  createQr: `${passport}/account/ma-cn-passport/app/createQRLogin`,
  queryQr: `${passport}/account/ma-cn-passport/app/queryQRLoginStatus`,
  exchange: `${passport}/account/ma-cn-session/app/exchange`,
  verifyLtoken: 'https://passport-api-v4.mihoyo.com/account/ma-cn-session/web/verifyLtoken',
  roles: 'https://api-takumi.mihoyo.com/binding/api/getUserGameRolesByCookie',
  authkey: 'https://api-takumi.mihoyo.com/binding/api/genAuthKey',
  history: 'https://public-operation-hk4e.mihoyo.com/gacha_info/api/getGachaLog',
  historyGlobal: 'https://public-operation-hk4e-sg.hoyoverse.com/gacha_info/api/getGachaLog',
} as const;

type Endpoint = keyof typeof endpoints;
export type Transport = (url: URL, init: RequestInit) => Promise<Response>;

export interface Credentials {
  accountId: string;
  mid: string;
  stoken: string;
}

export interface QrTicket {
  ticket: string;
  url: string;
  expiresAt: number;
}

export type QrState =
  | { status: 'waiting' | 'scanned' }
  | { status: 'confirmed'; credentials: Credentials };

export interface GameRole {
  uid: string;
  region: string;
  gameBiz: 'hk4e_cn';
}

export interface HistoryPage {
  count: number;
  nextId: string | null;
}
export interface WishRecord {
  id: string; itemId: string | null; time: string; gachaType: string;
  name?: string; itemType?: string; rankType?: string; count?: string;
}
export interface WishPage { records: WishRecord[]; nextId: string | null }
export interface LinkedWishPage extends WishPage { uid: string | null }

export function object(value: unknown, stage: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ProbeError('protocol', stage);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, stage: string): string {
  if (typeof value !== 'string' || !value.trim() || /[\r\n;]/.test(value)) {
    throw new ProbeError('protocol', stage);
  }
  return value;
}

function identifier(value: unknown, stage: string): string {
  const result = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof result !== 'string' || !/^\d+$/.test(result)) throw new ProbeError('protocol', stage);
  return result;
}

interface ClientOptions {
  transport?: Transport;
  device?: DeviceContext;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class MiyousheClient {
  private readonly transport: Transport;
  private readonly device: DeviceContext;
  private readonly timeoutMs: number;
  private readonly signal: AbortSignal | undefined;
  private readonly lifecycleId = randomUUID();

  constructor(options: ClientOptions = {}) {
    this.transport = options.transport ?? fetch;
    this.device = options.device ?? createDevice();
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.signal = options.signal;
  }

  private headers(body: string, query: string, mode: 'qr' | 'normal' | 'authkey' | 'exchange') {
    const headers: Record<string, string> = {
      'user-agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) miHoYoBBS/${protocol.appVersion}`,
      'x-rpc-app_version': protocol.appVersion,
      'x-rpc-client_type': '5',
      'x-rpc-device_id': this.device.id,
      'x-rpc-device_fp': this.device.fingerprint,
      'x-requested-with': 'com.mihoyo.hyperion',
      referer: 'https://webstatic.mihoyo.com',
      'content-type': 'application/json',
      ds: signDs(mode === 'authkey' ? 'v1' : 'v2', mode === 'authkey' ? protocol.lk2Salt : protocol.x4Salt, body, query),
    };
    if (mode === 'qr') {
      Object.assign(headers, {
        'user-agent': `Mozilla/5.0 miHoYoBBS/${protocol.appVersion} Capture/2.2.0`,
        accept: '*/*',
        'accept-language': 'zh-cn',
        'x-rpc-client_type': '3',
        'x-rpc-app_id': protocol.appId,
        'x-rpc-sdk_version': protocol.appVersion,
        'x-rpc-account_version': protocol.appVersion,
        'x-rpc-game_biz': 'bbs_cn',
        'x-rpc-device_name': this.device.name,
        'x-rpc-device_model': this.device.model,
      });
    }
    if (mode === 'exchange') {
      Object.assign(headers, {
        'user-agent': 'okhttp/4.9.3', accept: 'application/json',
        'x-rpc-client_type': '2', 'x-rpc-app_id': protocol.appId,
        'x-rpc-sdk_version': protocol.passportSdkVersion, 'x-rpc-account_version': protocol.passportSdkVersion,
        'x-rpc-game_biz': 'bbs_cn', 'x-rpc-sys_version': '12', 'x-rpc-lifecycle_id': this.lifecycleId,
        'x-rpc-device_name': this.device.name, 'x-rpc-device_model': this.device.model,
        ds: signDs('v2', protocol.passportSalt, body, '', undefined, randomBytes(3).toString('hex')),
      });
    }
    return headers;
  }

  private async request(
    endpoint: Endpoint,
    options: {
      body?: Record<string, unknown>;
      query?: Record<string, string>;
      cookie?: Record<string, string>;
      mode?: 'qr' | 'normal' | 'authkey' | 'exchange';
      clientType?: string;
    } = {},
  ): Promise<Record<string, unknown>> {
    const url = new URL(endpoints[endpoint]);
    const query = options.query ?? {};
    for (const key of Object.keys(query).sort()) url.searchParams.set(key, query[key]!);
    const body = options.body === undefined ? '' : JSON.stringify(options.body);
    const headers = endpoint === 'history' || endpoint === 'historyGlobal'
      ? { 'user-agent': `GachaRecordsViewer R02` } as Record<string, string>
      : this.headers(endpoint === 'verifyLtoken' && options.body ? sortedQuery(options.body as Record<string, string>) : body, sortedQuery(query), options.mode ?? 'normal');
    if (options.cookie) headers.cookie = cookieHeader(options.cookie);
    if (options.clientType) headers['x-rpc-client_type'] = options.clientType;
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = this.signal ? AbortSignal.any([timeout, this.signal]) : timeout;
    if (this.signal?.aborted) throw new ProbeError('cancelled', endpoint);

    let result: unknown;
    try {
      const response = await this.transport(url, {
        method: options.body === undefined ? 'GET' : 'POST',
        headers,
        ...(options.body === undefined ? {} : { body }),
        redirect: 'error',
        signal,
      });
      if (response.headers.has('x-rpc-aigis')) throw new ProbeError('verification_required', endpoint);
      if (!response.ok) throw new ProbeError('upstream', endpoint, response.status);
      try {
        result = await response.json();
      } catch {
        if (signal.aborted) throw new ProbeError(timeout.aborted ? 'timeout' : 'cancelled', endpoint);
        throw new ProbeError('protocol', endpoint);
      }
    } catch (error) {
      if (error instanceof ProbeError) throw error;
      throw new ProbeError(this.signal?.aborted ? 'cancelled' : timeout.aborted ? 'timeout' : 'network', endpoint);
    }

    const envelope = object(result, endpoint);
    if (typeof envelope.retcode !== 'number') throw new ProbeError('protocol', endpoint);
    if (envelope.retcode !== 0) throw upstreamError(endpoint, envelope.retcode);
    const data = object(envelope.data, endpoint);
    if (data.need_realperson === true || objectOrNull(data.realname_info)?.required === true) {
      throw new ProbeError('verification_required', endpoint);
    }
    return data;
  }

  async createQr(): Promise<QrTicket> {
    const data = await this.request('createQr', { body: {}, mode: 'qr' });
    const ticket = text(data.ticket, 'createQr');
    let url: URL;
    try { url = new URL(text(data.url, 'createQr')); }
    catch { throw new ProbeError('protocol', 'createQr'); }
    if (url.protocol !== 'https:' || url.username || url.password ||
      !['user.mihoyo.com', 'user.miyoushe.com', 'account.mihoyo.com'].includes(url.hostname)) {
      throw new ProbeError('protocol', 'createQr');
    }
    const expiry = Number(url.searchParams.get('expire')) * 1000;
    const expiresAt = Number.isFinite(expiry) && expiry > 0
      ? Math.min(Date.now() + 180000, expiry) : Date.now() + 180000;
    if (expiresAt <= Date.now()) throw new ProbeError('expired', 'createQr');
    return { ticket, url: url.href, expiresAt };
  }

  async queryQr(ticket: QrTicket): Promise<QrState> {
    if (Date.now() >= ticket.expiresAt) throw new ProbeError('expired', 'queryQr');
    const data = await this.request('queryQr', { body: { ticket: ticket.ticket }, mode: 'qr' });
    if (Date.now() >= ticket.expiresAt) throw new ProbeError('expired', 'queryQr');
    if (data.status === 'Init' || data.status === 'Created') return { status: 'waiting' };
    if (data.status === 'Scanned') return { status: 'scanned' };
    if (data.status === 'Expired') throw new ProbeError('expired', 'queryQr');
    if (data.status === 'Cancelled') throw new ProbeError('cancelled', 'queryQr');
    if (data.status !== 'Confirmed' || !Array.isArray(data.tokens)) throw new ProbeError('protocol', 'queryQr');
    const token = data.tokens.map((value: unknown) => object(value, 'queryQr')).find((value) => value.token_type === 1);
    const user = object(data.user_info, 'queryQr');
    return { status: 'confirmed', credentials: {
      accountId: identifier(user.aid, 'queryQr'),
      mid: text(user.mid, 'queryQr'),
      stoken: text(token?.token, 'queryQr'),
    } };
  }

  private sessionCookie(credentials: Credentials) {
    return {
      stuid: identifier(credentials.accountId, 'credentials'),
      stoken: text(credentials.stoken, 'credentials'),
      mid: text(credentials.mid, 'credentials'),
    };
  }

  private async exchangeToken(credentials: Credentials, target: 2 | 4): Promise<string> {
    this.sessionCookie(credentials);
    const data = await this.request('exchange', { mode: 'exchange', body: {
      dst_token_type: target, src_token: { token: credentials.stoken, token_type: 1 }, mid: credentials.mid,
    } });
    const token = object(data.token, 'exchange');
    if (token.token_type !== target) throw new ProbeError('protocol', 'exchange');
    // The exchange response may omit identity. When present it must match, never silently switch accounts.
    if (data.user_info != null) {
      const user = object(data.user_info, 'exchange');
      if (user.aid !== undefined && identifier(user.aid, 'exchange') !== credentials.accountId
        || user.mid !== undefined && text(user.mid, 'exchange') !== credentials.mid) throw new ProbeError('role_mismatch', 'exchange');
    }
    return text(token.token, 'exchange');
  }

  getLToken(credentials: Credentials): Promise<string> { return this.exchangeToken(credentials, 2); }

  async verifyLToken(accountId: string, ltoken: string, mid?: string): Promise<{ accountId: string; mid: string }> {
    const data = await this.request('verifyLtoken', { body: { ltoken: text(ltoken, 'verifyLtoken') },
      cookie: webCookies({ accountId, ltoken, ...(mid ? { mid } : {}) }) });
    const user = object(data.user_info, 'verifyLtoken');
    const verifiedId = identifier(user.aid, 'verifyLtoken');
    if (verifiedId !== accountId || mid && user.mid !== mid) throw new ProbeError('role_mismatch', 'verifyLtoken');
    return { accountId: verifiedId, mid: text(user.mid, 'verifyLtoken') };
  }

  getCookieToken(credentials: Credentials): Promise<string> { return this.exchangeToken(credentials, 4); }

  async getRoles(credentials: Credentials, cookieToken: string): Promise<GameRole[]> {
    return this.listRoles(credentials.accountId, cookieToken, credentials.mid);
  }

  async listRoles(accountId: string, cookieToken: string, mid?: string): Promise<GameRole[]> {
    const data = await this.request('roles', { cookie: webCookies({ accountId, cookieToken, ...(mid ? { mid } : {}) }) });
    if (!Array.isArray(data.list) || data.list.length > 64) throw new ProbeError('protocol', 'roles');
    return data.list.map((value: unknown) => object(value, 'roles'))
      .filter((role) => role.game_biz === 'hk4e_cn')
      .map((role) => {
        if (role.region !== 'cn_gf01' && role.region !== 'cn_qd01') throw new ProbeError('protocol', 'roles');
        return { uid: identifier(role.game_uid, 'roles'), region: role.region, gameBiz: 'hk4e_cn' as const };
      });
  }

  async generateAuthKey(credentials: Credentials, role: GameRole): Promise<string> {
    const data = await this.request('authkey', {
      body: { auth_appid: 'webview_gacha', game_biz: role.gameBiz, game_uid: role.uid, region: role.region },
      cookie: this.sessionCookie(credentials), mode: 'authkey',
    });
    if (data.sign_type !== 2 || data.authkey_ver !== 1) throw new ProbeError('protocol', 'authkey');
    return text(data.authkey, 'authkey');
  }

  async getWishPage(authkey: string, role: GameRole, pool: string, endId = '0'): Promise<WishPage> {
    if (!['100', '200', '301', '302', '500'].includes(pool) || !/^\d{1,128}$/.test(endId)) throw new ProbeError('protocol', 'history');
    const data = await this.request('history', { query: {
      lang: 'zh-cn', auth_appid: 'webview_gacha', authkey, authkey_ver: '1', sign_type: '2',
      gacha_type: pool, size: '20', end_id: endId,
    } });
    const { records, nextId } = parseWishPage(data, pool, endId, role.uid);
    return { records, nextId };
  }

  async getLinkedWishPage(link: ParsedWishLink, pool: string, endId = '0', expectedUid?: string): Promise<LinkedWishPage> {
    if (!['100', '200', '301', '302', '500'].includes(pool) || !/^\d{1,128}$/.test(endId)) throw new ProbeError('protocol', 'history');
    const data = await this.request(link.overseas ? 'historyGlobal' : 'history', { query: {
      lang: 'zh-cn', auth_appid: 'webview_gacha', authkey: link.authkey, authkey_ver: '1', sign_type: '2',
      gacha_type: pool, size: '20', end_id: endId,
    } });
    return parseWishPage(data, pool, endId, expectedUid);
  }

  async getHistoryPage(authkey: string, role: GameRole, pool: string, endId = '0'): Promise<HistoryPage> {
    if (!['100', '200', '301', '302', '500'].includes(pool)) throw new ProbeError('protocol', 'history');
    const data = await this.request('history', { query: {
      lang: 'zh-cn', auth_appid: 'webview_gacha', authkey, authkey_ver: '1', sign_type: '2',
      gacha_type: pool, size: '5', end_id: endId,
    } });
    if (!Array.isArray(data.list) || data.list.length > 5) throw new ProbeError('protocol', 'history');
    let previous = endId;
    for (const value of data.list as unknown[]) {
      const row = object(value, 'history');
      if (identifier(row.uid, 'history') !== role.uid) throw new ProbeError('role_mismatch', 'history');
      const id = identifier(row.id, 'history');
      if (previous !== '0' && BigInt(id) >= BigInt(previous)) throw new ProbeError('protocol', 'history');
      const rawPool = text(row.gacha_type, 'history');
      if ((pool === '301' ? rawPool !== '301' && rawPool !== '400' : rawPool !== pool)) throw new ProbeError('role_mismatch', 'history');
      previous = id;
    }
    return { count: data.list.length, nextId: data.list.length === 0 ? null : previous };
  }
}

function parseWishPage(data: Record<string, unknown>, pool: string, endId: string, expectedUid?: string): LinkedWishPage {
    if (!Array.isArray(data.list) || data.list.length > 20) throw new ProbeError('protocol', 'history');
    let uid: string | null = expectedUid ?? null;
    let previous = endId;
    const records = data.list.map((value: unknown): WishRecord => {
      const row = object(value, 'history');
      const rowUid = identifier(row.uid, 'history');
      if (!/^[1-9]\d{0,19}$/.test(rowUid)) throw new ProbeError('protocol', 'history');
      uid ??= rowUid;
      if (rowUid !== uid) throw new ProbeError('role_mismatch', 'history');
      const id = identifier(row.id, 'history'), itemId = row.item_id === '' || row.item_id === undefined ? null : identifier(row.item_id, 'history'), gachaType = text(row.gacha_type, 'history');
      if (id.length > 128 || itemId !== null && (itemId.length > 64 || BigInt(itemId) <= 0n) || BigInt(id) <= 0n || (previous !== '0' && BigInt(id) >= BigInt(previous))) throw new ProbeError('protocol', 'history');
      if (pool === '301' ? !['301', '400'].includes(gachaType) : gachaType !== pool) throw new ProbeError('role_mismatch', 'history');
      const time = text(row.time, 'history');
      if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time)) throw new ProbeError('protocol', 'history');
      const record: WishRecord = { id, itemId, time, gachaType };
      for (const [raw, field, limit] of [['name', 'name', 512], ['item_type', 'itemType', 64], ['rank_type', 'rankType', 1], ['count', 'count', 1]] as const) {
        if (row[raw] !== undefined && row[raw] !== '') {
          const value = text(row[raw], 'history');
          if (value.length > limit || raw === 'rank_type' && !['3', '4', '5'].includes(value) || raw === 'count' && value !== '1') throw new ProbeError('protocol', 'history');
          record[field] = value;
        }
      }
      previous = id; return record;
    });
    return { uid, records, nextId: records.length ? previous : null };
}

function objectOrNull(value: unknown) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
