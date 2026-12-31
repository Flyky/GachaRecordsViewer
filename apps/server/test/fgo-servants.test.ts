import { expect, it } from 'vitest';
import type { FgoLoginInput } from '@gacha/contracts';
import type { FgoItem } from '../src/fgo-catalog.js';
import { fgoServants } from '../src/fgo-servants.js';
import { fgoOverview } from '../src/fgo-overview.js';

const cards: FgoItem[] = [1, 2, 3, 4, 5, 6].map(id => ({
  id, name: '卡片' + id, className: 'saber', rarity: id === 2 ? 0 : 5, collectionNo: id === 6 ? 1 : id,
  type: id === 4 ? 'servantEquip' : id === 5 ? 'combineMaterial' : 'normal',
}));
const dictionary = {
  get: (id: string) => cards.find(card => String(card.id) === id),
  idsWhere: (matches: (item: FgoItem) => boolean) => cards.filter(matches).map(card => String(card.id)),
};

it('separates owned copies, historical collection data and missing servants without exposing instance IDs', () => {
  const first = '9007199254740992001', second = '9007199254740992002';
  const input: FgoLoginInput = { capturedAt: '2026-12-31T00:00:00Z', source: 'online', cache: {
    replaced: {
      userSvt: [
        { id: first, svtId: '1', lv: '80', treasureDeviceLv1: '2', limitCount: '4', skillLv1: '9', isLock: '1' },
        { id: second, svtId: '1', lv: '10', treasureDeviceLv1: '1', skillLv1: '1', isLock: '0' },
        { id: '3', svtId: '4' }, { id: '4', svtId: '5' }, { id: '5', svtId: '999' },
      ],
      userSvtCollection: [
        { svtId: '1', friendshipRank: '12', friendship: '10000', maxLv: 100, costumeIds: [1, 2] },
        { svtId: '2', getNum: '0', totalGetNum: '1', maxLv: '70', friendshipRank: '0' },
        { svtId: '3', status: 1, maxLv: '0', totalGetNum: '0' },
      ],
      userSvtCoin: [{ svtId: '1', num: 0 }],
      userSvtAppendPassiveSkill: [{ svtId: '1', unlockNums: ['104', 101] }],
      userSvtAppendPassiveSkillLv: [{ userSvtId: first, appendPassiveSkillNums: [104, 101], appendPassiveSkillLvs: ['7', 10] }],
      userSvtGrand: [{ grandGraphId: '123', userSvtId: first }],
      userSvtFirstGetTime: [{ svtId: '1', getTime: '1700000000' }],
    },
    updated: {
      userSvt: [{ id: first, lv: 100, skillLv1: 10 }],
      userSvtStorage: [{ id: second, skillLv2: '6' }],
      userSvtCollection: [{ svtId: '1', friendshipRank: '13' }],
    },
  } };
  const result = fgoServants(input, dictionary);
  expect(result.unidentifiedCards).toBe(1);
  expect(result.entries).toHaveLength(3);
  const [held, past, absent] = result.entries;
  expect(held).toMatchObject({ ids: ['1', '6'], obtained: true, coins: 0, bond: 13, bondPoints: 10000,
    firstObtained: 1700000000, costumes: 2, copies: [
      { level: 100, locked: true, grand: true, storage: false, np: 2, skills: [10, null, null] },
      { level: 10, locked: false, grand: false, storage: true, np: 1, skills: [1, 6, null] },
    ] });
  expect(held?.copies[0]?.append.map(s => s.level)).toEqual([null, 10, null, null, 7]);
  expect(held?.copies[1]?.append[4]).toEqual({ unlocked: true, level: null });
  expect(past).toMatchObject({ obtained: true, highestLevel: 70, rarity: 0, bond: 0, copies: [] });
  expect(absent).toMatchObject({ obtained: false, copies: [], highestLevel: null, coins: null });
  expect(JSON.stringify(result)).not.toContain(first);
  expect(fgoOverview(input.cache, [], { dictionary, banners: { get: () => undefined } }).inventory)
    .toEqual({ cards: 5, servants: 1, fiveStarServants: 1, equips: 1, unidentified: 1 });
});
