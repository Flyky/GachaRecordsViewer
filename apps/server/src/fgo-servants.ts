import type { FgoLoginInput, FgoServant, FgoServantArchive, FgoServantCopy } from '@gacha/contracts';
import { isFgoServant, type FgoItem } from './fgo-catalog.js';

type Cache = FgoLoginInput['cache'];
type Row = NonNullable<Cache['replaced']['userSvt']>[number];
type Dictionary = { get(id: string): FgoItem | undefined; idsWhere(test: (item: FgoItem) => boolean): string[] };

export function amount(value: unknown) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function byKey(cache: Cache, table: keyof Cache['replaced'], key = 'svtId') {
  const map = new Map<string, Row>();
  for (const section of [cache.replaced, cache.updated]) {
    for (const row of section?.[table] ?? []) {
      if (row[key] == null) continue;
      const id = String(row[key]);
      map.set(id, { ...map.get(id), ...row });
    }
  }
  return map;
}

// Instance IDs may be wider than a JS number. An updated row can move a
// copy into storage or change a single field without restating the svtId.
export function ownedCards(cache: Cache) {
  const cards = new Map<string, { storage: boolean; row: Row }>();
  for (const section of [cache.replaced, cache.updated]) {
    for (const table of ['userSvt', 'userSvtStorage'] as const) {
      for (const patch of section?.[table] ?? []) {
        if (patch.id == null) continue;
        const id = String(patch.id), row = { ...cards.get(id)?.row, ...patch };
        if (row.svtId != null) cards.set(id, { storage: table === 'userSvtStorage', row });
      }
    }
  }
  return cards;
}

function appendSkills(shared?: Row, instance?: Row): FgoServantCopy['append'] {
  const unlocked = new Set(Array.isArray(shared?.unlockNums) ? shared.unlockNums.map(amount) : []);
  const numbers = Array.isArray(instance?.appendPassiveSkillNums) ? instance.appendPassiveSkillNums.map(amount) : [];
  const levels = Array.isArray(instance?.appendPassiveSkillLvs) ? instance.appendPassiveSkillLvs : [];
  return [100, 101, 102, 103, 104].map(slot => {
    const index = numbers.indexOf(slot);
    const level = index < 0 ? null : amount(levels[index]);
    return { unlocked: unlocked.has(slot) || !!level, level: level || null };
  });
}

export function fgoServants(snapshot: FgoLoginInput, dictionary: Dictionary): FgoServantArchive {
  const { cache, capturedAt } = snapshot;
  const collection = byKey(cache, 'userSvtCollection'), coins = byKey(cache, 'userSvtCoin');
  const first = byKey(cache, 'userSvtFirstGetTime'), unlocks = byKey(cache, 'userSvtAppendPassiveSkill');
  const append = byKey(cache, 'userSvtAppendPassiveSkillLv', 'userSvtId');
  const grands = new Set([...byKey(cache, 'userSvtGrand', 'grandGraphId').values()]
    .filter(row => row.userSvtId != null).map(row => String(row.userSvtId)));
  const entries = new Map<number, FgoServant>();
  const lookup = new Map<string, FgoServant>();
  for (const id of dictionary.idsWhere(isFgoServant)) {
    const item = dictionary.get(id)!;
    const entry: FgoServant = entries.get(item.collectionNo) ?? {
      no: item.collectionNo, ids: [], name: item.name, className: item.className, rarity: item.rarity,
      obtained: false, bond: null, bondPoints: null, coins: null, highestLevel: null,
      costumes: null, firstObtained: null, copies: [],
    };
    entry.ids.push(id);
    entries.set(entry.no, entry);
    lookup.set(id, entry);

    const info = collection.get(id), max = amount(info?.maxLv);
    const date = amount(first.get(id)?.getTime);
    if (date && date >= 1400000000 && date * 1000 <= Date.parse(capturedAt)) {
      entry.firstObtained = Math.min(entry.firstObtained ?? date, date);
    }
    entry.obtained ||= !!entry.firstObtained || !!max || !!amount(info?.totalGetNum) || !!amount(info?.getNum);
    if (max) entry.highestLevel = Math.max(entry.highestLevel ?? 0, max);
    const bond = amount(info?.friendshipRank), points = amount(info?.friendship);
    if (bond !== null && bond >= (entry.bond ?? 0)) {
      entry.bond = bond;
      entry.bondPoints = points;
    }
    const coin = amount(coins.get(id)?.num);
    if (coin !== null) entry.coins = Math.max(entry.coins ?? 0, coin);
    if (Array.isArray(info?.costumeIds)) entry.costumes = Math.max(entry.costumes ?? 0, info.costumeIds.length);
  }

  let unidentifiedCards = 0;
  for (const [instance, { row, storage }] of ownedCards(cache)) {
    const id = String(row.svtId), entry = lookup.get(id);
    if (!entry) {
      if (!dictionary.get(id)) unidentifiedCards++;
      continue;
    }
    const lock = amount(row.isLock);
    entry.obtained = true;
    entry.copies.push({
      storage, grand: grands.has(instance), locked: typeof row.isLock === 'boolean' ? row.isLock : lock === null ? null : lock > 0,
      level: amount(row.lv), ascension: amount(row.limitCount), np: amount(row.treasureDeviceLv1),
      hp: amount(row.hp), atk: amount(row.atk), skills: [row.skillLv1, row.skillLv2, row.skillLv3].map(amount),
      append: appendSkills(unlocks.get(id), append.get(instance)),
    });
  }
  for (const entry of entries.values()) {
    entry.copies.sort((a, b) => (b.level ?? -1) - (a.level ?? -1) || (b.np ?? -1) - (a.np ?? -1)
      || Number(a.storage) - Number(b.storage));
  }
  return { capturedAt, entries: [...entries.values()].sort((a, b) => a.no - b.no), unidentifiedCards };
}
