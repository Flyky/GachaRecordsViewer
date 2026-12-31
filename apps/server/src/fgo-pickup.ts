import type { FgoLoginInput, FgoPoolAnalysis, FgoRecordPool } from '@gacha/contracts';
import { isFgoServant, type FgoBanner, type FgoItem } from './fgo-catalog.js';

// CN New Year 2023 and the ninth anniversary. The Atlas CN schedule places
// banner 5002906 at 22:00 on July 27, before the July 28 maintenance.
const first = Date.parse('2022-12-30T14:00:00+08:00') / 1000;
const repeat = Date.parse('2025-07-28T00:00:00+08:00') / 1000;

function number(value: unknown) {
  return /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : -1;
}

function counters(snapshot?: FgoLoginInput) {
  const byPool = new Map<string, { at: number; num: number }>();
  const groups = new Map<string, { at: number; hits: number; misses: number }>();
  for (const section of [snapshot?.cache.replaced, snapshot?.cache.updated]) {
    for (const row of section?.userGacha ?? []) {
      const id = String(row.gachaId), previous = byPool.get(id);
      byPool.set(id, { at: number(row.createdAt ?? previous?.at), num: number(row.num ?? previous?.num) });
    }
    for (const row of section?.userGachaPickupCollateral ?? []) {
      const group = String(row.gachaPickupCollateralGroupId);
      if (number(group) <= 0 || number(row.type) !== 1 || number(row.rarity) !== 5) continue;
      const previous = groups.get(group);
      groups.set(group, { at: number(row.createdAt ?? previous?.at), hits: number(row.getNum ?? previous?.hits),
        misses: number(row.stackLoseNum ?? previous?.misses) });
    }
  }
  // There is no direct foreign key between these two tables. Reject collisions
  // across the entire snapshot, not just the user's selected banners.
  const times = new Map<number, number>();
  for (const { at } of byPool.values()) times.set(at, (times.get(at) ?? 0) + 1);
  const unique = new Map<number, { hits: number; misses: number } | null>();
  for (const { at, hits, misses } of groups.values()) {
    unique.set(at, unique.has(at) ? null : { hits, misses });
  }
  return (pool: FgoRecordPool) => {
    const entry = byPool.get(pool.id);
    if (!entry || entry.num !== pool.reported || entry.num < 1 || pool.observedAt !== snapshot?.capturedAt
      || times.get(entry.at) !== 1 || entry.at < first || !pool.openedAt || !pool.closedAt
      || entry.at < pool.openedAt || entry.at > pool.closedAt) return null;
    const counter = unique.get(entry.at);
    if (!counter || counter.misses < 0 || counter.misses >= 330 || counter.hits < 0
      || counter.hits + counter.misses > entry.num || (!counter.hits && counter.misses !== entry.num)) return null;
    return counter;
  };
}

export function pickupMetadata(resources: {
  dictionary: { get: (id: string) => FgoItem | undefined };
  banners: { get: (id: string) => FgoBanner | undefined; idsWhere: (matches: (banner: FgoBanner) => boolean) => string[] };
}, snapshot?: FgoLoginInput) {
  const lookupCounter = counters(snapshot);
  const seen = new Set<number>(), shared = new Set<number>();
  for (const id of resources.banners.idsWhere(pool => pool.type === 'stone' && pool.pickupId > 0)) {
    const pickup = resources.banners.get(id)!.pickupId;
    if (seen.has(pickup)) shared.add(pickup);
    seen.add(pickup);
  }
  return (pool: FgoRecordPool, uncertainOrder: boolean): FgoPoolAnalysis => {
    const banner = resources.banners.get(pool.id);
    const base = { target: null, rule: null, counter: null, shared: false, uncertainOrder };
    if (!banner) return { ...base, status: 'unknown' };
    if (banner.type !== 'stone') return { ...base, status: 'special' };
    if (!banner.pickupId || !banner.featuredSvtIds.length) return { ...base, status: 'noTarget' };
    const targets = new Map<string, { id: string; name: string }>();
    for (const id of banner.featuredSvtIds) {
      const item = resources.dictionary.get(String(id));
      if (!item || !isFgoServant(item)) return { ...base, status: 'unresolved' };
      if (item.rarity === 5) targets.set(String(id), { id: String(id), name: item.name });
    }
    if (targets.size !== 1) return { ...base, status: targets.size ? 'multiple' : 'noTarget' };
    const target = [...targets.values()][0]!;
    const possibleShared = shared.has(banner.pickupId);
    const counter = possibleShared || banner.pcMessage === false ? null : lookupCounter(pool);
    // A featured list alone cannot establish eligibility for a guarantee.
    const eligible = !possibleShared && (banner.pcMessage || counter) && banner.openedAt >= first;
    const repeated = banner.id === 5002906 || banner.openedAt >= repeat;
    const rule = !eligible ? null : repeated ? 'repeat' : banner.closedAt <= repeat ? 'once' : null;
    return { status: 'single', target, shared: possibleShared, rule, counter: rule ? counter : null, uncertainOrder };
  };
}
