import { expect, it } from 'vitest';
import type { FgoRecordPool, FgoRecords } from '@gacha/contracts';
import { coverage, coverageSummary, emptyFilters, filterDraws, indexRecords } from '../src/fgoRecords.js';
import { fgoCsv } from '../src/fgo-export.js';

const pool = (id: string, reported: number | null, recorded: number): FgoRecordPool => ({
  id, reported, recorded, name: null, openedAt: null, closedAt: null, observedAt: null,
});

it('exports only actual draws with CN time and escapes CSV cells from the dictionary', () => {
  const csv = fgoCsv('9007199254740993007', {
    pools: [{ ...pool('42', 521, 1), name: '=SUM(1,2)' }],
    cards: [{ id: '101', name: '从者,"甲"', rarity: 5, kind: 'servant' }],
    draws: [{ gachaId: '42', itemId: '101', drawnAt: '2026-12-31T16:00:00Z', source: 'online' }],
  });
  expect(csv.startsWith('\uFEFF')).toBe(true);
  expect(csv.split('\r\n')).toHaveLength(3);
  expect(csv).toContain(`"9007199254740993007","2027-01-01 00:00:00","42","'=SUM(1,2)","101","从者,""甲""","从者","5","在线刷新"`);
});

it('compares pools separately without cancelling missing records against excess or uncounted rows', () => {
  const pools = [pool('1', 521, 510), pool('2', 12, 0), pool('3', null, 20), pool('4', 2, 5), pool('5', 1, 1), pool('6', 0, 0)];
  expect(pools.map(coverage)).toEqual(['partial', 'counts', 'draws', 'excess', 'matched', 'empty']);
  expect(coverageSummary(pools)).toEqual({ reported: 536, missing: 23, pending: 2 });
  expect(coverageSummary([pool('7', null, 1)]).reported).toBeNull();
});

it('filters by CN dates inclusively, supports unresolved cards and reverses stable same-second order', () => {
  const data: FgoRecords = {
    pools: [pool('42', 3, 2), pool('43', null, 1)],
    cards: [{ id: '101', name: '从者 Alpha', rarity: 5, kind: 'servant' }, { id: '102', name: null, rarity: null, kind: 'unknown' }],
    draws: [
      { gachaId: '42', itemId: '102', drawnAt: '2026-12-31T16:00:00Z', source: 'online' },
      { gachaId: '42', itemId: '101', drawnAt: '2026-12-31T16:00:00Z', source: 'online' },
      { gachaId: '43', itemId: '101', drawnAt: '2026-12-31T15:59:59Z', source: 'file' },
    ],
  };
  const rows = indexRecords(data);
  const find = (filters: Partial<ReturnType<typeof emptyFilters>>) =>
    filterDraws(rows, { ...emptyFilters(), ...filters }).map(row => row.index);
  expect(find({ from: '2027-01-01', to: '2027-01-01', order: 'asc' })).toEqual([1, 0]);
  expect(find({ to: '2026-12-31' })).toEqual([2]);
  expect(find({ name: ' alp ', pools: ['42'], stars: [5], kinds: ['servant'] })).toEqual([1]);
  expect(find({ name: '102', stars: [-1] })).toEqual([0]);
  expect(find({ pools: ['43', '42'], kinds: ['unknown', 'servant'] })).toEqual([0, 1, 2]);
});
