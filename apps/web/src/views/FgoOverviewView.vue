<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { NButton } from 'naive-ui';
import { RouterLink } from 'vue-router';
import type { FgoOverview } from '@gacha/contracts';
import { errorMessage, userRequest } from '../auth.js';
import { fgo, fgoError, fgoLoading } from '../profiles.js';
import GameIcon from '../components/GameIcon.vue';

const profile = fgo.currentProfile;
const overview = shallowRef<FgoOverview | null>(null);
const error = ref('');
let generation = 0;

async function load() {
  const epoch = ++generation, selected = profile.value;
  error.value = ''; overview.value = null;
  if (!selected) return;
  try {
    const result = await userRequest<FgoOverview>(`/api/fgo/profiles/${encodeURIComponent(selected.id)}/overview`);
    if (epoch === generation) overview.value = result;
  } catch (cause) {
    if (epoch === generation) error.value = errorMessage(cause);
  }
}
watch([() => profile.value?.id, () => profile.value?.dataVersion], load, { immediate: true });
onUnmounted(() => { generation++; });

const format = (value: number | null) => value === null ? '—' : value.toLocaleString('zh-CN');
const wallet = computed(() => {
  const data = overview.value?.resources;
  if (!data) return [];
  const stones = data.freeStone === null || data.paidStone === null ? null : data.freeStone + data.paidStone;
  return [
    { label: '圣晶石', value: stones, detail: `免费 ${format(data.freeStone)} · 付费 ${format(data.paidStone)}` },
    { label: '呼符', value: data.tickets },
    { label: '圣晶片', value: data.fragments },
    { label: 'QP', value: data.qp },
    { label: '魔力棱镜', value: data.mana },
    { label: '稀有魔力棱镜', value: data.rarePrisms },
  ];
});
const inventory = computed(() => overview.value?.inventory);
const summons = computed(() => overview.value?.summons);
function identified(count: number) {
  if (!inventory.value?.unidentified) return format(count);
  return count ? '≥ ' + format(count) : '—';
}
</script>

<template>
  <div class="list-heading overview-heading">
    <h1>御主档案</h1>
    <RouterLink
      class="outline-link"
      to="/fgo/data"
    >
      数据管理 <span aria-hidden="true">↗</span>
    </RouterLink>
  </div>
  <div
    v-if="error"
    class="feedback error"
    role="alert"
  >
    {{ error }}
    <NButton
      size="small"
      @click="load"
    >
      重试
    </NButton>
  </div>
  <template v-else-if="profile && overview && summons && inventory">
    <section class="surface master">
      <div class="identity">
        <svg
          class="orbit"
          viewBox="0 0 320 320"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <circle
            cx="160"
            cy="160"
            r="152"
            stroke-dasharray="1 7"
            stroke-width="6"
          />
          <circle
            cx="160"
            cy="160"
            r="140"
          />
          <circle
            cx="160"
            cy="160"
            r="97"
          />
          <path d="M160 8 284 160 160 312 36 160Z M8 160H312 M160 8V312" />
          <path d="m160 56 18 86 86 18-86 18-18 86-18-86-86-18 86-18Z" />
          <circle
            cx="257"
            cy="160"
            r="5"
            fill="currentColor"
          />
        </svg>
        <div class="master-name">
          <p class="eyebrow">
            Fate/Grand Order · 国服
          </p>
          <div class="name-line">
            <h2>{{ profile.name }}</h2>
            <span v-if="profile.level !== null">Lv. {{ profile.level }}</span>
          </div>
          <div class="ids">
            <span>好友码 {{ profile.friendCode ?? '—' }}</span>
            <span>御主 ID {{ profile.masterId }}</span>
          </div>
        </div>
        <dl class="logins">
          <div><dt>累计登录</dt><dd>{{ format(overview.login.totalDays) }} <small>天</small></dd></div>
          <div><dt>连续登录</dt><dd>{{ format(overview.login.streakDays) }} <small>天</small></dd></div>
        </dl>
      </div>
      <dl
        class="wallet"
        aria-label="快照中的资源"
      >
        <div
          v-for="item in wallet"
          :key="item.label"
        >
          <dt>{{ item.label }}</dt>
          <dd>{{ format(item.value) }}</dd>
          <small v-if="item.detail">{{ item.detail }}</small>
        </div>
      </dl>
    </section>
    <div class="details">
      <section class="surface panel">
        <div class="list-heading">
          <h2>召唤概况</h2>
          <RouterLink
            class="records-link"
            to="/fgo/records"
          >
            查看召唤记录 →
          </RouterLink>
        </div>
        <dl class="totals">
          <div><dt>累计召唤</dt><dd>{{ format(summons.reported) }} <small>抽</small></dd></div>
          <div><dt>卡池计数</dt><dd>{{ format(summons.pools) }} <small>池</small></dd></div>
          <div><dt>逐抽履历</dt><dd>{{ format(summons.recorded) }} <small>条</small></dd></div>
        </dl>
        <p class="note">
          累计次数按卡池计数汇总，已排除友情池。逐抽履历单独统计。
        </p>
        <template v-if="summons.top.length">
          <h3>召唤次数最多的卡池</h3>
          <ol>
            <li
              v-for="pool in summons.top"
              :key="pool.id"
            >
              <span>{{ pool.name || '卡池 ' + pool.id }}</span>
              <b>{{ format(pool.count) }} 抽</b>
              <div
                class="bar"
                aria-hidden="true"
              >
                <i :style="{ width: pool.count / (summons.top[0]?.count || 1) * 100 + '%' }" />
              </div>
            </li>
          </ol>
        </template>
        <p
          v-else
          class="note"
        >
          暂未取得卡池累计次数。
        </p>
        <p
          v-if="summons.unnamed"
          class="note"
        >
          {{ format(summons.unnamed) }} 个卡池尚未匹配名称，已保留 ID 和计数。
        </p>
      </section>
      <section class="surface panel">
        <div class="list-heading">
          <h2>持有卡片</h2>
          <RouterLink
            class="records-link"
            to="/fgo/servants"
          >
            从者图鉴 →
          </RouterLink>
        </div>
        <p class="note">
          背包和保管室合计 {{ format(inventory.cards) }} 张，包含强化素材。下方按图鉴编号去重。
        </p>
        <dl class="collection">
          <div><dt>从者</dt><dd>{{ identified(inventory.servants) }} <small>种</small></dd></div>
          <div><dt>其中五星从者</dt><dd>{{ identified(inventory.fiveStarServants) }} <small>种</small></dd></div>
          <div><dt>概念礼装</dt><dd>{{ identified(inventory.equips) }} <small>种</small></dd></div>
        </dl>
        <p
          v-if="inventory.unidentified"
          class="note"
        >
          {{ format(inventory.unidentified) }} 张卡片尚未匹配物品字典，种类统计仅含已识别的卡片。
        </p>
        <h3>登录快照</h3>
        <p class="note">
          {{ profile.source === 'online' ? '在线刷新' : '文件导入' }} · {{ profile.capturedAt ? new Date(profile.capturedAt).toLocaleString() : '时间未知' }}
        </p>
        <p class="note">
          资源按快照显示，缺失项显示为「—」。打开此页不会登录游戏。
        </p>
      </section>
    </div>
  </template>
  <p
    v-else-if="fgoLoading || profile"
    class="muted"
    role="status"
  >
    正在读取御主档案…
  </p>
  <section
    v-else-if="!fgoError"
    class="empty-archive"
  >
    <GameIcon game="fgo" />
    <h2>暂无御主档案</h2>
    <p class="muted">
      在数据管理中导入国服登录 JSON 或恢复备份，查看御主资料、资源和召唤次数。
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
.overview-heading { gap: 12px; flex-wrap: wrap; margin-bottom: 24px; }
.overview-heading a { margin: 0; gap: 12px; }
.master, .panel { font-variant-numeric: tabular-nums; }
.master { overflow: hidden; }
dl, dd, ol { margin: 0; padding: 0; }
dt, small, .note { font-size: 12px; color: #667c78; line-height: 1.75; }
dd { font-size: 23px; font-weight: 600; margin-top: 4px; overflow-wrap: anywhere; }
small { font-weight: 400; }
.identity {
  display: flex; justify-content: space-between; align-items: center;
  flex-wrap: wrap; gap: 24px; padding: 30px 36px;
  position: relative; overflow: hidden; color: #fff;
  background: linear-gradient(116deg, #193958, #284e76 57%, #356681);
}
.orbit { position: absolute; top: 50%; transform: translateY(-50%) rotate(16deg); right: 12%; width: 360px; color: #d0efff; opacity: .15; }
.master-name, .logins { position: relative; min-width: 0; }
.eyebrow { color: #d1e8fc; text-transform: uppercase; margin-bottom: 6px; }
.name-line, .ids, .logins { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 16px; }
.name-line h2 { font-size: 28px; overflow-wrap: anywhere; }
.name-line span { border: 1px solid #f5db9866; color: #ffe6a7; font-weight: 600; font-size: 12px; border-radius: 5px; padding: 2px 8px; }
.ids { color: #d3e4f3; margin-top: 10px; font-size: 13px; overflow-wrap: anywhere; }
.logins { gap: 24px; }
.logins dt, .logins small { color: #d3e4f3; }
.wallet { display: grid; grid-template-columns: 1.4fr 1fr 1fr 1.3fr 1fr 1fr; gap: 18px; padding: 24px 30px; }
.wallet dd { font-size: 19px; }
.wallet small { font-size: 11px; }
.details { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr); gap: 20px; margin-top: 20px; }
.panel { min-width: 0; padding: 26px 30px; }
.panel h2 { font-size: 18px; }
.records-link { color: #2d5c7e; font-size: 13px; }
.records-link:hover { text-decoration: underline; }
.panel h3 { font-size: 14px; padding-top: 20px; border-top: 1px solid #e8eee9; margin: 22px 0 12px; }
.totals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 18px 0 12px; }
.totals dd { color: #2d5c7e; }
.note { margin-top: 10px; }
ol { list-style: none; }
li { display: grid; grid-template-columns: 1fr auto; gap: 6px 10px; margin-top: 14px; font-size: 13px; overflow-wrap: anywhere; }
li b { color: #305c80; font-weight: 600; white-space: nowrap; }
.bar { grid-column: 1 / -1; height: 5px; border-radius: 4px; background: #eef2f6; }
.bar i { display: block; height: 100%; border-radius: inherit; background: #6896b8; }
li:first-child i { background: #34688f; }
.collection div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin: 16px 0; }
.collection dd { margin: 0; font-size: 20px; }
.collection dt { font-size: 14px; }
.empty-archive svg { width: 60px; height: 60px; margin-bottom: 22px; }
@media (max-width: 1120px) {
  .wallet { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .details { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .identity, .wallet, .panel { padding: 20px; }
  .wallet { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 10px; }
  .wallet dd, .totals dd { font-size: 17px; }
  .logins { gap: 32px; }
  .orbit { right: -140px; }
}
</style>
