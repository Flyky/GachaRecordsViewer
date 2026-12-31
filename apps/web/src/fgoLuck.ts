import type { FgoPoolAnalysis, FgoRecordPool } from '@gacha/contracts';
import type { indexRecords } from './fgoRecords.js';

type Draws = ReturnType<typeof indexRecords>;
type Progress = { source: 'snapshot' | 'history'; hits: number; misses: number; remaining: number | null };
const limit = 330;

function estimate(pool: FgoRecordPool, knownHits: number, trailing: number, maxEligibleCost: number, ordered: boolean):
  Progress | 'conflict' | null {
  const { rule, counter } = pool.analysis ?? {};
  if (!rule || pool.reported === null || pool.recorded > pool.reported) return null;
  if (counter && (knownHits > counter.hits || (rule === 'repeat' && pool.reported > counter.hits * limit + counter.misses))) {
    return 'conflict';
  }
  if (!ordered && !counter) return null;
  if (ordered && maxEligibleCost > limit) return 'conflict';
  if (ordered && counter) {
    if (rule === 'once' && Boolean(counter.hits) !== Boolean(knownHits)) return 'conflict';
    if ((rule === 'repeat' || !knownHits) && (counter.hits !== knownHits || counter.misses !== trailing)) return 'conflict';
  }
  const { hits, misses } = counter ?? { hits: knownHits, misses: trailing };
  const exhausted = rule === 'once' && hits > 0;
  if (!exhausted && misses >= limit) return 'conflict';
  return { source: counter ? 'snapshot' : 'history', hits, misses, remaining: exhausted ? null : limit - misses };
}

function analyzePool(pool: FgoRecordPool, draws: Draws) {
  const meta = pool.analysis, target = meta?.target;
  const unknown = draws.filter(d => d.card.kind === 'unknown' || d.card.rarity === null).length;
  const ordered = !!meta && meta.status !== 'special' && meta.status !== 'unknown'
    && pool.reported === draws.length && pool.recorded === draws.length
    && !unknown && !meta.uncertainOrder && !meta.shared;
  let five = 0, hits = 0, fiveCost = 0, upCost = 0, longestUp = 0;
  let sinceFive = 0, sinceUp = 0, firstUp = 0;
  // R38 returns newest first. Reset both running totals on every banner change.
  for (let i = draws.length - 1; i >= 0; i--) {
    const { card } = draws[i]!;
    sinceFive++; sinceUp++;
    if (card.kind !== 'servant' || card.rarity !== 5) continue;
    five++; fiveCost += sinceFive; sinceFive = 0;
    if (card.id !== target?.id) continue;
    if (!hits) firstUp = sinceUp;
    hits++; upCost += sinceUp; longestUp = Math.max(longestUp, sinceUp); sinceUp = 0;
  }
  const progress = estimate(pool, hits, sinceUp, meta?.rule === 'once' ? firstUp : longestUp, ordered);
  return {
    pool, unknown, five, hits, ordered, progress,
    fiveCost: ordered ? fiveCost : null, upCost: ordered && target && progress !== 'conflict' ? upCost : null,
    // Never report a guaranteed trigger. The history only shows the card obtained.
    longestUp: ordered && hits ? longestUp : null,
  };
}

export function summarizeLuck(rows: Draws, pools: FgoRecordPool[], selected: string[]) {
  const ids = new Set(selected);
  const byPool = new Map<string, Draws>();
  for (const row of rows) {
    if (ids.size && !ids.has(row.pool.id)) continue;
    const bucket = byPool.get(row.pool.id) ?? [];
    bucket.push(row);
    byPool.set(row.pool.id, bucket);
  }
  const entries = pools.filter(pool => (!ids.size || ids.has(pool.id)) && (pool.recorded || pool.reported))
    .map(pool => analyzePool(pool, byPool.get(pool.id) ?? []));
  let five = 0, known = 0, fiveCost = 0, fiveSamples = 0, upCost = 0, upSamples = 0;
  let comparable = 0, hits = 0, special = 0, included = 0, longest = 0;
  for (const entry of entries) {
    const { pool, unknown } = entry;
    // Keep paid/special and unidentified banner types out of stone-pool rates.
    if (!pool.analysis || pool.analysis.status === 'unknown' || pool.analysis.status === 'special') {
      special += pool.recorded;
      continue;
    }
    known += pool.recorded - unknown;
    five += entry.five;
    if (entry.fiveCost !== null) { fiveCost += entry.fiveCost; fiveSamples += entry.five; }
    if (pool.analysis.target) {
      comparable += entry.five;
      hits += entry.hits;
      if (entry.upCost !== null) {
        upCost += entry.upCost;
        upSamples += entry.hits;
        longest = Math.max(longest, entry.longestUp ?? 0);
      }
    }
    included += pool.recorded;
  }
  return { entries, known, five, fiveCost, fiveSamples, comparable, hits, upCost, upSamples, longest,
    special, unknown: included - known };
}

export const statusText: Record<FgoPoolAnalysis['status'], string> = {
  single: '单五星 UP', multiple: '多五星推荐', noTarget: '无明确五星 UP',
  unresolved: '推荐名单待识别', special: '付费或特殊池', unknown: '卡池资料缺失',
};
