// A login capture also contains credentials. Only these cache columns may enter
// a stored snapshot. Keep stringified numbers as strings for downstream exports.
const servantFields = ['id', 'svtId', 'limitCount', 'dispLimitCount', 'lv', 'exp', 'adjustHp', 'adjustAtk',
  'skillLv1', 'skillLv2', 'skillLv3', 'treasureDeviceLv1', 'treasureDeviceLv2', 'treasureDeviceLv3',
  'exceedCount', 'isLock', 'hp', 'atk'];
const fields = {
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
    result[table] = rows.map(row => {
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

export function prepareLogin(input: FgoLoginInput) {
  const { replaced, updated } = input.cache;
  if (replaced.userGame?.length !== 1 || (updated?.userGame?.length ?? 0) > 1) throw new Error('FGO_INVALID_MASTER');
  const masterId = identifier(replaced.userGame[0]?.userId);
  const cache = { replaced: project(replaced, masterId), updated: project(updated ?? {}, masterId) };
  const master = { ...cache.replaced.userGame![0], ...cache.updated.userGame?.[0] };
  if (typeof master.name !== 'string' || !master.name.trim()) throw new Error('FGO_INVALID_MASTER');
  const counts = new Map<string, { num: number; tenNum: number }>();
  for (const table of [cache.replaced, cache.updated]) {
    for (const row of table.userGacha ?? []) {
      const id = identifier(row.gachaId);
      const previous = counts.get(id);
      counts.set(id, { num: fgoInteger(row.num ?? previous?.num), tenNum: fgoInteger(row.tenNum ?? previous?.tenNum ?? 0) });
    }
  }
  return { masterId, name: master.name, level: master.lv == null ? null : fgoInteger(master.lv),
    friendCode: master.friendCode == null ? null : identifier(master.friendCode),
    capturedAt: new Date(input.capturedAt).toISOString(), payload: JSON.stringify({ cache }), counts };
}
