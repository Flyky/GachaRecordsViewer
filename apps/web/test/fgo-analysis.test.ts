import { expect, it } from 'vitest';
import type { FgoRecordPool, FgoRecords } from '@gacha/contracts';
import { fgoCalendar, groupFgoItems, summarizeFgo } from '../src/fgoAnalysis.js';
import { indexRecords } from '../src/fgoRecords.js';

const pool = (id: string, reported: number | null, recorded: number): FgoRecordPool =>
  ({ id, name: null, openedAt: null, closedAt: null, reported, recorded, observedAt: null });
const draw = (gachaId: string, itemId: string, drawnAt: string): FgoRecords['draws'][number] =>
  ({ gachaId, itemId, drawnAt, source: 'online' });
const leapDay = '2024-02-28T16:00:00Z';
const data: FgoRecords = {
  pools: [pool('42', 7, 4), pool('43', null, 2), pool('44', 521, 0)],
  cards: [
    { id: '101', kind: 'servant', name: '同名', rarity: 5 },
    { id: '102', kind: 'servant', name: '同名', rarity: 5 },
    { id: '103', kind: 'servant', name: '从者', rarity: 3 },
    { id: '104', kind: 'equip', name: '礼装', rarity: 5 },
    { id: '105', kind: 'unknown', name: null, rarity: null },
  ],
  draws: [
    draw('42', '101', leapDay), draw('42', '101', leapDay), draw('42', '102', leapDay),
    draw('42', '103', '2023-12-31T15:59:59Z'), draw('43', '104', leapDay), draw('43', '105', leapDay),
  ],
};
const stats = (...ids: string[]) => summarizeFgo(indexRecords(data), data.pools, ids);

it('groups by ID and rarity, retaining copies, same-name cards and unknown IDs', () => {
  const { items, quantities } = stats();
  expect(quantities).toEqual({ servant: 4, equip: 1, other: 0, unknown: 1 });
  expect(groupFgoItems(items, 'servant', 'desc')).toMatchObject([
    { rank: 5, total: 3, items: [{ card: { id: '101' }, quantity: 2 }, { card: { id: '102' }, quantity: 1 }] },
    { rank: 3, total: 1 },
  ]);
  expect(groupFgoItems(items, 'servant', 'asc')[0]?.items[0]?.card.id).toBe('102');
  expect(groupFgoItems(items, 'unknown', 'desc')).toMatchObject([{ rank: -1, total: 1, items: [{ card: { id: '105' } }] }]);
});

it('counts only actual draws, fills empty months and keeps missing counters separate under pool selection', () => {
  const all = stats();
  expect(all.coverage).toEqual({ reported: 528, missing: 524, pending: 2 });
  expect(all.monthly.totals).toEqual({ total: 6, servants: 4, equips: 1, fiveServants: 3, fiveEquips: 1 });
  expect(all.monthly.months).toMatchObject([
    { month: '2023-12', total: 1 }, { month: '2024-01', total: 0 }, { month: '2024-02', total: 5 },
  ]);
  expect(stats('42', '43').monthly).toEqual(all.monthly);
  expect(stats('42').daily.get('2024-02-29')).toBe(3);
  expect(stats('43').coverage.reported).toBeNull();
  expect(stats('44')).toMatchObject({ items: [], monthly: { months: [], totals: { total: 0 } }, years: [],
    coverage: { reported: 521, missing: 521 } });
});

it('uses full Beijing calendar years, including leap days and years without draws', () => {
  const { daily, years } = stats();
  expect(years).toEqual([2024, 2023]);
  const leap = fgoCalendar(daily, 2024);
  expect(leap.days).toHaveLength(366);
  expect(leap.days[59]).toEqual({ date: '2024-02-29', count: 5 });
  expect(leap).toMatchObject({ activeDays: 1, maxDailyCount: 5, total: 5, hasRecords: true });
  expect(fgoCalendar(daily, 2023).days.at(-1)).toEqual({ date: '2023-12-31', count: 1 });
  expect(fgoCalendar(daily, 2025)).toMatchObject({ total: 0, hasRecords: false, activeDays: 0, maxDailyCount: 0 });
});
