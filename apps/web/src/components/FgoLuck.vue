<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { NPagination } from 'naive-ui';
import type { FgoRecordPool } from '@gacha/contracts';
import { cnTime, poolName, type indexRecords } from '../fgoRecords.js';
import { statusText, summarizeLuck } from '../fgoLuck.js';

const props = defineProps<{ rows: ReturnType<typeof indexRecords>; pools: FgoRecordPool[]; selected: string[] }>();
const stats = computed(() => summarizeLuck(props.rows, props.pools, props.selected));
const page = ref(1), onlyProgress = ref(false);
const entries = computed(() => stats.value.entries.filter(entry =>
  !onlyProgress.value || (entry.progress && entry.progress !== 'conflict')));
const size = 4;
const visible = computed(() => entries.value.slice((page.value - 1) * size, page.value * size));
watch(stats, () => { onlyProgress.value = false; });
watch(entries, () => { page.value = 1; });
const fmt = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const avg = (cost: number | null, count: number) => cost !== null && count ? fmt(cost / count) : '—';
const percent = (n: number, total: number) => total ? fmt(n * 100 / total) + '%' : '—';
const ended = (pool: FgoRecordPool) => !!pool.closedAt && pool.closedAt * 1000 <= Date.now();
function note(entry: typeof stats.value.entries[number]) {
  const { pool, progress } = entry, meta = pool.analysis;
  if (!meta) return '缺少分析资料';
  if (!meta.target) return statusText[meta.status];
  if (meta.shared) return '推荐组在多个卡池中出现，继承关系待确认';
  if (progress === 'conflict') return '计数与履历或规则不符，已停止推算';
  if (!meta.rule) return '缺少适用的确定召唤规则';
  if (entry.unknown) return '存在未识别物品';
  if (meta.uncertainOrder) return '同秒抽取顺序不明';
  return '累计次数与明细无法核对';
}
</script>

<template>
  <section
    class="surface analysis-section"
    aria-labelledby="fgo-luck"
  >
    <div class="analysis-section-heading">
      <div>
        <h2 id="fgo-luck">
          欧非分析
        </h2>
        <p class="muted">
          统计所选圣晶石卡池的已存明细。五星只计从者，礼装计入抽数。
        </p>
      </div>
    </div>
    <div
      v-if="stats.known"
      class="luck-pool-grid"
    >
      <article class="luck-card">
        <h3>五星从者出率</h3>
        <p class="luck-value">
          {{ percent(stats.five, stats.known) }}
        </p>
        <p class="field-hint">
          已识别 {{ fmt(stats.known) }} 抽中获得 {{ fmt(stats.five) }} 骑<br>每骑折合 {{ avg(stats.known, stats.five) }} 抽
        </p>
      </article>
      <article class="luck-card">
        <h3>五星从者平均抽数</h3>
        <p class="luck-value">
          {{ avg(stats.fiveCost, stats.fiveSamples) }} <small>抽</small>
        </p>
        <p class="field-hint">
          {{ fmt(stats.fiveSamples) }} 个可核对间隔<br>合计 {{ fmt(stats.fiveCost) }} 抽
        </p>
      </article>
      <article class="luck-card">
        <h3>五星从者中 UP 占比</h3>
        <p class="luck-value">
          {{ percent(stats.hits, stats.comparable) }}
        </p>
        <p class="field-hint">
          命中 {{ fmt(stats.hits) }} 骑 · 歪 {{ fmt(stats.comparable - stats.hits) }} 骑<br>仅统计单五星 UP 池
        </p>
      </article>
      <article class="luck-card">
        <h3>获得 UP 平均抽数</h3>
        <p class="luck-value">
          {{ avg(stats.upCost, stats.upSamples) }} <small>抽</small>
        </p>
        <p class="field-hint">
          {{ fmt(stats.upSamples) }} 个可核对间隔<br>最长 {{ stats.longest ? fmt(stats.longest) : '—' }} 抽
        </p>
      </article>
    </div>
    <p
      v-else
      class="field-hint"
    >
      暂无可用于计算出率的圣晶石召唤明细。若已有记录但未识别卡池或物品，请管理员更新 FGO 历史卡池和字典。
    </p>
    <p
      v-if="stats.special || stats.unknown || stats.five > stats.comparable"
      class="field-hint"
    >
      出率排除付费、特殊或资料缺失卡池 {{ fmt(stats.special) }} 抽，以及待识别物品 {{ fmt(stats.unknown) }} 抽。
      另有 {{ fmt(stats.five - stats.comparable) }} 骑五星从者无法判断 UP。
    </p>
    <details class="help">
      <summary>如何计算平均抽数和确定召唤？</summary>
      <p>出率和 UP 占比使用能判定的逐抽结果，可能只覆盖部分历史。每骑折合抽数为已识别抽数除以五星从者数。</p>
      <p>平均抽数只取累计与明细相符、物品和顺序可识别、无疑似跨池继承的卡池。从池首或上次命中后开始数，包含本次命中，不计尚未命中的尾段。抽到非 UP 五星不会重置 UP 间隔。</p>
      <p>适用确定召唤的池按 330 抽估算。旧规则首次命中后结束，九周年调整后每次命中重新计数。快照推算按唯一相同的创建时间关联保底组，明细推算按池内抽取顺序计算。两种方式都存在误差，请以游戏内召唤记录为准。</p>
      <p>旧版卡池资料可能缺少确定召唤标记，管理员可刷新历史卡池后重新读取。</p>
    </details>
    <div class="list-heading">
      <h3>分池明细与保底推算</h3>
      <label><input
        v-model="onlyProgress"
        type="checkbox"
      > 只看有保底信息的卡池</label>
    </div>
    <p class="field-hint">
      按快照或明细采集时的状态估算，标为已结束的卡池仅供回顾。快照推算的获得次数不计入上方逐抽统计。
    </p>
    <p
      v-if="!entries.length"
      class="analysis-empty"
    >
      当前范围内暂无符合条件的卡池。
    </p>
    <article
      v-for="entry in visible"
      :key="entry.pool.id"
      class="banner"
    >
      <div>
        <h4>{{ poolName(entry.pool) }}</h4>
        <p class="field-hint">
          #{{ entry.pool.id }}{{ ended(entry.pool) ? ' · 已结束' : '' }}
          <template v-if="entry.pool.analysis?.target">
            · UP {{ entry.pool.analysis.target.name }}
          </template>
        </p>
        <p class="results">
          <template v-if="entry.pool.reported !== null">
            累计 {{ fmt(entry.pool.reported) }} 抽 ·
          </template>
          {{ entry.pool.recorded ? '已存 ' + fmt(entry.pool.recorded) + ' 条明细' : '暂无逐抽明细' }}
        </p>
        <p
          v-if="entry.pool.recorded"
          class="results"
        >
          已识别五星从者 {{ fmt(entry.five) }} 骑
          <template v-if="entry.pool.analysis?.target">
            · UP {{ entry.hits }} 骑 · 歪 {{ entry.five - entry.hits }} 骑
          </template>
        </p>
        <p
          v-if="entry.ordered && entry.five"
          class="field-hint"
        >
          五星平均 {{ avg(entry.fiveCost, entry.five) }} 抽
          <template v-if="entry.hits && entry.upCost !== null">
            · UP 平均 {{ avg(entry.upCost, entry.hits) }} 抽
          </template>
        </p>
      </div>
      <div
        v-if="entry.progress && entry.progress !== 'conflict'"
        class="progress"
      >
        <p class="source">
          {{ entry.progress.source === 'snapshot' ? '快照推算' : '明细推算' }} · {{ entry.pool.analysis?.rule === 'once' ? '仅首次' : '可重复' }}
          <template v-if="entry.pool.observedAt">
            · {{ cnTime(entry.pool.observedAt).slice(0, 10) }}
          </template>
        </p>
        <template v-if="entry.progress.remaining !== null">
          <strong>距确定召唤约 {{ entry.progress.remaining }} 抽</strong>
          <progress
            :value="entry.progress.misses"
            max="330"
            aria-label="已累计未出 UP 的抽数"
          />
          <p>已累计 {{ entry.progress.misses }} / 330 抽 · 估计已获 UP {{ entry.progress.hits }} 次</p>
        </template>
        <strong v-else>已获得 UP，首次确定召唤已结束</strong>
      </div>
      <p
        v-else
        class="unavailable"
      >
        保底未推算 · {{ note(entry) }}
      </p>
    </article>
    <NPagination
      v-if="entries.length > size"
      v-model:page="page"
      size="small"
      :item-count="entries.length"
      :page-size="size"
      :page-slot="5"
    />
  </section>
</template>

<style scoped>
.help, .list-heading label, .unavailable { font-size: 12px; line-height: 1.85; color: #657c76; }
.help { margin-top: 10px; }
.help p { margin-top: 6px; }
summary { color: #326963; cursor: pointer; }
.list-heading { flex-wrap: wrap; margin: 22px 0 6px; }
.list-heading h3 { margin: 0; font-size: 16px; }
label, input { cursor: pointer; accent-color: #326963; }
.banner { display: grid; grid-template-columns: minmax(0, 1fr) minmax(250px, 37%); align-items: center; gap: 14px; padding: 16px 0; border-top: 1px solid #e3ebe9; }
.banner:first-of-type { margin-top: 16px; }
.banner h4 { font-size: 14px; margin: 0 0 4px; overflow-wrap: anywhere; }
.results { font-size: 13px; margin-top: 6px; line-height: 1.6; }
.progress { display: grid; gap: 4px; padding: 12px 14px; background: #f1f6fa; border-radius: 9px; color: #305c80; font-size: 12px; }
.progress strong { font-size: 14px; }
.progress .source { color: #516d84; }
progress { width: 100%; height: 8px; accent-color: #416e92; }
.n-pagination { justify-content: center; margin-top: 10px; }
@media (max-width: 760px) { .banner { grid-template-columns: minmax(0, 1fr); gap: 8px; } }
</style>
