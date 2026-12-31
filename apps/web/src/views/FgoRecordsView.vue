<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NButton, NInput, NPagination, NSelect } from 'naive-ui';
import { RECORD_PAGE_SIZES, type FgoRecordPool, type FgoRecords } from '@gacha/contracts';
import { errorMessage, userRequest } from '../auth.js';
import { fgo, fgoError, fgoLoading } from '../profiles.js';
import { orderOptions } from '../records.js';
import {
  cardName, cnTime, coverage, coverageNames, coverageSummary, emptyFilters,
  filterDraws, indexRecords, kindNames, matches, poolName,
} from '../fgoRecords.js';

const profile = fgo.currentProfile, data = shallowRef<FgoRecords | null>(null);
const error = ref(''), busy = ref(false), tab = ref<'draws' | 'pools'>('draws');
const filters = reactive(emptyFilters());
const poolFilters = reactive({ keyword: '', status: '', order: 'recent' });
const drawPage = ref(1), poolPage = ref(1), size = ref(20);
const panel = ref<HTMLElement | null>(null);
const pools = computed(() => data.value?.pools ?? []);
const counts = computed(() => coverageSummary(pools.value));
const rows = computed(() => data.value ? indexRecords(data.value) : []);
const invalidRange = computed(() => !!filters.to && filters.from > filters.to);
const filtered = computed(() => filterDraws(rows.value, filters));
const listed = computed(() => {
  const { status, order, keyword } = poolFilters;
  const result = pools.value.filter(p => (!status || coverage(p) === status) && matches(poolName(p), p.id, keyword.trim()));
  if (order === 'count') result.sort((a, b) => (b.reported ?? -1) - (a.reported ?? -1));
  if (order === 'missing') result.sort((a, b) => gap(b) - gap(a));
  if (order === 'recorded') result.sort((a, b) => b.recorded - a.recorded);
  return result;
});
const gap = (pool: FgoRecordPool) => Math.max(0, (pool.reported ?? 0) - pool.recorded);
const selected = computed(() => filters.pools.length === 1 ? pools.value.find(p => p.id === filters.pools[0]) : undefined);
const page = computed(() => tab.value === 'draws' ? drawPage.value : poolPage.value);
const total = computed(() => tab.value === 'draws' ? filtered.value.length : listed.value.length);
const start = computed(() => (page.value - 1) * size.value);
const drawSlice = computed(() => filtered.value.slice(start.value, start.value + size.value));
const poolSlice = computed(() => listed.value.slice(start.value, start.value + size.value));
const fmt = (n: number | null) => n === null ? '—' : n.toLocaleString('zh-CN');
const poolOptions = computed(() => pools.value.map(p => ({ value: p.id, label: p.name ? p.name + ' · ' + p.id : poolName(p) })));
const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }));
const kinds = options(kindNames), statuses = options({ '': '全部完整度', ...coverageNames });
const poolOrder = options({ recent: '开池时间倒序', count: '累计次数最多', recorded: '明细最多', missing: '缺少明细最多' });
const stars = [5, 4, 3, 2, 1, 0, -1].map(value => ({ value, label: value === -1 ? '待识别' : value + ' 星' }));
const sizes = RECORD_PAGE_SIZES.map(value => ({ value, label: value + ' 条 / 页' }));
const dates = (pool: FgoRecordPool) => {
  if (!pool.openedAt) return '开放时间未知';
  const end = pool.closedAt && pool.closedAt < 4102444800 ? cnTime(pool.closedAt).slice(0, 10) : '长期';
  return cnTime(pool.openedAt).slice(0, 10) + ' 至 ' + end;
};
function resetDraws() { Object.assign(filters, emptyFilters()); drawPage.value = 1; }
function resetPools() { Object.assign(poolFilters, { keyword: '', status: '', order: 'recent' }); poolPage.value = 1; }
function toTop() {
  if (panel.value && panel.value.getBoundingClientRect().top < 0) panel.value.scrollIntoView({ block: 'start' });
}
function openPool(id: string) {
  resetDraws(); filters.pools = [id]; tab.value = 'draws'; toTop();
}
function changePage(value: number) {
  if (tab.value === 'draws') drawPage.value = value;
  else poolPage.value = value;
  toTop();
}
watch(filters, () => { drawPage.value = 1; });
watch(poolFilters, () => { poolPage.value = 1; });
watch(size, () => { drawPage.value = 1; poolPage.value = 1; });

let epoch = 0;
async function load(reset = false) {
  const token = ++epoch, id = profile.value?.id;
  error.value = ''; busy.value = !!id;
  if (reset) { data.value = null; resetDraws(); resetPools(); }
  if (!id) return;
  try {
    const result = await userRequest<FgoRecords>('/api/fgo/profiles/' + encodeURIComponent(id) + '/records', undefined, 60000);
    if (token !== epoch) return;
    if (!data.value) tab.value = result.draws.length ? 'draws' : 'pools';
    data.value = result;
    filters.pools = filters.pools.filter(value => result.pools.some(p => p.id === value));
    drawPage.value = poolPage.value = 1;
  } catch (cause) {
    if (token === epoch) error.value = errorMessage(cause);
  } finally { if (token === epoch) busy.value = false; }
}
watch([() => profile.value?.id, () => profile.value?.dataVersion], ([id], [old]) => load(!id || id !== old), { immediate: true });
onUnmounted(() => { epoch++; });
</script>

<template>
  <section class="page-heading list-heading">
    <div>
      <p class="eyebrow">
        Fate/Grand Order · 国服
      </p>
      <h1>召唤记录</h1>
      <p
        v-if="profile"
        class="muted"
      >
        {{ profile.name }} · 御主 ID {{ profile.masterId }} · 北京时间
      </p>
    </div>
    <RouterLink
      class="outline-link"
      to="/fgo/data"
    >
      数据管理 ↗
    </RouterLink>
  </section>
  <p
    v-if="error"
    class="feedback error"
    role="alert"
  >
    {{ error }} <NButton
      size="small"
      @click="load()"
    >
      重试
    </NButton>
  </p>
  <template v-if="data && pools.length">
    <section class="surface summary">
      <dl>
        <div><dt>历史卡池</dt><dd>{{ fmt(pools.length) }} <small>池</small></dd></div>
        <div><dt>累计召唤</dt><dd>{{ fmt(counts.reported) }} <small>抽</small></dd></div>
        <div><dt>已存明细</dt><dd>{{ fmt(data.draws.length) }} <small>条</small></dd></div>
        <div><dt>缺少明细</dt><dd>{{ fmt(counts.reported === null ? null : counts.missing) }} <small>条</small></dd></div>
      </dl>
      <details>
        <summary>{{ counts.pending ? counts.pending + ' 个卡池缺少明细 · ' : '' }}完整度说明</summary>
        <p>以上为当前御主全部非友情卡池。累计取自登录快照，明细只计已保存的抽取结果。缺少条数逐池计算，未取得累计次数的池不参与计算。</p>
        <p>数量相符仅表示条数一致。明细比累计多时，可能是快照较早。游戏只返回部分历史时，补查也可能无法找齐。</p>
        <p>物品或卡池名称缺失时会显示 ID。管理员更新字典或历史卡池后，点击「重新读取」即可更新显示，无需登录游戏。</p>
      </details>
    </section>
    <section
      ref="panel"
      class="surface panel"
    >
      <div class="tabs">
        <button
          type="button"
          :aria-pressed="tab === 'draws'"
          @click="tab = 'draws'"
        >
          逐抽明细
        </button>
        <button
          type="button"
          :aria-pressed="tab === 'pools'"
          @click="tab = 'pools'"
        >
          历史卡池
        </button>
        <NButton
          size="small"
          text
          title="只读取本地档案，不登录游戏"
          :loading="busy"
          @click="load()"
        >
          重新读取
        </NButton>
      </div>
      <template v-if="tab === 'draws'">
        <div class="filters">
          <label class="wide">召唤卡池
            <NSelect
              v-model:value="filters.pools"
              clearable
              filterable
              multiple
              :max-tag-count="1"
              :options="poolOptions"
              placeholder="全部卡池，可搜索名称或 ID"
            />
          </label>
          <label class="wide">召唤物品
            <NInput
              v-model:value="filters.name"
              clearable
              placeholder="搜索名称或物品 ID"
            />
          </label>
          <label>开始日期<input
            v-model="filters.from"
            class="native-input"
            type="date"
          ></label>
          <label>结束日期<input
            v-model="filters.to"
            class="native-input"
            type="date"
          ></label>
          <label>物品类型
            <NSelect
              v-model:value="filters.kinds"
              multiple
              clearable
              :max-tag-count="1"
              :options="kinds"
              placeholder="全部类型"
            />
          </label>
          <label>星级
            <NSelect
              v-model:value="filters.stars"
              multiple
              clearable
              :max-tag-count="1"
              :options="stars"
              placeholder="全部星级"
            />
          </label>
        </div>
        <div
          v-if="selected"
          class="focus"
        >
          <div>
            <strong>{{ poolName(selected) }}</strong>
            <p>累计 {{ fmt(selected.reported) }} 抽 · 已存 {{ fmt(selected.recorded) }} 条 · {{ coverageNames[coverage(selected)] }}{{ gap(selected) ? ' · 缺 ' + fmt(gap(selected)) + ' 条' : '' }}</p>
          </div>
          <RouterLink
            v-if="gap(selected)"
            :to="{ path: '/fgo/data', query: { poolId: selected.id } }"
          >
            前往补查 ↗
          </RouterLink>
        </div>
      </template>
      <div
        v-else
        class="pool-filters"
      >
        <NInput
          v-model:value="poolFilters.keyword"
          clearable
          placeholder="搜索卡池名称或 ID"
        />
        <NSelect
          v-model:value="poolFilters.status"
          :options="statuses"
        />
      </div>
      <div class="tools">
        <span role="status">{{ tab === 'draws' ? '明细' : '卡池' }} · {{ fmt(total) }} {{ tab === 'draws' ? '条' : '池' }}</span>
        <NButton
          size="small"
          text
          type="primary"
          @click="tab === 'draws' ? resetDraws() : resetPools()"
        >
          重置筛选
        </NButton>
        <NSelect
          v-if="tab === 'draws'"
          v-model:value="filters.order"
          size="small"
          :options="orderOptions"
        />
        <NSelect
          v-else
          v-model:value="poolFilters.order"
          size="small"
          :options="poolOrder"
        />
      </div>
      <p
        v-if="tab === 'draws' && invalidRange"
        role="alert"
        class="empty"
      >
        开始日期不能晚于结束日期。
      </p>
      <div
        v-else-if="!total"
        class="empty"
      >
        <template v-if="tab === 'draws' && (!data.draws.length || selected?.recorded === 0)">
          <p>暂无逐抽明细。登录 JSON 只提供卡池次数。</p>
          <RouterLink
            v-if="!selected"
            to="/fgo/data"
          >
            前往手动刷新 ↗
          </RouterLink>
        </template>
        <p v-else>
          没有符合筛选条件的{{ tab === 'draws' ? '明细' : '卡池' }}。
        </p>
      </div>
      <template v-else-if="tab === 'draws'">
        <div
          class="draw head"
          aria-hidden="true"
        >
          <span>召唤物品</span><span>召唤卡池</span><span>召唤时间</span>
        </div>
        <ol>
          <li
            v-for="row in drawSlice"
            :key="row.index"
            class="draw"
          >
            <div>
              <strong :class="'rarity-' + (row.card.rarity ?? 'unknown')">{{ cardName(row.card) }}</strong>
              <small>{{ kindNames[row.card.kind] }}{{ row.card.rarity === null ? '' : ' · ' + row.card.rarity + ' 星' }} · #{{ row.card.id }}</small>
            </div>
            <button
              type="button"
              class="pool-link"
              @click="openPool(row.pool.id)"
            >
              {{ poolName(row.pool) }}<small v-if="row.pool.name">#{{ row.pool.id }}</small>
            </button>
            <div class="time">
              {{ row.time }}<small>{{ row.source === 'online' ? '在线刷新' : '文件导入' }}</small>
            </div>
          </li>
        </ol>
      </template>
      <template v-else>
        <p
          v-if="!data.draws.length"
          class="hint"
        >
          目前只有卡池次数。<RouterLink to="/fgo/data">
            手动刷新
          </RouterLink> 可获取游戏仍保留的逐抽明细。
        </p>
        <div
          class="pool head"
          aria-hidden="true"
        >
          <span>卡池 / 开放日期</span><span>已存明细 / 累计次数</span><span>完整度</span><span />
        </div>
        <ol>
          <li
            v-for="pool in poolSlice"
            :key="pool.id"
            class="pool"
          >
            <div class="name">
              <strong>{{ poolName(pool) }}</strong>
              <small>#{{ pool.id }} · {{ dates(pool) }}</small>
            </div>
            <div
              class="meter"
              :title="pool.observedAt ? '计数采集于 ' + cnTime(pool.observedAt) : '未取得累计次数'"
            >
              {{ fmt(pool.recorded) }} / {{ fmt(pool.reported) }}
              <div
                v-if="pool.reported"
                class="track"
              >
                <i :style="{ width: Math.min(100, 100 * pool.recorded / pool.reported) + '%' }" />
              </div>
            </div>
            <div>
              <span
                class="badge"
                :class="coverage(pool)"
              >{{ coverageNames[coverage(pool)] }}</span>
              <small v-if="gap(pool)">缺 {{ fmt(gap(pool)) }} 条</small>
            </div>
            <RouterLink
              v-if="!pool.recorded && gap(pool)"
              :to="{ path: '/fgo/data', query: { poolId: pool.id } }"
            >
              补查 ↗
            </RouterLink>
            <button
              v-else-if="pool.recorded"
              type="button"
              @click="openPool(pool.id)"
            >
              明细 →
            </button>
          </li>
        </ol>
      </template>
      <div
        v-if="total"
        class="pager"
      >
        <NSelect
          v-model:value="size"
          size="small"
          :options="sizes"
        />
        <NPagination
          size="small"
          :page="page"
          :page-size="size"
          :item-count="total"
          :page-slot="5"
          @update:page="changePage"
        />
      </div>
    </section>
  </template>
  <p
    v-else-if="busy || fgoLoading"
    class="muted"
    role="status"
  >
    正在读取召唤记录…
  </p>
  <section
    v-else-if="!fgoError && !error"
    class="empty-archive"
  >
    <h2>{{ profile ? '暂无召唤记录' : '暂无御主档案' }}</h2>
    <p class="muted">
      手动刷新或导入登录 JSON 后，即可查看历史卡池和累计次数。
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
.page-heading { flex-wrap: wrap; margin-bottom: 22px; }
.page-heading .outline-link { margin: 0; }
.page-heading .muted { overflow-wrap: anywhere; }
.summary, .panel { padding: 22px 28px; }
.summary { margin-bottom: 18px; }
dl, dd, ol { padding: 0; margin: 0; }
dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
dt, small { color: #687e7a; font-size: 12px; font-weight: 400; }
dd { font-size: 24px; color: #2d5c7e; margin-top: 4px; font-weight: 600; overflow-wrap: anywhere; }
details { margin-top: 16px; font-size: 13px; line-height: 1.9; color: #5c716e; }
summary { width: fit-content; color: #385f7a; cursor: pointer; }
details p:first-of-type { margin-top: 8px; }
.panel { scroll-margin-top: 24px; font-size: 14px; min-width: 0; }
.tabs, .tools, .pager, .focus { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.tabs { gap: 20px; border-bottom: 1px solid #e4e9e4; margin-bottom: 20px; }
.panel button:not(.n-button) { cursor: pointer; background: none; padding: 0; border: 0; color: #326963; }
.tabs button[aria-pressed] { color: #70827e; padding: 0 0 12px; font-size: 16px; border-bottom: 3px solid transparent; }
.tabs button[aria-pressed=true] { color: #234e71; border-color: #376899; font-weight: 600; }
.tabs .n-button { margin: 0 0 12px auto; }
.filters, .pool-filters { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.pool-filters { grid-template-columns: minmax(0, 1fr) 180px; }
.wide { grid-column: span 2; }
label { display: grid; gap: 7px; font-size: 13px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.focus, .hint { margin-top: 18px; padding: 12px 16px; background: #f1f6fa; border-radius: 8px; font-size: 13px; color: #305c80; line-height: 1.8; }
.focus { justify-content: space-between; gap: 6px; overflow-wrap: anywhere; }
.tools { margin: 20px 0 14px; font-size: 13px; gap: 8px 14px; }
.tools .n-select { width: 144px; margin-left: auto; }
.hint { margin: 0 0 14px; }
.empty { padding: 46px 0; text-align: center; color: #687e7a; line-height: 2; }
.panel a { color: #326963; font-weight: 550; }
.panel a:hover, li button:hover { text-decoration: underline; }
ol { list-style: none; }
.draw, .pool { display: grid; align-items: center; gap: 12px 20px; line-height: 1.55; }
.draw { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) 158px; }
.pool { grid-template-columns: minmax(0, 1fr) 155px 90px 60px; }
.head { background: #f4f7f6; color: #627670; padding: 11px 14px; font-size: 12px; border-radius: 6px; }
li { padding: 16px 14px; border-bottom: 1px solid #e7ecea; overflow-wrap: anywhere; font-size: 13px; }
li:hover { background: #fafcfb; }
li strong { font-size: 14px; font-weight: 600; }
li small { display: block; margin-top: 3px; }
.time, .meter, dd { font-variant-numeric: tabular-nums; }
.pool-link { text-align: left; overflow-wrap: anywhere; }
.meter { font-weight: 600; color: #305c80; }
.track { height: 5px; width: 95%; background: #e5ecef; margin-top: 7px; border-radius: 4px; overflow: hidden; }
.track i { display: block; height: 100%; background: #4d82a3; }
.badge { display: inline-block; padding: 3px 8px; font-size: 12px; border-radius: 5px; background: #eef2f4; color: #526673; }
.matched { background: #e7f3ec; color: #2c715b; }
.partial, .excess { background: #fff3df; color: #865914; }
.pager { justify-content: space-between; margin-top: 20px; }
.pager .n-select { width: 112px; }
@media (max-width: 1100px) {
  .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pool { grid-template-columns: minmax(0, 1fr) 130px 78px 54px; column-gap: 10px; }
}
@media (max-width: 720px) {
  .panel, .summary { padding: 18px 16px; }
  dl { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filters { gap: 12px 10px; }
  .pool-filters { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .tools { gap: 10px; }
  .tools .n-select { width: 132px; }
  .tabs { gap: 14px; }
  .tabs button[aria-pressed] { font-size: 14px; }
  .head { display: none; }
  li { padding: 14px 0; gap: 8px; }
  .pool { grid-template-columns: minmax(0, 1fr) 78px 54px; }
  .name, .pool-link { grid-column: 1 / -1; }
  .meter::before { content: '明细 / 累计'; display: block; font-size: 11px; font-weight: 400; }
  .draw { grid-template-columns: minmax(0, 1fr) 128px; }
  .time { grid-area: 1 / 2; text-align: right; font-size: 12px; }
  .pool-link small { display: inline; margin-left: 5px; }
  .pager { justify-content: center; }
}
</style>
