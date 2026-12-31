<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { NButton, NInput, NPagination, NSelect } from 'naive-ui';
import type { FgoServantArchive } from '@gacha/contracts';
import { errorMessage, userRequest } from '../auth.js';
import { fgo, fgoError, fgoLoading } from '../profiles.js';
import { cnTime } from '../fgoRecords.js';
import { classLabel, classMark, defaultFilters, numberLabel, ownership, ownershipLabels, servantRows, stat } from '../fgoServants.js';
import FgoServantDetail from '../components/FgoServantDetail.vue';

const profile = fgo.currentProfile, data = shallowRef<FgoServantArchive | null>(null);
const error = ref(''), loading = ref(false), filters = reactive(defaultFilters());
const page = ref(1), size = ref(12), panel = ref<HTMLElement | null>(null);
const entries = computed(() => data.value?.entries ?? []);
const rows = computed(() => servantRows(entries.value, filters));
const selected = shallowRef<typeof rows.value[number] | null>(null);
const visible = computed(() => rows.value.slice((page.value - 1) * size.value, page.value * size.value));
const totals = computed(() => {
  const all = entries.value, held = all.filter(s => s.copies.length);
  const past = all.filter(s => ownership(s) === 'past').length;
  return { all: all.length, held: held.length, past, missing: all.length - held.length - past,
    five: held.filter(s => s.rarity === 5).length,
    grand: held.filter(s => s.copies.some(c => c.grand)).length,
    hundred: held.filter(s => s.copies.some(c => (c.level ?? 0) >= 100)).length,
  };
});
const statuses = computed(() => Object.entries(ownershipLabels).map(([value, label]) => ({
  value, label, count: totals.value[value as keyof typeof ownershipLabels],
})));
const classes = computed(() => [...new Set(entries.value.map(s => s.className))].map(value => ({
  value: value ?? '', label: classMark(value) + ' · ' + classLabel(value),
})).sort((a, b) => a.value.localeCompare(b.value)));
const stars = [5, 4, 3, 2, 1, 0].map(value => ({ value, label: value + ' 星' }));
const options = (values: Record<string, string>) => Object.entries(values).map(([value, label]) => ({ value, label }));
const training = options({ any: '全部养成', grand: '冠位从者', hundred: '等级 ≥ 100', ascended: '最终再临',
  skills: '三技能全满', np5: '宝具 5', bond: '羁绊 ≥ 10', storage: '保管室' });
const sortOptions = options({ level: '等级从高到低', no: '图鉴编号顺序', rarity: '星级从高到低', np: '宝具等级优先',
  bond: '羁绊等级优先', coins: '硬币数量优先' });
const sizes = [12, 24, 48].map(value => ({ value, label: value + ' 种 / 页' }));
function reset() { Object.assign(filters, defaultFilters()); page.value = 1; }
function changePage(value: number) {
  page.value = value;
  if (panel.value && panel.value.getBoundingClientRect().top < 0) panel.value.scrollIntoView({ block: 'start' });
}
watch([filters, size], () => { page.value = 1; }, { deep: true });

let epoch = 0;
async function load() {
  const request = ++epoch, id = profile.value?.id;
  loading.value = !!id; error.value = ''; selected.value = null;
  if (!id) return;
  try {
    const result = await userRequest<FgoServantArchive>('/api/fgo/profiles/' + encodeURIComponent(id) + '/servants', undefined, 60000);
    if (epoch !== request) return;
    data.value = result; page.value = 1;
    filters.classes = filters.classes.filter(key => classes.value.some(item => item.value === key));
  } catch (cause) {
    if (epoch === request) error.value = errorMessage(cause);
  } finally { if (epoch === request) loading.value = false; }
}
watch([() => profile.value?.id, () => profile.value?.dataVersion], ([id], [old]) => {
  if (id !== old) { data.value = null; reset(); }
  void load();
}, { immediate: true, flush: 'sync' });
onUnmounted(() => { epoch++; });
</script>

<template>
  <section class="page-heading list-heading">
    <div>
      <p class="eyebrow">
        Fate/Grand Order · 国服
      </p>
      <h1>从者图鉴</h1>
      <p
        v-if="profile"
        class="muted"
      >
        {{ profile.name }} · 御主 ID {{ profile.masterId }}
        <template v-if="data">
          · 快照 {{ cnTime(data.capturedAt) }}（北京时间）
        </template>
      </p>
    </div>
    <NButton
      v-if="profile"
      :loading="loading"
      title="读取已保存的登录快照和本地字典"
      @click="load"
    >
      重新读取
    </NButton>
  </section>
  <p
    v-if="error"
    class="feedback error"
    role="alert"
  >
    {{ error }}
  </p>
  <template v-if="data && entries.length">
    <section
      class="summary"
      aria-label="从者收藏概况"
    >
      <div class="collection">
        <p>累计获得 · 字典收录 {{ stat(totals.all) }} 种</p>
        <strong>{{ stat(totals.held + totals.past) }}</strong> 种
        <progress
          :value="totals.held + totals.past"
          :max="totals.all"
          aria-label="已获从者占字典收录数量"
        />
      </div>
      <dl>
        <div><dt>当前持有</dt><dd>{{ stat(totals.held) }}</dd></div>
        <div><dt>持有五星</dt><dd>{{ stat(totals.five) }}</dd></div>
        <div><dt>百级及以上</dt><dd>{{ stat(totals.hundred) }}</dd></div>
        <div><dt>冠位从者</dt><dd>{{ stat(totals.grand) }}</dd></div>
      </dl>
    </section>
    <p
      v-if="data.unidentifiedCards"
      class="feedback"
    >
      有 {{ stat(data.unidentifiedCards) }} 张持有卡片尚未匹配字典，可能包含从者、礼装或素材。请管理员更新 FGO 物品字典后重新读取。
    </p>
    <section
      ref="panel"
      class="surface panel"
    >
      <div
        class="tabs"
        aria-label="持有状态"
      >
        <button
          v-for="option in statuses"
          :key="option.value"
          type="button"
          :aria-pressed="filters.status === option.value"
          @click="filters.status = option.value"
        >
          {{ option.label }} <small>{{ option.count }}</small>
        </button>
      </div>
      <div class="filters">
        <NInput
          v-model:value="filters.keyword"
          clearable
          placeholder="从者名称、图鉴编号或 ID"
          aria-label="搜索从者"
        />
        <NSelect
          v-model:value="filters.classes"
          :options="classes"
          multiple
          clearable
          filterable
          :max-tag-count="1"
          placeholder="全部职阶"
          aria-label="职阶"
        />
        <NSelect
          v-model:value="filters.rarity"
          :options="stars"
          multiple
          clearable
          :max-tag-count="1"
          placeholder="全部星级"
          aria-label="星级"
        />
        <NSelect
          v-model:value="filters.training"
          :options="training"
          aria-label="养成条件"
        />
      </div>
      <div class="toolbar">
        <span role="status">共 {{ stat(rows.length) }} 种</span>
        <NButton
          text
          type="primary"
          size="small"
          @click="reset"
        >
          重置筛选
        </NButton>
        <NSelect
          v-model:value="filters.order"
          :options="sortOptions"
          size="small"
          aria-label="排序方式"
        />
      </div>
      <p class="field-hint">
        按图鉴编号合并，优先展示符合条件的最高等级卡片。点击查看每张卡的养成详情。
      </p>
      <div
        v-if="rows.length"
        class="grid"
      >
        <button
          v-for="row in visible"
          :key="row.entry.no"
          type="button"
          class="card"
          :class="[ownership(row.entry), 'rank-' + row.entry.rarity]"
          @click="selected = row"
        >
          <span class="heading">
            <span
              class="seal"
              aria-hidden="true"
            ><b>{{ classMark(row.entry.className) }}</b></span>
            <span class="identity">
              <span class="meta">{{ numberLabel(row.entry.no) }} · {{ classLabel(row.entry.className) }}</span>
              <strong>{{ row.entry.name }}</strong>
              <span
                class="stars"
                :aria-label="row.entry.rarity + ' 星'"
              >{{ '★'.repeat(row.entry.rarity) || '0 星' }}</span>
            </span>
            <span
              class="arrow"
              aria-hidden="true"
            >›</span>
          </span>
          <template v-if="row.copy">
            <span class="values">
              <span>等级 <b>{{ stat(row.copy.level) }}</b></span>
              <span>宝具 <b>{{ stat(row.copy.np) }}</b></span>
              <span>羁绊 <b>{{ stat(row.entry.bond) }}</b></span>
            </span>
            <span class="foot">
              <span>技能 <b>{{ row.copy.skills.map(stat).join(' / ') }}</b></span>
              <span
                v-if="row.copy.grand"
                class="grand"
              >冠位</span>
              <span v-if="row.copy.storage">保管室</span>
              <span v-if="row.entry.copies.length > 1">{{ row.entry.copies.length }} 张</span>
            </span>
          </template>
          <span
            v-else
            class="absent"
          >
            {{ ownershipLabels[ownership(row.entry)] }}
            <span v-if="row.entry.highestLevel"> · 历史最高 Lv.{{ row.entry.highestLevel }}</span>
          </span>
        </button>
      </div>
      <p
        v-else
        class="analysis-empty"
      >
        没有符合条件的从者。
      </p>
      <div
        v-if="rows.length"
        class="pager"
      >
        <NSelect
          v-model:value="size"
          :options="sizes"
          size="small"
          aria-label="每页显示数量"
        />
        <NPagination
          size="small"
          :page="page"
          :item-count="rows.length"
          :page-size="size"
          :page-slot="5"
          @update:page="changePage"
        />
      </div>
    </section>
    <FgoServantDetail
      v-if="selected"
      :entry="selected.entry"
      :initial="selected.index"
      @close="selected = null"
    />
  </template>
  <p
    v-else-if="loading || fgoLoading"
    class="muted"
    role="status"
  >
    正在读取从者图鉴…
  </p>
  <section
    v-else-if="!error && !fgoError"
    class="empty-archive"
  >
    <template v-if="data">
      <h2>从者字典尚未就绪</h2>
      <p class="muted">
        请管理员在资源数据中刷新 FGO 国服物品字典，再点击「重新读取」。无需重新登录游戏。
      </p>
    </template>
    <template v-else>
      <h2>暂无御主档案</h2>
      <p class="muted">
        导入登录 JSON 或手动刷新后，即可查看从者图鉴和养成信息。
      </p>
      <RouterLink
        class="outline-link"
        to="/fgo/data"
      >
        前往数据管理
      </RouterLink>
    </template>
  </section>
</template>

<style scoped>
.page-heading { flex-wrap: wrap; margin-bottom: 22px; }
.page-heading > div { min-width: 0; overflow-wrap: anywhere; }
.summary { display: grid; grid-template-columns: 1fr 2fr; align-items: center; gap: 36px; padding: 24px 32px; color: white; background: linear-gradient(115deg, #193958, #284e76 62%, #356681); border-radius: 13px; }
.summary p, dt { color: #d0e2f1; font-size: 13px; }
.collection { font-size: 13px; color: #fce9bd; }
.collection strong { font-weight: 550; font-size: 30px; margin-right: 4px; }
progress { display: block; width: 100%; height: 5px; border: 0; margin-top: 7px; appearance: none; background: #537390; border-radius: 9px; overflow: hidden; }
progress::-webkit-progress-bar { background: #537390; }
progress::-webkit-progress-value { background: #f1d393; }
progress::-moz-progress-bar { background: #f1d393; }
dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin: 0; text-align: center; }
dd { font-size: 23px; font-weight: 550; margin: 5px 0 0; }
.panel { margin-top: 20px; padding: 24px 26px; scroll-margin-top: 18px; }
.tabs, .toolbar, .pager, .heading, .foot, .values { display: flex; align-items: center; }
.tabs, .toolbar, .pager { flex-wrap: wrap; }
.tabs { gap: 12px 24px; border-bottom: 1px solid #e4e9e4; }
.tabs button { color: #647b75; border: none; background: transparent; cursor: pointer; border-bottom: 3px solid transparent; padding: 0 0 12px; font-size: 14px; }
.tabs small { font-variant-numeric: tabular-nums; margin-left: 3px; }
.tabs button[aria-pressed=true] { color: #234e71; border-color: #376899; font-weight: 600; }
.filters { display: grid; grid-template-columns: minmax(0, 1.6fr) repeat(3, minmax(0, 1fr)); gap: 12px; margin: 20px 0; }
.toolbar { gap: 8px 16px; font-size: 13px; margin-bottom: 6px; }
.toolbar .n-select { width: 148px; margin-left: auto; }
.grid { margin-top: 16px; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(268px, 100%), 1fr)); gap: 14px; }
.card {
  --accent: #607883; --wash: #f3f6f7;
  position: relative; min-width: 0; display: flex; flex-direction: column; align-items: stretch; text-align: left;
  padding: 16px 18px 13px; background: linear-gradient(125deg, #fff 46%, var(--wash)); border: 1px solid #dfe6e7;
  border-radius: 10px; color: #24435b; overflow-wrap: anywhere; cursor: pointer; transition: border-color .15s, box-shadow .15s;
}
.card.rank-5 { --accent: #a77724; --wash: #fff8e8; }
.card.rank-4 { --accent: #805a9d; --wash: #f8f2fc; }
.card.rank-3 { --accent: #427aa1; --wash: #f0f7fb; }
.card.missing { background: #f7f9f9; color: #63767b; --accent: #78898e; }
.card:hover { border-color: var(--accent); box-shadow: 0 4px 14px #16334912; }
.heading { gap: 16px; margin-bottom: 14px; }
.identity { min-width: 0; flex: 1; }
.identity strong { display: block; font-size: 15px; line-height: 1.45; font-weight: 600; margin: 3px 0; }
.meta, .stars { display: block; font-size: 11px; }
.meta { color: #6a8088; }
.stars { color: var(--accent); letter-spacing: 2px; }
.arrow { color: var(--accent); font-size: 22px; }
.seal { display: grid; place-items: center; flex-shrink: 0; width: 34px; height: 34px; margin-left: 5px; transform: rotate(45deg); color: white; background: var(--accent); border-radius: 6px; outline: 1px solid var(--accent); outline-offset: 3px; }
.seal b { transform: rotate(-45deg); font-family: 'STKaiti', 'KaiTi', serif; font-size: 18px; }
.values, .foot, .absent { font-size: 12px; line-height: 1.6; color: #59717c; }
.values, .absent { margin-top: auto; border-top: 1px solid #e2eaec; padding-top: 10px; }
.values { justify-content: space-between; flex-wrap: wrap; gap: 4px; }
.values b, .foot b { color: #264b68; margin-left: 3px; font-weight: 600; font-variant-numeric: tabular-nums; }
.values b { font-size: 15px; }
.foot { margin-top: 8px; gap: 6px; flex-wrap: wrap; }
.foot > span:first-child { margin-right: auto; }
.grand { padding: 0 6px; border-radius: 4px; background: #284e76; color: #ffebbe; }
.pager { margin-top: 22px; justify-content: space-between; gap: 14px; }
.pager .n-select { width: 115px; }
@media (max-width: 1060px) {
  .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary { padding: 22px; gap: 20px; }
}
@media (max-width: 720px) {
  .summary { grid-template-columns: minmax(0, 1fr); padding: 18px; }
  .summary dt { font-size: 11px; }
  dl { gap: 6px; }
  dd { font-size: 19px; }
  .tabs { gap: 10px 14px; }
  .tabs button { font-size: 13px; padding-bottom: 9px; }
  .panel { padding: 18px 14px; }
  .filters { gap: 10px; margin: 16px 0; }
  .filters .n-input { grid-column: 1 / -1; }
  .filters .n-select:last-child { grid-column: 1 / -1; }
  .toolbar { gap: 8px; }
  .toolbar .n-select { width: 135px; }
  .pager { justify-content: center; }
}
</style>
