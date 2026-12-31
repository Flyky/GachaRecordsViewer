import { expect, it } from 'vitest';
import type { FgoLoginInput } from '@gacha/contracts';
import { parseFgoBanners, type FgoBanner, type FgoItem } from '../src/fgo-catalog.js';
import { fgoRecords } from '../src/fgo-records.js';

const banner = { id: 5004541, type: 'stone', name: '测试推荐召唤', pickupId: 234, featuredSvtIds: [100, 101],
  openedAt: 1798524000, closedAt: 1799906399, pcMessage: true };
const id = String(banner.id), at = '1798530000', capturedAt = '2026-12-31T14:00:00.000Z';
const count = { gacha_id: id, observed_at: capturedAt, num: 521 };
const group = { gachaPickupCollateralGroupId: '1551', type: '1', rarity: '5', stackLoseNum: '203', getNum: '2', createdAt: at };
function snapshot(): FgoLoginInput {
  return { capturedAt, source: 'file', cache: { replaced: {
    userGacha: [{ gachaId: id, num: '521', createdAt: at }], userGachaPickupCollateral: [group],
  } } };
}
function resources(banners: FgoBanner[]) {
  const cards = new Map<string, FgoItem>([100, 101, 102].map(n =>
    [String(n), { id: n, name: '从者' + n, rarity: n === 101 ? 4 : 5, collectionNo: n, type: 'normal', className: null }]));
  return { dictionary: cards, banners: {
    get: (key: string) => banners.find(item => String(item.id) === key),
    idsWhere: (matches: (item: FgoBanner) => boolean) => banners.filter(matches).map(item => String(item.id)),
  } };
}
function meta(banners = [banner], input = snapshot()) {
  return fgoRecords({ counts: [count], draws: [] }, resources(banners), { snapshot: input }).pools[0]!.analysis!;
}

it('associates only unique snapshot counters and never exposes raw group keys or guesses from the pickup ID', () => {
  const result = meta();
  expect(result).toMatchObject({ status: 'single', target: { id: '100' }, counter: { hits: 2, misses: 203 }, rule: 'repeat' });
  expect(JSON.stringify(result)).not.toContain('1551');
  const collision = snapshot();
  collision.cache.replaced.userGacha!.push({ gachaId: '72', createdAt: at, num: '3' });
  expect(meta([banner], collision).counter).toBeNull();
  const duplicate = snapshot();
  duplicate.cache.replaced.userGachaPickupCollateral!.push({ ...group, gachaPickupCollateralGroupId: '234' });
  expect(meta([banner], duplicate).counter).toBeNull();
  const stale = snapshot();
  stale.capturedAt = '2027-01-01T12:00:00.000Z';
  expect(meta([banner], stale).counter).toBeNull();
  expect(meta([banner, { ...banner, id: 200 }])).toMatchObject({ shared: true, rule: null, counter: null });
});

it('distinguishes unresolved, multiple and paid pools and preserves the new marker across cache reloads', () => {
  expect(meta([{ ...banner, featuredSvtIds: [100, 999] }])).toMatchObject({ status: 'unresolved', target: null });
  expect(meta([{ ...banner, featuredSvtIds: [100, 102] }])).toMatchObject({ status: 'multiple', target: null });
  expect(meta([{ ...banner, type: 'chargeStone' }])).toMatchObject({ status: 'special', rule: null });
  expect(meta([{ ...banner, pcMessage: false }])).toMatchObject({ rule: null, counter: null });
  expect(meta([{ ...banner, openedAt: 1700000000, closedAt: 1700100000 }]).rule).toBe('once');
  const parsed = parseFgoBanners([{ ...banner, flags: ['pcMessage'] }]);
  expect(parseFgoBanners(parsed)).toEqual(parsed);
  expect(parsed[0]?.pcMessage).toBe(true);
});

it('marks same-second mixed draws without reliable indices only in the analysis response', () => {
  const archive = { counts: [count], draws: ['100', '101'].map((item_id, slot) => ({
    gacha_id: id, drawn_at: capturedAt, item_id, source: 'online' as const, slot, history_id: '1:occ:' + slot,
  })) };
  expect(fgoRecords(archive, resources([banner])).pools[0]?.analysis).toBeUndefined();
  expect(fgoRecords(archive, resources([banner]), { snapshot: snapshot() }).pools[0]?.analysis?.uncertainOrder).toBe(true);
});
