import type { FgoRecordCard, FgoRecordPool } from '@gacha/contracts';
import { cardName, coverageSummary, type indexRecords } from './fgoRecords.js';

export const fgoSeries = [
  { key: 'total', label: '召唤总数', color: '#2d5c7e' },
  { key: 'servants', label: '从者', color: '#328174' },
  { key: 'equips', label: '概念礼装', color: '#8970aa' },
  { key: 'fiveServants', label: '五星从者', color: '#b57c19' },
  { key: 'fiveEquips', label: '五星礼装', color: '#bb6657' },
] as const;

type Counts = Record<typeof fgoSeries[number]['key'], number>;
const zero = (): Counts => ({ total: 0, servants: 0, equips: 0, fiveServants: 0, fiveEquips: 0 });
function add(counts: Counts, card: FgoRecordCard) {
  counts.total++;
  if (card.kind === 'servant') {
    counts.servants++;
    if (card.rarity === 5) counts.fiveServants++;
  } else if (card.kind === 'equip') {
    counts.equips++;
    if (card.rarity === 5) counts.fiveEquips++;
  }
}

type Item = { card: FgoRecordCard; quantity: number };
export function summarizeFgo(rows: ReturnType<typeof indexRecords>, pools: FgoRecordPool[], selected: string[]) {
  const ids = new Set(selected);
  const includes = (pool: FgoRecordPool) => !ids.size || ids.has(pool.id);
  const coverage = coverageSummary(pools.filter(includes));
  const items = new Map<string, Item>(), monthly = new Map<string, Counts>(), daily = new Map<string, number>();
  const totals = zero();
  const quantities = { servant: 0, equip: 0, other: 0, unknown: 0 };
  for (const { card, pool, time } of rows) {
    if (!includes(pool)) continue;
    const day = time.slice(0, 10), month = day.slice(0, 7);
    const item = items.get(card.id) ?? { card, quantity: 0 };
    item.quantity++;
    items.set(card.id, item);
    quantities[card.kind]++;
    const counts = monthly.get(month) ?? zero();
    add(counts, card);
    add(totals, card);
    monthly.set(month, counts);
    daily.set(day, (daily.get(day) ?? 0) + 1);
  }
  const keys = [...monthly.keys()].sort();
  const months: (Counts & { month: string })[] = [];
  if (keys.length) {
    const cursor = new Date(keys[0] + '-01T00:00:00Z');
    const end = Date.parse(keys.at(-1) + '-01T00:00:00Z');
    while (cursor.getTime() <= end) {
      const month = cursor.toISOString().slice(0, 7);
      months.push({ month, ...(monthly.get(month) ?? zero()) });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  const years = [...new Set(keys.map(month => Number(month.slice(0, 4))))].reverse();
  return { items: [...items.values()], quantities, monthly: { months, totals }, daily, years, coverage };
}

export function groupFgoItems(items: Item[], kind: FgoRecordCard['kind'], order: 'asc' | 'desc') {
  const groups = new Map<number, { rank: number; total: number; items: Item[] }>();
  for (const item of items) {
    if (item.card.kind !== kind) continue;
    const rank = item.card.rarity ?? -1;
    const group = groups.get(rank) ?? { rank, total: 0, items: [] };
    group.total += item.quantity;
    group.items.push(item);
    groups.set(rank, group);
  }
  for (const group of groups.values()) {
    group.items.sort((a, b) => (order === 'desc' ? b.quantity - a.quantity : a.quantity - b.quantity)
      || cardName(a.card).localeCompare(cardName(b.card), 'zh-CN') || a.card.id.localeCompare(b.card.id));
  }
  return [...groups.values()].sort((a, b) => b.rank - a.rank);
}

export function fgoCalendar(daily: Map<string, number>, year: number) {
  const days: { date: string; count: number }[] = [];
  let total = 0, maxDailyCount = 0, activeDays = 0;
  const end = Date.UTC(year + 1, 0, 1);
  for (let ms = Date.UTC(year, 0, 1); ms < end; ms += 86400000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const count = daily.get(date) ?? 0;
    days.push({ date, count });
    total += count;
    if (count) activeDays++;
    maxDailyCount = Math.max(maxDailyCount, count);
  }
  return { year, days, total, maxDailyCount, activeDays, hasRecords: total > 0 };
}
