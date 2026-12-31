import { decodeFgoLogin, fgoInteger, fgoLoginDocument, isFgoFriendPool, type FgoLoginInput } from './fgo.js';

export const MAX_FGO_ARCHIVE_BYTES = 50 * 1024 * 1024;
export const FGO_ARCHIVE_FORMAT = 'GachaRecordsViewer:FGO-CN';

export interface FgoDraw {
  gachaId: string; historyId: string; slot: number; drawnAt: string;
  itemId: string; itemType: string; source: 'file' | 'online';
}
export interface FgoHistory { masterId: string; draws: FgoDraw[] }
export interface FgoArchive extends FgoHistory {
  format: typeof FGO_ARCHIVE_FORMAT; version: 1;
  login: ReturnType<typeof fgoLoginDocument>; loginSource: FgoLoginInput['source'];
  counts: { gachaId: string; num: number; tenNum: number; observedAt: string }[];
}
export interface FgoMergeResult {
  id: string; inserted: number; duplicates: number; updated: boolean; addedPools: number; updatedPools: number;
}

type FriendPool = (id: string) => boolean;
type Row = Record<string, unknown>;
function invalid(): never { throw new Error('FGO_INVALID_ARCHIVE'); }
function row(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Row;
}
function id(value: unknown) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === 'string' && /^[1-9]\d{0,31}$/.test(value)) return value;
  return invalid();
}
function checkMaster(value: unknown, masterId: string) {
  if (id(value) !== masterId) throw new Error('FGO_MASTER_MISMATCH');
}
function timestamp(value: unknown, latest: number) {
  if (typeof value !== 'string' || new Date(value).toISOString() !== value
    || Date.parse(value) < 1400000000000 || Date.parse(value) > latest || Date.parse(value) % 1000) invalid();
  return value;
}
function source(value: unknown) {
  if (value !== 'file' && value !== 'online') invalid();
  return value;
}

export function fgoDrawKey(draw: Pick<FgoDraw, 'gachaId' | 'historyId' | 'slot'>) {
  return draw.gachaId + '/' + draw.historyId + '/' + draw.slot;
}
function add(draws: Map<string, FgoDraw>, draw: FgoDraw) {
  const key = fgoDrawKey(draw), old = draws.get(key);
  if (old && old.itemId !== draw.itemId) throw new Error('FGO_DRAW_CONFLICT');
  draws.set(key, draw);
}

// Use identical keys for the game client and imported history responses.
export function parseFgoSummons(rows: unknown[], masterId: string, gachaId: string, captured: number) {
  const values = new Map<string, FgoDraw>(), offsets = new Map<string, number>();
  for (const value of rows) {
    const entry = row(value);
    if (id(entry.gachaId) !== gachaId) invalid();
    if (entry.userId != null) checkMaster(entry.userId, masterId);
    const seconds = fgoInteger(entry.createdAt ?? entry.drawAt), item = fgoInteger(entry.objectId ?? entry.svtId);
    const copies = fgoInteger(entry.num ?? 1);
    if (!item || seconds < 1400000000 || seconds > captured + 300 || copies < 1 || copies > 100) invalid();
    const group = seconds + ':' + item;
    const historyId = entry.idx == null ? group + ':occ:' + (offsets.get(group) ?? 0) : seconds + ':idx:' + fgoInteger(entry.idx);
    offsets.set(group, (offsets.get(group) ?? 0) + 1);
    for (let slot = 0; slot < copies; slot++) {
      add(values, { gachaId, historyId, slot, drawnAt: new Date(seconds * 1000).toISOString(),
        itemId: String(item), itemType: 'card', source: 'online' });
      if (values.size > 50000) invalid();
    }
  }
  return [...values.values()];
}

// A capture may contain login secrets alongside the history. Project locally.
export function decodeFgoHistory(document: unknown, masterId: string, friend?: FriendPool, now = Date.now()) {
  const rows: unknown[] = [];
  function append(table: unknown) {
    if (!Array.isArray(table)) invalid();
    for (const value of table) rows.push(value);
  }
  if (Array.isArray(document)) append(document);
  else {
    const root = row(document);
    for (const base of [root, root.cache]) {
      if (base == null) continue;
      for (const section of [base, row(base).replaced, row(base).updated]) {
        if (section == null) continue;
        const fields = row(section);
        for (const key of [fields.userId, fields.masterId]) if (key != null) checkMaster(key, masterId);
        if (Array.isArray(fields.userGame)) {
          for (const game of fields.userGame) {
            const user = row(game).userId;
            if (user != null) checkMaster(user, masterId);
          }
        }
        const table = fields.userGachaDrawHistory;
        if (table !== undefined) append(table);
      }
    }
  }
  let unidentified = false;
  const pools = new Map<string, unknown[]>();
  for (const value of rows) {
    const entry = row(value), key = id(entry.gachaId);
    if (entry.userId == null) unidentified = true;
    else checkMaster(entry.userId, masterId);
    if (isFgoFriendPool(key) || friend?.(key)) continue;
    if (!pools.has(key)) pools.set(key, []);
    pools.get(key)!.push(entry);
  }
  const draws: FgoDraw[] = [];
  for (const [key, group] of pools) {
    for (const draw of parseFgoSummons(group, masterId, key, Math.floor(now / 1000))) {
      draw.source = 'file';
      draws.push(draw);
      if (draws.length > 300000) invalid();
    }
  }
  if (!draws.length) invalid();
  return { history: { masterId, draws }, unidentified };
}

export function validateFgoHistory(document: unknown, masterId: string, friend?: FriendPool, now = Date.now()): FgoHistory {
  const data = row(document);
  checkMaster(data.masterId, masterId);
  if (!Array.isArray(data.draws)) invalid();
  const draws = new Map<string, FgoDraw>();
  for (const value of data.draws) {
    const entry = row(value), gachaId = id(entry.gachaId);
    if (entry.userId != null) checkMaster(entry.userId, masterId);
    if (isFgoFriendPool(gachaId) || friend?.(gachaId)) continue;
    const itemId = id(entry.itemId), slot = fgoInteger(entry.slot);
    const drawnAt = timestamp(entry.drawnAt, now + 300000), seconds = Date.parse(drawnAt) / 1000;
    const historyId = entry.historyId;
    if (entry.itemType !== 'card' || slot >= 100 || typeof historyId !== 'string'
      || !/:(?:0|[1-9]\d{0,9})$/.test(historyId)) invalid();
    const suffix = fgoInteger(historyId.slice(historyId.lastIndexOf(':') + 1));
    if (historyId !== seconds + ':idx:' + suffix && historyId !== seconds + ':' + itemId + ':occ:' + suffix) invalid();
    const size = draws.size;
    add(draws, { gachaId, historyId, slot, drawnAt, itemId, itemType: 'card', source: source(entry.source) });
    if (draws.size === size) invalid();
  }
  return { masterId, draws: [...draws.values()] };
}

export function decodeFgoArchive(document: unknown, friend?: FriendPool, now = Date.now()) {
  const data = row(document);
  if (data.format !== FGO_ARCHIVE_FORMAT || data.version !== 1 || !Array.isArray(data.counts)) invalid();
  const login = decodeFgoLogin(data.login, friend), latest = Date.parse(login.capturedAt);
  if (latest > now + 300000) throw new Error('FGO_INVALID_TIME');
  const history = validateFgoHistory(data, login.masterId, friend, now);
  const counts = new Map<string, FgoArchive['counts'][number]>();
  for (const value of data.counts) {
    const entry = row(value), gachaId = id(entry.gachaId);
    if (isFgoFriendPool(gachaId) || friend?.(gachaId)) continue;
    if (counts.has(gachaId)) invalid();
    counts.set(gachaId, { gachaId, num: fgoInteger(entry.num), tenNum: fgoInteger(entry.tenNum),
      observedAt: timestamp(entry.observedAt, latest) });
  }
  for (const [key, expected] of login.counts) {
    const count = counts.get(key);
    if (!count || count.num !== expected.num || count.tenNum !== expected.tenNum || count.observedAt !== login.capturedAt) invalid();
  }
  const input: FgoLoginInput = { cache: login.cache, capturedAt: login.capturedAt, source: source(data.loginSource) };
  const archive: FgoArchive = { format: FGO_ARCHIVE_FORMAT, version: 1, ...history, counts: [...counts.values()],
    loginSource: input.source, login: fgoLoginDocument(input, friend) };
  return { archive, input, name: login.name };
}
