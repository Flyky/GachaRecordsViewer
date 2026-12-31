import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { unzipSync } from 'node:zlib';

type Row = Record<string, unknown>;
type Stage = 'version' | 'authorize' | 'login' | 'snapshot' | 'history';
interface Options {
  server: 'android' | 'ios'; mid: string; accessToken: string; deviceId: string;
  signal: AbortSignal; before: (stage: Stage) => Promise<void>;
}
export interface FgoGameClient {
  login(options: Options): Promise<{ masterId: string; document: unknown; history(id: string): Promise<unknown[]> }>;
}
export class FgoGameError extends Error {
  constructor(readonly reason: 'network' | 'response') { super(reason); }
}
function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new FgoGameError('response');
  return value as Row;
}
function field(value: unknown, numeric = false) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) throw new FgoGameError('response');
  const text = String(value);
  if (!text || (numeric && !/^\d{1,32}$/.test(text))) throw new FgoGameError('response');
  return text;
}

// FGO CN uses a new game session for each confirmed refresh. Never cache its
// cookies or session keys between jobs, or accept a host from a response.
const servers = {
  android: { host: 'https://line3-s2-bili-fate.bilibiligame.net', rkchannel: '24', uPlat: '3' },
  ios: { host: 'https://line3-s2-ios-fate.bilibiligame.net', rkchannel: '996', uPlat: '2' },
};
const sessionKey = (value: unknown) => createHash('md5').update('B5UI78B3486A7B48IB9AUF8E8P97CPI9' + field(value)).digest('hex');

function decode(text: string, nid: string) {
  try {
    const raw = text.trim();
    const decoded = raw.startsWith('{') ? raw : decodeURIComponent(raw);
    const bytes = decoded.startsWith('{') ? Buffer.from(decoded) : Buffer.from(decoded, 'base64');
    const json = bytes[0] === 0x1f || bytes[0] === 0x78 ? unzipSync(bytes, { maxOutputLength: 48 * 1024 * 1024 }) : bytes;
    const doc = row(JSON.parse(json.toString('utf8').trim()));
    if (!Array.isArray(doc.response)) throw new FgoGameError('response');
    const entries = doc.response.map(row);
    const result = entries.find(entry => (entry.nid ?? '') === nid)
      ?? ((nid === '' || nid === 'login_to_membercenter') && entries.length === 1 ? entries[0] : undefined);
    if (!result || !['00', '0'].includes(String(result.resCode)) || (result.fail && Object.keys(result.fail).length)) {
      throw new FgoGameError('response');
    }
    return { doc, data: result.success && typeof result.success === 'object' && !Array.isArray(result.success)
      ? row(result.success) : result,
      next: result.usk || entries.find(entry => entry.usk)?.usk };
  } catch { throw new FgoGameError('response'); }
}

function historyRows(doc: Row) {
  const rows: unknown[] = [];
  let found = false;
  for (const base of [doc.cache, doc]) {
    if (!base) continue;
    for (const key of ['replaced', 'updated']) {
      const section = row(base)[key];
      if (!section || Array.isArray(section)) continue;
      const table = row(section).userGachaDrawHistory;
      if (table === undefined) continue;
      if (!Array.isArray(table)) throw new FgoGameError('response');
      found = true;
      rows.push(...table);
    }
  }
  if (!found) throw new FgoGameError('response');
  return rows;
}

export function fgoGameClient(fetcher = globalThis.fetch, delayMs = 1000): FgoGameClient {
  return { async login({ server, mid, accessToken, deviceId, signal, before }) {
    const { host, rkchannel, uPlat } = servers[server];
    const started = performance.now(), cookies = new Map<string, string>();
    async function request(url: string, limit: number, init: RequestInit = {}) {
      try {
        const response = await fetcher(url, { ...init, credentials: 'omit', redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(init.body ? 35000 : 10000)]) });
        if (!response.ok || !response.body) throw new FgoGameError('network');
        if (init.body) for (const cookie of response.headers.getSetCookie()) {
          const pair = cookie.split(';')[0]!, index = pair.indexOf('=');
          if (index > 0) cookies.set(pair.slice(0, index), pair);
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const reader = response.body.getReader();
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > limit) { await reader.cancel(); throw new FgoGameError('response'); }
          chunks.push(Buffer.from(part.value));
        }
        return Buffer.concat(chunks).toString('utf8');
      } catch (error) {
        if (error instanceof FgoGameError) throw error;
        throw new FgoGameError('network');
      }
    }

    await before('version');
    const config = await request('https://static.biligame.com/config/fgo.config.js', 512 * 1024);
    const appVer = field((config.match(/FateGO_(\d+\.\d+\.\d+)/i) ?? config.match(/(\d+\.\d+\.\d+)_/))?.[1]);
    let dataVer = '0', dateVer = '0';
    async function send(stage: Stage, path: string, nid: string, fields: Record<string, string>) {
      if (stage !== 'authorize') await wait(delayMs, undefined, { signal });
      await before(stage);
      const body = new URLSearchParams({
        deviceid: deviceId, os: 'Android OS 9 / API-28', ptype: 'Android', appVer, dateVer, dataVer,
        lastAccessTime: String(Math.floor(Date.now() / 1000)), try: '', rkchannel, cPlat: '3', uPlat,
        developmentAuthCode: 'aK8mTxBJCwZyxBjNJSKA5xCWL7zKtgZEQNiZmffXUbyQd5aLun',
        idempotencyKey: randomUUID(), ...fields,
      });
      const text = await request(host + '/rongame_beta/rgfate/' + path, 48 * 1024 * 1024, {
        method: 'POST', body, headers: { 'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9)',
          'X-Unity-Version': '2019.4.40f1', ...(cookies.size ? { Cookie: [...cookies.values()].join('; ') } : {}) },
      });
      return decode(text, nid);
    }
    const sdk = { s: '1', v: '1.0.1', mac: '0', imei: '', rksdkid: '1' };
    const { data: member } = await send('authorize', '60_member/logintomembercenter.php', 'login_to_membercenter',
      { ...sdk, t: '22360', bundleid: 'com.bilibili.fatego', username: '', type: 'token', rkuid: mid,
        access_token: accessToken, version: '0' });
    dataVer = field(member.dataVer ?? 0, true);
    dateVer = field(member.dateVer ?? dataVer, true);
    const { data: login } = await send('login', '60_1001/login.php', '', {
      ...sdk, t: '20399', userAgent: '1', rgsid: '1001', rguid: field(member.rguid), rgusk: field(member.rgusk),
      idfa: '', type: 'login', nickname: '', assetbundleFolder: '',
    });
    const masterId = field(login.sguid, true);
    let usk = sessionKey(login.sgusk);
    async function action(stage: 'snapshot' | 'history', extra: Record<string, string>) {
      const key = stage === 'snapshot' ? 'toplogin' : 'gachadrawhistory';
      const query = new URLSearchParams({ _key: key, _userId: masterId, _clientLocalTime: ((performance.now() - started) / 1000).toFixed(5) });
      const reply = await send(stage, '60_1001/ac.php?' + query, stage === 'snapshot' ? 'login' : 'gacha_draw_history',
        { ac: 'action', key, usk, umk: '', rgsid: '1001', userAgent: '1', userId: masterId, ...extra });
      if (reply.next) usk = sessionKey(reply.next);
      return reply.doc;
    }
    const document = await action('snapshot', { nickname: String(login.nickname ?? ''), sgtype: String(login.sgtype ?? 2),
      sgtag: String(login.sgtag ?? '') });
    return { masterId, document, async history(gachaId) {
      return historyRows(await action('history', { gachaId: field(gachaId, true) }));
    } };
  } };
}
