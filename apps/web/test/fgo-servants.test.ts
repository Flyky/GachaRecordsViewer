import { expect, it } from 'vitest';
import type { FgoServant, FgoServantCopy } from '@gacha/contracts';
import { defaultFilters, ownership, servantRows } from '../src/fgoServants.js';

const copy: FgoServantCopy = { level: 100, storage: false, grand: true, locked: true, ascension: 4,
  np: 5, hp: null, atk: null, skills: [10, 10, 10], append: [] };
const held: FgoServant = { no: 12, ids: ['106500'], name: '从者 A', className: 'saber', rarity: 5,
  obtained: true, bond: 12, bondPoints: null, coins: 0, highestLevel: 100, costumes: null, firstObtained: null,
  copies: [copy, { ...copy, storage: true, level: 1, np: 1, grand: false }] };
const entries = [held, { ...held, no: 3, ids: ['123'], rarity: 0, className: 'archer', name: '从者 B',
  copies: [], bond: 0 }, { ...held, no: 7, ids: ['321'], name: '从者 C', obtained: false, copies: [], bond: null }];

it('uses matching copies for training filters, supports 0 stars and distinguishes absent and past entries', () => {
  const filter = (options: Partial<ReturnType<typeof defaultFilters>>) => servantRows(entries, { ...defaultFilters(), ...options });
  expect(entries.map(ownership)).toEqual(['held', 'past', 'missing']);
  expect(filter({}).map(row => row.entry.no)).toEqual([12, 3, 7]);
  expect(filter({ order: 'no' }).map(row => row.entry.no)).toEqual([3, 7, 12]);
  expect(filter({ training: 'storage', keyword: '106500' })).toMatchObject([{ index: 1, copy: { level: 1 } }]);
  expect(filter({ keyword: '012', training: 'skills', classes: ['saber'] })).toHaveLength(1);
  expect(filter({ status: 'past', rarity: [0], keyword: '从者 b' })).toHaveLength(1);
  expect(filter({ training: 'grand', status: 'missing' })).toHaveLength(0);
});
