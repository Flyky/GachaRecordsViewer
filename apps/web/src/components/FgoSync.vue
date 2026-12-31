<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { NButton, NInput, NModal, NSelect } from 'naive-ui';
import type { FgoAccount, FgoServer, FgoSyncJob } from '@gacha/contracts';
import { errorMessage, userRequest } from '../auth.js';
import { fgoOnline, refreshFgoProfiles } from '../profiles.js';

const accounts = shallowRef<FgoAccount[]>([]), jobs = shallowRef<FgoSyncJob[]>([]);
const poolId = useRoute().query.poolId;
const suggested = typeof poolId === 'string' && /^[1-9]\d{0,9}$/.test(poolId) ? poolId : '';
const accountId = ref<string | null>(null), server = ref<FgoServer>('android');
const pool = ref(suggested);
const confirming = ref(false), loading = ref(true), submitting = ref(false), error = ref('');
const latest = computed(() => jobs.value[0]);
const running = computed(() => latest.value?.state === 'running');
const selected = computed(() => accounts.value.find(account => account.id === accountId.value));
const options = computed(() => accounts.value.map(a => ({
  label: 'UID ' + a.mid + (a.expired ? '（已过期）' : ''), value: a.id, disabled: a.expired,
})));
const servers = [{ label: '安卓 B 服', value: 'android' }, { label: 'iOS 国服', value: 'ios' }];
const stages = { version: '读取版本', authorize: '验证授权', login: '登录游戏', snapshot: '获取登录快照', history: '读取召唤履历' };
const states = { running: '刷新中', success: '已完成', partial: '部分完成', failed: '失败', interrupted: '已中断' };
const reasons = {
  authorization: '授权已变更或过期，请检查账号。',
  network: '连接失败，请检查服务器网络，稍后手动重试。',
  response: '游戏服务器拒绝请求或数据格式有变，请核对区服、授权和游戏维护公告。',
  storage: '保存失败，请检查服务器存储。',
  missingPool: '当前登录数据中没有该卡池的非友情召唤次数。',
  interrupted: '任务已中断，不会自动重新登录。',
};
const describe = (job: FgoSyncJob) => new Date(job.startedAt).toLocaleString() + ' · UID ' + job.mid
  + ' · ' + (job.server === 'android' ? '安卓 B 服' : 'iOS 国服') + (job.poolId ? ' · 卡池 ' + job.poolId : '');
let active = true, timer: ReturnType<typeof globalThis.setTimeout> | undefined;
const path = '/api/fgo/sync';

async function update() {
  globalThis.clearTimeout(timer);
  const result = await userRequest<{ jobs: FgoSyncJob[] }>(path);
  if (!active) return;
  const wasRunning = running.value;
  jobs.value = result.jobs;
  if (running.value) {
    timer = globalThis.setTimeout(() => update().catch(cause => { error.value = errorMessage(cause); }), 1800);
  } else if (wasRunning && latest.value?.profileId) await refreshFgoProfiles(latest.value.profileId);
}
async function load() {
  error.value = ''; loading.value = true;
  try {
    await update();
    const result = await userRequest<{ accounts: FgoAccount[]; onlineEnabled: boolean }>('/api/fgo/accounts');
    if (!active) return;
    fgoOnline.value = result.onlineEnabled;
    accounts.value = result.accounts;
    if (!selected.value || selected.value.expired) accountId.value = accounts.value.find(a => !a.expired)?.id ?? null;
  } catch (cause) { error.value = errorMessage(cause); }
  finally { loading.value = false; }
}
async function start() {
  if (!fgoOnline.value || !confirming.value || !selected.value || submitting.value || running.value) return;
  submitting.value = true; confirming.value = false; error.value = '';
  try {
    const { job } = await userRequest<{ job: FgoSyncJob }>(path, {
      accountId: accountId.value, server: server.value, confirmLogoutRisk: true, ...(pool.value ? { poolId: pool.value } : {}),
    });
    if (!active) return;
    jobs.value = [job, ...jobs.value.slice(0, 19)];
    await update();
  } catch (cause) { error.value = errorMessage(cause); }
  finally { submitting.value = false; }
}
onMounted(load);
onUnmounted(() => { active = false; globalThis.clearTimeout(timer); });
</script>

<template>
  <section class="surface data-section">
    <div class="section-heading">
      <h2>手动刷新</h2>
      <p
        v-if="!loading && !fgoOnline && !error"
        class="muted"
      >
        管理员已关闭 FGO 在线功能。仍可查看任务历史、导入文件或备份御主档案。
      </p>
      <p
        v-else
        class="muted"
      >
        在线登录会更新御主快照，可能使游戏掉线。默认查询近 90 天有活动且明细未齐的卡池，含已结束的卡池，跳过友情池。
      </p>
    </div>
    <div
      v-if="fgoOnline && accounts.length"
      class="sync-form"
    >
      <label>B 站账号
        <NSelect
          v-model:value="accountId"
          placeholder="请选择账号"
          :options="options"
          :disabled="running || submitting"
        />
      </label>
      <label>游戏区服
        <NSelect
          v-model:value="server"
          :options="servers"
          :disabled="running || submitting"
        />
      </label>
      <NButton
        type="primary"
        :disabled="loading || !selected || selected.expired || !!error"
        :loading="running || submitting"
        @click="confirming = true"
      >
        {{ running ? '刷新中' : '手动刷新' }}
      </NButton>
    </div>
    <p
      v-if="fgoOnline && !loading && !selected"
      class="field-hint"
    >
      请前往 <RouterLink to="/fgo/accounts">
        FGO 账号
      </RouterLink> 添加或更新 B 站授权。
    </p>
    <details
      v-if="fgoOnline && selected"
      :open="!!suggested"
      class="advanced"
    >
      <summary>按卡池 ID 补查{{ pool ? ' · ' + pool : '' }}</summary>
      <p class="field-hint">
        填写后只查该卡池，跳过 90 天筛选。游戏可能只返回部分履历。清空后恢复默认范围。
      </p>
      <NInput
        v-model:value="pool"
        placeholder="可选，例如 5004541"
        clearable
        :maxlength="10"
        :allow-input="value => !value || /^[1-9]\d*$/.test(value)"
        :disabled="running || submitting"
      />
    </details>
    <p
      v-if="error"
      role="alert"
      class="feedback error"
    >
      {{ error }}
      <NButton
        size="small"
        :loading="loading"
        @click="load"
      >
        重新读取状态
      </NButton>
    </p>
    <div
      v-if="latest"
      class="progress"
      role="status"
    >
      <strong>{{ states[latest.state] }}{{ running ? ' · ' + stages[latest.stage] : '' }}</strong>
      <p class="field-hint">
        {{ describe(latest) }}
      </p>
      <p v-if="latest.masterId">
        御主 {{ latest.masterId }} · {{ latest.updated ? '已保存登录快照' : '已保留同一时间或更新的快照' }}
      </p>
      <p v-if="latest.stage === 'history'">
        已查 {{ latest.checked }}/{{ latest.total }} 池 · 新增 {{ latest.inserted }} 抽 · 重复 {{ latest.duplicates }} 抽
        <br>已齐 {{ latest.complete }} 池跳过 · 范围外 {{ latest.skipped }} 池 · 查询后仍缺明细 {{ latest.incomplete }} 池
      </p>
      <p v-if="latest.failedPools.length">
        读取失败的卡池 {{ latest.failedPools.join('、') }}
      </p>
      <p
        v-if="latest.reason"
        class="warning"
      >
        {{ stages[latest.stage] }} · {{ reasons[latest.reason] }}
      </p>
      <p
        v-if="latest.incomplete"
        class="field-hint"
      >
        游戏返回的明细少于累计抽数。已保存现有记录，缺少的抽数不会自动补算。
      </p>
    </div>
    <details v-if="jobs.length > 1">
      <summary>查看此前任务</summary>
      <article
        v-for="job in jobs.slice(1)"
        :key="job.id"
      >
        <span class="field-hint">{{ describe(job) }}</span>
        <p>{{ states[job.state] }} · {{ stages[job.stage] }} · 已查 {{ job.checked }}/{{ job.total }} 池 · 新增 {{ job.inserted }} 抽 · 仍缺明细 {{ job.incomplete }} 池</p>
        <p v-if="job.reason">
          {{ reasons[job.reason] }}
        </p>
        <p v-if="job.failedPools.length">
          读取失败的卡池 {{ job.failedPools.join('、') }}
        </p>
      </article>
    </details>
    <NModal
      v-model:show="confirming"
      preset="card"
      title="确认登录 FGO 国服？"
      :style="{ width: 'min(430px, 94vw)' }"
    >
      <strong class="warning">正在游戏中的账号可能会被挤下线，请先结束战斗并退出游戏。</strong>
      <p>B 站 UID {{ selected?.mid }} · {{ server === 'android' ? '安卓 B 服' : 'iOS 国服' }}</p>
      <p>请确认该区服已有御主。登录可能触发每日奖励。按实际返回的御主 ID 合并快照，{{ pool ? '只查卡池 ' + pool : '查询近期卡池' }}。不会自动刷新。</p>
      <div class="actions">
        <NButton @click="confirming = false">
          取消
        </NButton>
        <NButton
          type="primary"
          @click="start"
        >
          确认登录并刷新
        </NButton>
      </div>
    </NModal>
  </section>
</template>

<style scoped>
.sync-form { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-end; margin-top: 18px; }
label { display: grid; gap: 6px; flex: 1 1 180px; min-width: 0; font-size: 14px; }
details { margin-top: 16px; font-size: 14px; }
summary, a { color: #326963; cursor: pointer; }
.advanced .n-input { max-width: 250px; }
.progress { background: #f6f8f6; border-radius: 10px; margin-top: 18px; padding: 14px 18px; }
.progress, article { font-size: 14px; line-height: 1.7; overflow-wrap: anywhere; }
article { padding: 12px 0; border-bottom: 1px solid #e4e9e4; }
.progress p, article p { margin: 4px 0; }
.warning { color: #98402f; }
.actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 22px; }
</style>
