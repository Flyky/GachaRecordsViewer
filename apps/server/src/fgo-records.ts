import { isFgoFriendPool, type FgoRecordPool, type FgoRecordCard, type FgoRecords } from '@gacha/contracts';
import type { fgoRepository } from '@gacha/db';
import { isFgoServant, type FgoBanner, type FgoItem } from './fgo-catalog.js';

type Archive = Awaited<ReturnType<ReturnType<typeof fgoRepository>['records']>>;
const natural = new Intl.Collator('en', { numeric: true });

export function fgoRecords(archive: Archive, resources: {
  dictionary: { get: (id: string) => FgoItem | undefined };
  banners: { get: (id: string) => FgoBanner | undefined };
}): FgoRecords {
  const pools = new Map<string, FgoRecordPool>(), cards = new Map<string, FgoRecordCard>();
  function pool(id: string) {
    const known = pools.get(id);
    if (known) return known;
    const banner = resources.banners.get(id);
    if (isFgoFriendPool(id) || banner?.type === 'friendPoint') return;
    const entry: FgoRecordPool = { id, name: banner?.name ?? null, openedAt: banner?.openedAt ?? null,
      closedAt: banner?.closedAt ?? null, reported: null, observedAt: null, recorded: 0 };
    pools.set(id, entry);
    return entry;
  }
  for (const row of archive.counts) {
    const entry = pool(row.gacha_id);
    if (entry) { entry.reported = row.num; entry.observedAt = row.observed_at; }
  }

  // Same-second multi draws use numeric indices (idx:10 follows idx:9).
  // Do not expose the internal deduplication identifiers to the browser.
  archive.draws.sort((a, b) => b.drawn_at.localeCompare(a.drawn_at) || natural.compare(b.gacha_id, a.gacha_id)
    || natural.compare(b.history_id, a.history_id) || b.slot - a.slot);
  const draws: FgoRecords['draws'] = [];
  for (const row of archive.draws) {
    const entry = pool(row.gacha_id);
    if (!entry) continue;
    entry.recorded++;
    const id = row.item_id;
    if (!cards.has(id)) {
      const item = resources.dictionary.get(id);
      cards.set(id, { id, name: item?.name ?? null, rarity: item?.rarity ?? null,
        kind: !item ? 'unknown' : item.type === 'servantEquip' ? 'equip' : isFgoServant(item) ? 'servant' : 'other' });
    }
    draws.push({ gachaId: entry.id, itemId: id, drawnAt: row.drawn_at, source: row.source });
  }
  return { pools: [...pools.values()].sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0)
    || natural.compare(b.id, a.id)), cards: [...cards.values()], draws };
}
