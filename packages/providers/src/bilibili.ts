import { createHash } from 'node:crypto';
import QRCode from 'qrcode';

export type BiliPoll =
  | { status: 'waiting' | 'scanned' | 'expired' | 'cancelled' }
  | { status: 'authorized'; mid: string; accessToken: string; expiresIn: number | null };

export interface BiliQrClient {
  create(signal: AbortSignal): Promise<{ code: string; image: string }>;
  poll(code: string, signal: AbortSignal): Promise<BiliPoll>;
}

type TokenData = { mid?: unknown; access_token?: unknown; expires_in?: unknown };
type PassportResponse = { code: number; data?: TokenData & { url?: unknown; auth_code?: unknown; token_info?: TokenData } };

// Published Bilibili TV QR protocol parameters. The request signature is
// required by Passport and is unrelated to encryption of stored credentials.
const endpoint = 'https://passport.bilibili.com/x/passport-tv-login/qrcode/';
export function biliQrClient(fetcher = globalThis.fetch): BiliQrClient {
  async function post(action: 'auth_code' | 'poll', signal: AbortSignal, code?: string) {
    const fields = new URLSearchParams({ appkey: '4409e2ce8ffd12b8', local_id: '0', ts: String(Math.floor(Date.now() / 1000)) });
    if (code) fields.set('auth_code', code);
    fields.sort();
    fields.set('sign', createHash('md5').update(fields.toString() + '59b43e04ad6965f34319062b478f83dd').digest('hex'));
    const res = await fetcher(endpoint + action, {
      method: 'POST', body: fields, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      redirect: 'error', credentials: 'omit', headers: { Accept: 'application/json', 'User-Agent': 'GachaRecordsViewer' },
    });
    if (!res.ok) throw new Error('BILI_UNAVAILABLE');
    return await res.json() as PassportResponse;
  }

  return {
    async create(signal) {
      const { code, data } = await post('auth_code', signal);
      if (code !== 0 || typeof data?.auth_code !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(data.auth_code)
        || typeof data.url !== 'string' || data.url.length > 2048) throw new Error('BILI_QR_INVALID');
      const url = new URL(data.url);
      if (url.origin !== 'https://passport.bilibili.com' || url.username || url.password
        || url.pathname !== '/x/passport-tv-login/h5/qrcode/auth'
        || url.searchParams.get('auth_code') !== data.auth_code) throw new Error('BILI_QR_INVALID');
      return { code: data.auth_code, image: await QRCode.toDataURL(data.url, { width: 280, margin: 4 }) };
    },
    async poll(ticket, signal) {
      const { code, data } = await post('poll', signal, ticket);
      if (code === 86039 || code === 86101) return { status: 'waiting' };
      if (code === 86090) return { status: 'scanned' };
      if (code === 86038) return { status: 'expired' };
      if (code === 86040) return { status: 'cancelled' };
      if (code !== 0 || !data) throw new Error('BILI_QR_REJECTED');
      const token = data.token_info ?? data;
      const mid = token.mid ?? data.mid, accessToken = token.access_token ?? data.access_token;
      const lifetime = Number(token.expires_in ?? data.expires_in);
      if ((typeof mid !== 'string' && !Number.isSafeInteger(mid)) || !/^[1-9]\d{0,19}$/.test(String(mid))
        || typeof accessToken !== 'string' || !accessToken.trim() || accessToken.length > 4096) throw new Error('BILI_QR_INVALID');
      // Do not retain cookies, refresh tokens or any other account data.
      return { status: 'authorized', mid: String(mid), accessToken,
        expiresIn: Number.isSafeInteger(lifetime) && lifetime > 0 && lifetime < 1e10 ? lifetime : null };
    },
  };
}
