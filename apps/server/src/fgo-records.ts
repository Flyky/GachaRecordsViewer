import { isFgoFriendPool, type FgoRecordPool, type FgoRecordCard, type FgoRecords, type FgoLoginInput } from '@gacha/contracts';
import type { fgoRepository } from '@gacha/db';
import { isFgoServant } from './fgo-catalog.js';
import { pickupMetadata } from './fgo-pickup.js';

type Stored = Awaited<ReturnType<ReturnType<typeof fgoRepository>['records']>>;
type Archive = { counts: Omit<Stored['counts'][number], 'ten_num'>[]; draws: Omit<Stored['draws'][number], 'item_type'>[] };
const natural = new Intl.Collator('en', { numeric: true });

export function fgoRecords(archive: Archive, resources: Parameters<typeof pickupMetadata>[0],
  analysis?: { snapshot: FgoLoginInput | undefined }): FgoRecords {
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
  const uncertain = new Set<string>();
  let batch: { at: string; pool: string; item: string; mixed: boolean; missingIndex: boolean } | undefined;
  for (const row of archive.draws) {
    const entry = pool(row.gacha_id);
    if (!entry) continue;
    if (analysis) {
      if (!batch || batch.at !== row.drawn_at || batch.pool !== entry.id) {
        batch = { at: row.drawn_at, pool: entry.id, item: row.item_id, mixed: false, missingIndex: false };
      }
      batch.mixed ||= batch.item !== row.item_id;
      batch.missingIndex ||= !/^\d+:idx:\d+$/.test(row.history_id);
      if (batch.mixed && batch.missingIndex) uncertain.add(entry.id);
    }
    entry.recorded++;
    const id = row.item_id;
    if (!cards.has(id)) {
      const item = resources.dictionary.get(id);
      cards.set(id, { id, name: item?.name ?? null, rarity: item?.rarity ?? null,
        kind: !item ? 'unknown' : item.type === 'servantEquip' ? 'equip' : isFgoServant(item) ? 'servant' : 'other' });
    }
    draws.push({ gachaId: entry.id, itemId: id, drawnAt: row.drawn_at, source: row.source });
  }
  if (analysis) {
    const metadata = pickupMetadata(resources, analysis.snapshot);
    for (const entry of pools.values()) entry.analysis = metadata(entry, uncertain.has(entry.id));
  }
  return { pools: [...pools.values()].sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0)
    || natural.compare(b.id, a.id)), cards: [...cards.values()], draws };
}
