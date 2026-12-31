<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NButton, NSelect } from 'naive-ui';
import type { FgoRecordCard } from '@gacha/contracts';
import { fgoError, fgoLoading } from '../profiles.js';
import { useFgoRecords } from '../useFgoRecords.js';
import { cardName, cnTime, kindNames } from '../fgoRecords.js';
import { fgoCalendar, fgoSeries, groupFgoItems, summarizeFgo } from '../fgoAnalysis.js';
import MonthlyChart from '../components/MonthlyChart.vue';
import DailyCalendar from '../components/DailyCalendar.vue';
import FgoLuck from '../components/FgoLuck.vue';

const { profile, data, busy, error, rows, pools, poolOptions, load } = useFgoRecords(true);
const currentYear = () => Number(cnTime(Date.now() / 1000).slice(0, 4));
const selected = ref<string[]>([]), year = ref(currentYear()), kind = ref<FgoRecordCard['kind']>('servant');
const order = ref<'asc' | 'desc'>('desc');
const orderOptions = [{ label: '数量从多到少', value: 'desc' }, { label: '数量从少到多', value: 'asc' }];
const stats = computed(() => summarizeFgo(rows.value, pools.value, selected.value));
const kinds = ['servant', 'equip', 'other', 'unknown'] as const;
const available = computed(() => kinds.filter(key => stats.value.quantities[key] > 0));
const groups = computed(() => groupFgoItems(stats.value.items, kind.value, order.value));
const years = computed(() => [...new Set([currentYear(), ...stats.value.years])].sort((a, b) => b - a)
  .map(value => ({ value, label: value + ' 年' })));
const calendar = computed(() => fgoCalendar(stats.value.daily, year.value));
const latestYear = computed(() => stats.value.years[0]);
const identified = computed(() => stats.value.monthly.totals.total > stats.value.quantities.unknown);
const fmt = (value: number | null) => value === null ? '—' : value.toLocaleString('zh-CN');

watch(data, (result) => {
  if (!result) {
    selected.value = []; kind.value = 'servant'; order.value = 'desc'; year.value = currentYear();
  } else {
    selected.value = selected.value.filter(id => result.pools.some(p => p.id === id));
  }
}, { flush: 'sync' });
watch(available, keys => {
  if (keys.length && !keys.includes(kind.value)) kind.value = keys[0]!;
});
watch(years, options => {
  if (!options.some(option => option.value === year.value)) year.value = currentYear();
});
</script>

<template>
  <section class="page-heading analysis-heading">
    <div>
      <p class="eyebrow">
        Fate/Grand Order · 国服
      </p>
      <h1>统计分析</h1>
      <p
        v-if="profile"
        class="muted"
      >
        {{ profile.name }} · 御主 ID {{ profile.masterId }} · 北京时间
      </p>
    </div>
    <NButton
      v-if="profile"
      :loading="busy"
      title="读取本地档案和最新字典，不登录游戏"
      @click="load"
    >
      重新读取
    </NButton>
  </section>
  <p
    v-if="error"
    class="feedback error analysis-feedback"
    role="alert"
  >
    {{ error }}
  </p>
  <div
    v-if="data && pools.length"
    class="analysis-stack"
    :aria-busy="busy"
  >
    <section class="surface analysis-section scope">
      <div class="scope-head">
        <label for="analysis-pools">统计卡池</label>
        <NSelect
          id="analysis-pools"
          v-model:value="selected"
          multiple
          filterable
          clearable
          :max-tag-count="1"
          :options="poolOptions"
          placeholder="全部卡池，可搜索名称或 ID"
          aria-label="统计卡池"
        />
        <RouterLink to="/fgo/records">
          查看召唤记录 →
        </RouterLink>
      </div>
      <dl>
        <div><dt>累计召唤</dt><dd>{{ fmt(stats.coverage.reported) }} <small>抽</small></dd></div>
        <div><dt>参与统计的明细</dt><dd>{{ fmt(stats.monthly.totals.total) }} <small>条</small></dd></div>
        <div><dt>已识别五星从者</dt><dd>{{ fmt(identified ? stats.monthly.totals.fiveServants : null) }} <small>次</small></dd></div>
        <div><dt>已识别五星礼装</dt><dd>{{ fmt(identified ? stats.monthly.totals.fiveEquips : null) }} <small>次</small></dd></div>
      </dl>
      <p class="field-hint">
        按所选卡池的逐抽明细统计，已排除友情池。累计次数来自登录快照。
      </p>
      <p
        v-if="stats.coverage.missing"
        class="notice"
      >
        {{ fmt(stats.coverage.pending) }} 个卡池共缺少 {{ fmt(stats.coverage.missing) }} 条明细，无法确定这些召唤的物品或日期。
      </p>
      <p
        v-if="stats.quantities.unknown"
        class="notice"
      >
        有 {{ fmt(stats.quantities.unknown) }} 条明细待识别，已计入总抽数。管理员更新物品字典后可重新读取。
      </p>
    </section>

    <FgoLuck
      :rows="rows"
      :pools="pools"
      :selected="selected"
    />
    <template v-if="stats.monthly.totals.total">
      <section
        class="surface analysis-section"
        aria-labelledby="fgo-items"
      >
        <div class="analysis-section-heading">
          <div>
            <h2 id="fgo-items">
              物品分组统计
            </h2>
            <p class="muted">
              按物品 ID 合并 · {{ kindNames[kind] }}共 {{ fmt(stats.quantities[kind]) }} 次
            </p>
          </div>
          <div class="analysis-controls">
            <div
              class="item-type-toggle"
              aria-label="物品类型"
            >
              <NButton
                v-for="key in available"
                :key="key"
                :type="key === kind ? 'primary' : 'default'"
                :aria-pressed="key === kind"
                @click="kind = key"
              >
                {{ kindNames[key] }}
              </NButton>
            </div>
            <NSelect
              v-model:value="order"
              class="sort"
              :options="orderOptions"
              aria-label="数量排序"
            />
          </div>
        </div>
        <div class="item-stat-grid">
          <article
            v-for="group in groups"
            :key="kind + '-' + group.rank"
            class="item-stat-column"
          >
            <h3 :class="'rarity-' + group.rank">
              {{ group.rank < 0 ? '星级未知' : group.rank + ' 星' }}
              <small>{{ fmt(group.items.length) }} 种 · {{ fmt(group.total) }} 次</small>
            </h3>
            <ul
              tabindex="0"
              :aria-label="kindNames[kind] + '物品列表，可滚动查看更多'"
            >
              <li
                v-for="item in group.items"
                :key="item.card.id"
              >
                <span
                  :class="'rarity-' + group.rank"
                  :title="'物品 ID ' + item.card.id"
                >
                  {{ cardName(item.card) }}
                </span>
                <strong>× {{ fmt(item.quantity) }}</strong>
              </li>
            </ul>
          </article>
        </div>
      </section>

      <section
        class="surface analysis-section"
        aria-labelledby="fgo-monthly"
      >
        <div class="analysis-section-heading">
          <div>
            <h2 id="fgo-monthly">
              年月统计
            </h2>
            <p class="muted">
              从首次到最近一次有明细的月份。没有明细的月份显示为 0，五星数已包含在对应类型的数量中。
            </p>
          </div>
        </div>
        <MonthlyChart
          :data="stats.monthly"
          :monthly-series="fgoSeries"
        />
      </section>

      <section
        class="surface analysis-section"
        aria-labelledby="fgo-calendar"
      >
        <div class="analysis-section-heading">
          <div>
            <h2 id="fgo-calendar">
              每日召唤热力图
            </h2>
            <p class="muted">
              {{ calendar.year }} 年有召唤记录的天数为 {{ fmt(calendar.activeDays) }} 天 · 单日最多 {{ fmt(calendar.maxDailyCount) }} 抽
            </p>
          </div>
          <div class="analysis-controls">
            <NButton
              v-if="!calendar.hasRecords && latestYear"
              text
              type="primary"
              @click="year = latestYear"
            >
              查看 {{ latestYear }} 年
            </NButton>
            <div class="analysis-select year-select">
              <NSelect
                v-model:value="year"
                :options="years"
                aria-label="热力图年份"
              />
            </div>
          </div>
        </div>
        <DailyCalendar :data="calendar" />
      </section>
    </template>
    <section
      v-else
      class="empty-archive"
    >
      <h2>{{ selected.length ? '所选卡池暂无逐抽明细' : '暂无逐抽明细' }}</h2>
      <p class="muted">
        登录 JSON 仅提供卡池累计次数。可在数据管理中导入召唤履历或恢复备份。
      </p>
      <NButton
        v-if="selected.length && rows.length"
        type="primary"
        @click="selected = []"
      >
        查看全部卡池
      </NButton>
      <RouterLink
        v-else
        class="outline-link"
        to="/fgo/data"
      >
        前往数据管理
      </RouterLink>
    </section>
  </div>
  <p
    v-else-if="busy || fgoLoading"
    class="muted"
    role="status"
  >
    正在读取召唤记录…
  </p>
  <section
    v-else-if="!error && !fgoError"
    class="empty-archive"
  >
    <h2>{{ profile ? '暂无召唤记录' : '暂无御主档案' }}</h2>
    <p class="muted">
      保存逐抽履历后，可按物品、月份和日期查看召唤明细统计。
    </p>
    <RouterLink
      class="outline-link"
      to="/fgo/data"
    >
      前往数据管理
    </RouterLink>
  </section>
</template>

<style scoped>
.analysis-heading > div { min-width: 0; overflow-wrap: anywhere; }
.analysis-stack { grid-template-columns: minmax(0, 1fr); }
.scope-head { display: grid; align-items: center; gap: 12px 18px; grid-template-columns: auto minmax(0, 1fr) auto; font-size: 14px; }
.scope-head a { color: #305c80; font-size: 13px; }
.scope-head a:hover { text-decoration: underline; }
.scope-head label { font-weight: 600; }
dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin: 22px 0 12px; }
dt, small { font-size: 12px; color: #687e7a; font-weight: 400; }
dd { margin: 4px 0 0; font-size: 24px; color: #2d5c7e; font-weight: 600; overflow-wrap: anywhere; }
.notice { font-size: 13px; line-height: 1.7; color: #875c22; margin-top: 6px; }
.analysis-controls { min-width: 0; }
.item-type-toggle { flex-wrap: wrap; }
.sort { width: 156px; }
.item-stat-grid { grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); }
.item-stat-column h3 { flex-wrap: wrap; }
.empty-archive .n-button { margin-top: 20px; }
@media (max-width: 680px) {
  .scope-head, dl { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .scope-head a { grid-area: 1 / 2; text-align: right; }
  .scope-head .n-select { grid-column: 1 / -1; }
  .item-stat-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
