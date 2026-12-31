import type { FgoRecordCard, FgoRecordPool, FgoRecords } from '@gacha/contracts';

export const coverageNames = {
  matched: '数量相符', partial: '部分明细', counts: '仅有次数', draws: '仅有明细', excess: '明细较多', empty: '暂无召唤',
};
export const kindNames = { servant: '从者', equip: '概念礼装', other: '其他', unknown: '待识别' };

export function coverage({ reported, recorded }: Pick<FgoRecordPool, 'reported' | 'recorded'>) {
  if (reported === null) return 'draws';
  if (recorded > reported) return 'excess';
  if (reported === 0) return 'empty';
  if (recorded === 0) return 'counts';
  return recorded === reported ? 'matched' : 'partial';
}

export function coverageSummary(pools: FgoRecordPool[]) {
  let reported: number | null = null, missing = 0, pending = 0;
  for (const pool of pools) {
    if (pool.reported === null) continue;
    reported = (reported ?? 0) + pool.reported;
    if (pool.reported > pool.recorded) {
      pending++;
      missing += pool.reported - pool.recorded;
    }
  }
  return { reported, missing, pending };
}

// The CN game calendar uses UTC+8 regardless of the browser timezone.
export function cnTime(value: string | number) {
  const ms = typeof value === 'number' ? value * 1000 : Date.parse(value);
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
}

export const poolName = (pool: FgoRecordPool) => pool.name || '卡池 ' + pool.id;
export const cardName = (card: FgoRecordCard) => card.name || '物品 ' + card.id;
export const matches = (name: string, id: string, keyword: string) =>
  !keyword || name.toLowerCase().includes(keyword.toLowerCase()) || id.includes(keyword);

export function indexRecords(data: FgoRecords) {
  const cards = new Map(data.cards.map(card => [card.id, card]));
  const pools = new Map(data.pools.map(pool => [pool.id, pool]));
  return data.draws.map((row, index) => ({
    index, time: cnTime(row.drawnAt), source: row.source,
    pool: pools.get(row.gachaId)!, card: cards.get(row.itemId)!,
  }));
}

export function emptyFilters() {
  return { from: '', to: '', pools: [] as string[], kinds: [] as string[], stars: [] as number[], name: '', order: 'desc' };
}

export function filterDraws(rows: ReturnType<typeof indexRecords>, filters: ReturnType<typeof emptyFilters>) {
  const { from, to, pools, kinds, stars, order } = filters;
  const name = filters.name.trim();
  const filtered = rows.filter(({ pool, card, time }) =>
    (!from || time.slice(0, 10) >= from) && (!to || time.slice(0, 10) <= to)
    && (!pools.length || pools.includes(pool.id)) && (!kinds.length || kinds.includes(card.kind))
    && (!stars.length || stars.includes(card.rarity ?? -1)) && matches(cardName(card), card.id, name));
  return order === 'asc' ? filtered.reverse() : filtered;
}
