import { expect, it } from 'vitest';
import type { FgoPoolAnalysis, FgoRecordPool, FgoRecords } from '@gacha/contracts';
import { indexRecords } from '../src/fgoRecords.js';
import { summarizeLuck } from '../src/fgoLuck.js';

function pool(id: string, recorded: number, options: Partial<FgoPoolAnalysis> = {}, reported = recorded): FgoRecordPool {
  return { id, reported, recorded, name: null, openedAt: null, closedAt: null, observedAt: null,
    analysis: { status: 'single', shared: false, rule: 'repeat', counter: null, uncertainOrder: false,
      target: { id: 'U', name: '推荐从者' }, ...options } };
}
function analyze(pools: FgoRecordPool[], draws: string[], selected: string[] = []) {
  const data: FgoRecords = { pools, cards: [
    { id: 'U', kind: 'servant', rarity: 5, name: '推荐从者' },
    { id: 'S', kind: 'servant', rarity: 5, name: '其他从者' },
    { id: 'E', kind: 'equip', rarity: 5, name: '礼装' },
    { id: '?', kind: 'unknown', rarity: null, name: null },
  ], draws: draws.flatMap((sequence, i) => [...sequence].reverse().map(itemId => ({
    itemId, gachaId: pools[i]!.id, drawnAt: '2026-12-30T12:00:00Z', source: 'online' as const,
  }))) };
  return summarizeLuck(indexRecords(data), pools, selected);
}

it('counts pity from the last target, includes spooks, excludes trailing draws and never joins banners', () => {
  const pools = [pool('51', 8), pool('52', 2)];
  const result = analyze(pools, ['ESUEEUEE', 'EU']);
  expect(result).toMatchObject({ known: 10, five: 4, comparable: 4, hits: 3, fiveCost: 8, fiveSamples: 4,
    upCost: 8, upSamples: 3, longest: 3 });
  expect(result.entries[0]?.progress).toEqual({ source: 'history', hits: 2, misses: 2, remaining: 328 });
  expect(result.entries[1]?.progress).toMatchObject({ remaining: 330 });
  expect(analyze(pools, ['ESUEEUEE', 'EU'], ['52'])).toMatchObject({ known: 2, hits: 1, upCost: 2 });
});

it('distinguishes first-only rules, repeatable guarantees and impossible progress', () => {
  expect(analyze([pool('51', 3, { rule: 'once' })], ['UES']).entries[0]?.progress).toMatchObject({ remaining: null });
  expect(analyze([pool('51', 329)], ['E'.repeat(329)]).entries[0]?.progress).toMatchObject({ remaining: 1 });
  expect(analyze([pool('51', 330)], ['E'.repeat(330)]).entries[0]?.progress).toBe('conflict');
  expect(analyze([pool('51', 3, { counter: { hits: 1, misses: 2 } })], ['EUE']).entries[0]?.progress).toBe('conflict');
});

it('uses inferred counters for incomplete pools without fabricating hits or intervals', () => {
  const partial = pool('51', 510, { counter: { hits: 2, misses: 203 } }, 521);
  const result = analyze([partial], ['E'.repeat(305) + 'UU' + 'E'.repeat(203)]);
  expect(result).toMatchObject({ known: 510, hits: 2, upSamples: 0, fiveSamples: 0 });
  expect(result.entries[0]?.progress).toEqual({ source: 'snapshot', hits: 2, misses: 203, remaining: 127 });
  const countsOnly = analyze([pool('51', 0, { counter: { hits: 2, misses: 203 } }, 521)], ['']);
  expect(countsOnly).toMatchObject({ known: 0, hits: 0, upSamples: 0 });
  expect(countsOnly.entries[0]?.progress).toMatchObject({ remaining: 127 });
});

it('does not assign unsupported outcomes or compute costs across unknown cards, gaps and uncertain order', () => {
  const result = analyze([
    pool('51', 2), pool('52', 1, { uncertainOrder: true }), pool('53', 1, {}, 3),
    pool('54', 1, { status: 'special', target: null, rule: null }),
    pool('55', 1, { status: 'multiple', target: null, rule: null }),
  ], ['?U', 'U', 'U', 'U', 'U']);
  expect(result).toMatchObject({ known: 4, hits: 3, comparable: 3, special: 1, unknown: 1, upSamples: 0, fiveSamples: 1 });
  expect(result.entries.every(entry => entry.progress === null)).toBe(true);
});
