import { isFgoFriendPool, type FgoLoginInput, type FgoOverview } from '@gacha/contracts';
import type { FgoBanner, FgoItem } from './fgo-catalog.js';

type Cache = FgoLoginInput['cache'];
type Pool = { gacha_id: string; num: number | null; recorded: number };

function amount(value: unknown) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function inventory(cache: Cache, lookup: (id: string) => FgoItem | undefined): FgoOverview['inventory'] {
  // Multiple copies can share a svtId. Use instance IDs to count cards,
  // then collection numbers to count distinct servants and craft essences.
  const cards = new Map<string, string>();
  for (const source of [cache.replaced, cache.updated]) {
    for (const row of [...source?.userSvt ?? [], ...source?.userSvtStorage ?? []]) {
      if (row.id != null && row.svtId != null) cards.set(String(row.id), String(row.svtId));
    }
  }
  const servants = new Set<number>(), fiveStars = new Set<number>(), equips = new Set<number>();
  let unidentified = 0;
  for (const id of cards.values()) {
    const card = lookup(id);
    if (!card) { unidentified++; continue; }
    if (card.collectionNo <= 0) continue;
    if (card.type === 'servantEquip') equips.add(card.collectionNo);
    else if (['normal', 'heroine', 'enemyCollectionDetail'].includes(card.type)) {
      servants.add(card.collectionNo);
      if (card.rarity === 5) fiveStars.add(card.collectionNo);
    }
  }
  return { cards: cards.size, servants: servants.size, fiveStarServants: fiveStars.size, equips: equips.size, unidentified };
}

function summons(pools: Pool[], lookup: (id: string) => FgoBanner | undefined): FgoOverview['summons'] {
  let recorded = 0, unnamed = 0, reported: number | null = null;
  const counted: FgoOverview['summons']['top'] = [];
  for (const { gacha_id: id, num, recorded: rows } of pools) {
    const banner = lookup(id);
    if (isFgoFriendPool(id) || banner?.type === 'friendPoint') continue;
    recorded += rows;
    if (num === null) continue;
    if (!banner) unnamed++;
    reported = (reported ?? 0) + num;
    counted.push({ id, name: banner?.name ?? null, count: num });
  }
  counted.sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  return { pools: counted.length, reported, recorded, unnamed, top: counted.filter(row => row.count > 0).slice(0, 5) };
}

export function fgoOverview(cache: Cache, pools: Pool[], resources: {
  dictionary: { get: (id: string) => FgoItem | undefined };
  banners: { get: (id: string) => FgoBanner | undefined };
}): FgoOverview {
  const master = { ...cache.replaced.userGame?.[0], ...cache.updated?.userGame?.[0] };
  const login = { ...cache.replaced.userLogin?.[0], ...cache.updated?.userLogin?.[0] };
  const items = new Map<string, number | null>();
  for (const source of [cache.replaced, cache.updated]) {
    for (const row of source?.userItem ?? []) {
      if (row.num !== undefined) items.set(String(row.itemId), amount(row.num));
    }
  }
  return {
    login: { totalDays: amount(login.totalLoginCount), streakDays: amount(login.seqLoginCount) },
    resources: {
      freeStone: amount(master.freeStone), paidStone: amount(master.chargeStone),
      fragments: items.get('16') ?? items.get('11') ?? null, tickets: items.get('4001') ?? null,
      qp: amount(master.qp), mana: amount(master.mana), rarePrisms: amount(master.rarePri),
    },
    inventory: inventory(cache, resources.dictionary.get),
    summons: summons(pools, resources.banners.get),
  };
}
