// A login capture also contains credentials. Only these cache columns may enter
// a stored snapshot. Keep stringified numbers as strings for downstream exports.
const servantFields = ['id', 'svtId', 'limitCount', 'dispLimitCount', 'lv', 'exp', 'adjustHp', 'adjustAtk',
  'skillLv1', 'skillLv2', 'skillLv3', 'treasureDeviceLv1', 'treasureDeviceLv2', 'treasureDeviceLv3',
  'exceedCount', 'isLock', 'hp', 'atk'];
const fields = {
  // Keep only a public region hint for Chaldea. No original script, URLs or SDK identifiers.
  mstTotalLogin: [],
  userGame: ['id', 'name', 'friendCode', 'lv', 'exp', 'qp', 'mana', 'rarePri', 'freeStone', 'chargeStone'],
  userGacha: ['gachaId', 'num', 'tenNum', 'freeDrawAt', 'status'],
  userGachaExtraCount: ['extraGroupId', 'count'],
  userGachaPickupCollateral: ['gachaPickupCollateralGroupId', 'type', 'rarity', 'stackLoseNum', 'getNum'],
  userSvt: servantFields,
  userSvtStorage: servantFields,
  userSvtCollection: ['svtId', 'status', 'maxLv', 'maxHp', 'maxAtk', 'maxLimitCount', 'friendship', 'friendshipRank',
    'getNum', 'totalGetNum', 'costumeIds', 'skillLv1', 'skillLv2', 'skillLv3', 'treasureDeviceLv1'],
  userSvtCoin: ['svtId', 'num'],
  userSvtAppendPassiveSkill: ['svtId', 'unlockNums', 'exchangeNum'],
  userSvtAppendPassiveSkillLv: ['userSvtId', 'appendPassiveSkillNums', 'appendPassiveSkillLvs'],
  userCommandCode: ['id', 'commandCodeId', 'status', 'status2'],
  userCommandCodeCollection: ['commandCodeId', 'status', 'getNum'],
  userSvtCommandCard: ['svtId', 'commandCardParam'],
  userSvtCommandCode: ['svtId', 'userCommandCodeIds'],
  userSvtFirstGetTime: ['svtId', 'getTime'],
  userSvtGrand: ['grandGraphId', 'userSvtId', 'svtId', 'limitCount', 'lv', 'exp', 'hp', 'atk', 'adjustHp', 'adjustAtk',
    'skillId1', 'skillId2', 'skillId3', 'skillLv1', 'skillLv2', 'skillLv3', 'treasureDeviceId', 'treasureDeviceLv', 'exceedCount'],
  userClassBoardSquare: ['classBoardBaseId', 'classBoardSquareIds', 'classBoardUnlockSquareIds'],
  userLogin: ['seqLoginCount', 'totalLoginCount', 'lastLoginAt'],
  userQuest: ['questId', 'questPhase', 'clearNum', 'isEternalOpen', 'expireAt', 'isNew', 'lastStartedAt', 'challengeNum', 'status'],
  userShop: ['shopId', 'num', 'flag', 'resetNum'],
  userItem: ['itemId', 'num'],
  userEquip: ['id', 'equipId', 'lv', 'exp'],
};

type Scalar = string | number | boolean | null;
type CacheRow = Record<string, Scalar | Scalar[]>;
type Tables = Partial<Record<keyof typeof fields, CacheRow[]>>;
export interface FgoLoginInput {
  source: 'file' | 'online';
  capturedAt: string;
  cache: { replaced: Tables; updated?: Tables };
}

function validScalar(value: unknown): value is Scalar {
  return value === null || typeof value === 'string' || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value));
}

function project(tables: Tables, masterId: string) {
  const result: Tables = {};
  for (const table of Object.keys(fields) as (keyof typeof fields)[]) {
    const rows = tables[table];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new Error('FGO_INVALID_CACHE');
    if (table === 'mstTotalLogin') {
      if (rows.some(row => typeof row?.script === 'string' && row.script.includes('biligame.net'))) {
        result.mstTotalLogin = [{ script: '{"regionHost":"biligame.net"}' }];
      }
      continue;
    }
    result[table] = rows.map(row => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('FGO_INVALID_CACHE');
      if (row.userId !== undefined && String(row.userId) !== masterId) throw new Error('FGO_MASTER_MISMATCH');
      const projected: CacheRow = {};
      for (const field of ['userId', 'createdAt', 'updatedAt', ...fields[table]]) {
        const value = row[field];
        if (value === undefined) continue;
        if (!validScalar(value) && !(Array.isArray(value) && value.every(validScalar))) throw new Error('FGO_INVALID_CACHE');
        projected[field] = value;
      }
      return projected;
    });
  }
  return result;
}

function identifier(value: unknown) {
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  throw new Error('FGO_INVALID_NUMBER');
}

export function fgoInteger(value: unknown) {
  const number = Number(identifier(value));
  if (number > 2147483647) throw new Error('FGO_INVALID_NUMBER');
  return number;
}

export function prepareLogin(input: FgoLoginInput, friendPool?: (id: string) => boolean) {
  const { replaced, updated } = input.cache;
  if (replaced.userGame?.length !== 1 || (updated?.userGame?.length ?? 0) > 1) throw new Error('FGO_INVALID_MASTER');
  const masterId = identifier(replaced.userGame[0]?.userId);
  const cache = { replaced: project(replaced, masterId), updated: project(updated ?? {}, masterId) };
  const master = { ...cache.replaced.userGame![0], ...cache.updated.userGame?.[0] };
  if (typeof master.name !== 'string' || !master.name.trim()) throw new Error('FGO_INVALID_MASTER');
  const counts = new Map<string, { num: number; tenNum: number }>();
  for (const table of [cache.replaced, cache.updated]) {
    if (table.userGacha) table.userGacha = table.userGacha.filter(row => {
      const id = identifier(row.gachaId);
      return !isFgoFriendPool(id) && !friendPool?.(id);
    });
    for (const row of table.userGacha ?? []) {
      const id = identifier(row.gachaId);
      const previous = counts.get(id);
      counts.set(id, { num: fgoInteger(row.num ?? previous?.num), tenNum: fgoInteger(row.tenNum ?? previous?.tenNum ?? 0) });
    }
  }
  return { masterId, name: master.name, level: master.lv == null ? null : fgoInteger(master.lv),
    friendCode: master.friendCode == null ? null : identifier(master.friendCode),
    capturedAt: new Date(input.capturedAt).toISOString(), cache, counts };
}

export const MAX_FGO_LOGIN_BYTES = 32 * 1024 * 1024;

export interface FgoPoolAnalysis {
  target: { id: string; name: string } | null;
  status: 'single' | 'multiple' | 'unresolved' | 'noTarget' | 'special' | 'unknown';
  shared: boolean;
  rule: 'once' | 'repeat' | null;
  counter: { misses: number; hits: number } | null;
  uncertainOrder: boolean;
}

export interface FgoRecordPool {
  id: string; name: string | null; openedAt: number | null; closedAt: number | null;
  reported: number | null; recorded: number; observedAt: string | null;
  analysis?: FgoPoolAnalysis;
}
export interface FgoRecordCard {
  id: string; name: string | null; rarity: number | null;
  kind: 'servant' | 'equip' | 'other' | 'unknown';
}
export interface FgoRecords {
  pools: FgoRecordPool[];
  cards: FgoRecordCard[];
  draws: { gachaId: string; itemId: string; drawnAt: string; source: 'file' | 'online' }[];
}

export type FgoServer = 'android' | 'ios';
export interface FgoSyncJob {
  id: string; mid: string; server: FgoServer; startedAt: string; finishedAt: string | null;
  state: 'running' | 'success' | 'partial' | 'failed' | 'interrupted';
  stage: 'version' | 'authorize' | 'login' | 'snapshot' | 'history';
  profileId?: string; masterId?: string; updated?: boolean; poolId?: string;
  total: number; checked: number; inserted: number; duplicates: number;
  complete: number; skipped: number; incomplete: number; failedPools: string[];
  reason?: 'authorization' | 'response' | 'network' | 'storage' | 'missingPool' | 'interrupted';
}

export interface FgoProfileSummary {
  id: string; masterId: string; name: string; friendCode: string | null; level: number | null;
  source: FgoLoginInput['source'] | null; capturedAt: string | null; poolCount: number; dataVersion: number;
}
export interface FgoImportResult { id: string; updated: boolean; addedPools: number }

export interface FgoAccount {
  id: string; mid: string; authorizedAt: string; expiresAt: string | null; expired: boolean;
}
export interface FgoQrSession {
  id: string; status: 'waiting' | 'scanned' | 'authorized' | 'expired' | 'cancelled';
  expiresAt: string; mid?: string;
}
export interface FgoQrStart { session: FgoQrSession; image: string }

export interface FgoServantCopy {
  storage: boolean; grand: boolean; locked: boolean | null;
  level: number | null; ascension: number | null; np: number | null;
  hp: number | null; atk: number | null;
  skills: (number | null)[];
  append: { unlocked: boolean; level: number | null }[];
}

export interface FgoServant {
  no: number; ids: string[]; name: string; className: string | null; rarity: number;
  obtained: boolean; bond: number | null; bondPoints: number | null; coins: number | null;
  highestLevel: number | null; costumes: number | null; firstObtained: number | null;
  copies: FgoServantCopy[];
}

export interface FgoServantArchive {
  capturedAt: string; entries: FgoServant[]; unidentifiedCards: number;
}

export interface FgoOverview {
  login: { totalDays: number | null; streakDays: number | null };
  resources: {
    freeStone: number | null; paidStone: number | null; fragments: number | null;
    tickets: number | null; qp: number | null; mana: number | null; rarePrisms: number | null;
  };
  inventory: {
    cards: number; servants: number; fiveStarServants: number; equips: number; unidentified: number;
  };
  summons: {
    pools: number; reported: number | null; recorded: number; unnamed: number;
    top: { id: string; name: string | null; count: number }[];
  };
}

// CN friend-point banners present in the public catalog at release.
// Servers also consult the current catalog for later additions.
export function isFgoFriendPool(id: string) {
  return /^\d+$/.test(id) && Number(id) >= 1 && Number(id) <= 19;
}

export function decodeFgoLogin(document: unknown, friendPool?: (id: string) => boolean) {
  const doc = document as { response?: { nid: string; resCode: string }[]; cache?: FgoLoginInput['cache'] & { serverTime?: number } };
  const cache = doc?.cache;
  if (!Array.isArray(doc?.response) || !doc.response.some(row => row?.nid === 'login' && ['00', '0'].includes(row.resCode))
    || !cache?.replaced || !Array.isArray(cache.replaced.userSvt) || !cache.replaced.userSvt.length
    || !Array.isArray(cache.replaced.userItem) || !Array.isArray(cache.replaced.userSvtCollection)
    || (cache.updated != null && (typeof cache.updated !== 'object' || Array.isArray(cache.updated)))) {
    throw new Error('FGO_INVALID_LOGIN');
  }
  const seconds = Number(identifier(cache.serverTime));
  if (!Number.isSafeInteger(seconds) || seconds < 1400000000 || seconds > 9999999999) throw new Error('FGO_INVALID_TIME');
  const data = prepareLogin({ cache, source: 'file', capturedAt: new Date(seconds * 1000).toISOString() }, friendPool);
  for (const row of data.cache.replaced.userSvt!) { identifier(row.id); identifier(row.svtId); }
  for (const row of data.cache.replaced.userSvtCollection!) identifier(row.svtId);
  for (const row of data.cache.replaced.userItem!) { identifier(row.itemId); identifier(row.num); }
  if (data.masterId.length > 32 || data.name.length > 100 || data.name.includes('\0')) throw new Error('FGO_INVALID_MASTER');
  return data;
}

// Build a login-response-shaped document from projected fields only. Never
// serialise the raw response, sign, user table, or the actual channel account ID.
export function fgoLoginDocument(input: FgoLoginInput, friendPool?: (id: string) => boolean) {
  const { cache, capturedAt } = prepareLogin(input, friendPool);
  const userGame = cache.replaced.userGame!.map(row => ({ ...row, appuid: null }));
  return {
    response: [{ nid: 'login', resCode: '00', success: {} }],
    cache: { serverTime: Date.parse(capturedAt) / 1000, updated: cache.updated, deleted: {},
      replaced: { ...cache.replaced, userGame } },
  };
}
