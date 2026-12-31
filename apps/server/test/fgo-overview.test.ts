import { expect, it } from 'vitest';
import type { FgoBanner, FgoItem } from '../src/fgo-catalog.js';
import { fgoOverview } from '../src/fgo-overview.js';

const dictionary = new Map<string, FgoItem>(['normal', 'servantEquip', 'statusUp'].map((type, index) =>
  [String(index + 1), { id: index + 1, type, rarity: 5, name: type, collectionNo: index === 2 ? 0 : 1, className: null }]));
const banners = new Map<string, FgoBanner>(['friendPoint', 'stone'].map((type, index) =>
  [String(index + 50), { id: index + 50, type, name: '测试召唤', openedAt: 0, closedAt: 1, pickupId: 1, featuredSvtIds: [] }]));
const lookup = { dictionary: { get: (id: string) => dictionary.get(id) }, banners: { get: (id: string) => banners.get(id) } };

it('uses updated balances, preserves zeroes and counts distinct collections across both inventories', () => {
  const view = fgoOverview({
    replaced: {
      userGame: [{ freeStone: '90', chargeStone: '5', mana: 0, qp: '3000000000', rarePri: '-1' }],
      userLogin: [{ totalLoginCount: '100' }],
      userItem: [{ itemId: '16', num: '3' }, { itemId: 4001, num: 40 }],
      userSvt: [{ id: 'a', svtId: '1' }, { id: 'b', svtId: '2' }, { id: 'c', svtId: '3' }],
      userSvtStorage: [{ id: 'd', svtId: '1' }, { id: 'e', svtId: '88' }],
    },
    updated: {
      userGame: [{ freeStone: '0' }], userLogin: [{ seqLoginCount: '7' }],
      userItem: [{ itemId: '4001', num: '1' }], userSvt: [{ id: 'a', svtId: '1' }],
    },
  }, [], lookup);
  expect(view.resources).toEqual({ freeStone: 0, paidStone: 5, mana: 0, qp: 3000000000, rarePrisms: null, fragments: 3, tickets: 1 });
  expect(view.login).toEqual({ totalDays: 100, streakDays: 7 });
  expect(view.inventory).toEqual({ cards: 5, servants: 1, fiveStarServants: 1, equips: 1, unidentified: 1 });
  expect(view.summons).toMatchObject({ reported: null, recorded: 0, top: [] });
});

it('ranks the five highest non-friend counters independently from partial and history-only summons', () => {
  const view = fgoOverview({ replaced: {} }, [
    { gacha_id: '1', num: 900, recorded: 150 },
    { gacha_id: '50', num: 999, recorded: 30 },
    { gacha_id: '51', num: 521, recorded: 510 },
    { gacha_id: '52', num: null, recorded: 10 },
    ...[1, 2, 3, 4, 5].map(num => ({ gacha_id: String(num + 60), num, recorded: 0 })),
  ], lookup);
  expect(view.summons).toMatchObject({ pools: 6, reported: 536, recorded: 520, unnamed: 5 });
  expect(view.summons.top.map(row => row.count)).toEqual([521, 5, 4, 3, 2]);
  expect(view.summons.top[0]?.name).toBe('测试召唤');
});
