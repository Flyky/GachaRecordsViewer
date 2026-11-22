<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { NButton, NTag } from 'naive-ui';
import type { CheckinJob, FeatureSettings } from '@gacha/contracts';
import { operationLabel, operationMessage, useOperation } from '../operations.js';
import GenshinTopup from '../components/GenshinTopup.vue';
import AutoCheckin from '../components/AutoCheckin.vue';
import CommunityHistory from '../components/CommunityHistory.vue';
import { userRequest } from '../auth.js';
const topupEnabled = ref(false), featureError = ref('');
let active = true, featureEpoch = 0;
async function loadFeatures() {
  const epoch = ++featureEpoch;
  try {
    const result = await userRequest<FeatureSettings>('/api/features');
    if (active && epoch === featureEpoch) { topupEnabled.value = result.genshinTopup; featureError.value = ''; }
  } catch { if (active && epoch === featureEpoch) { topupEnabled.value = false; featureError.value = '暂时无法读取功能设置，充值卡片未显示。请刷新页面重试。'; } }
}
const onVisible = () => { if (globalThis.document.visibilityState === 'visible') void loadFeatures(); };
onMounted(() => { void loadFeatures(); globalThis.document.addEventListener('visibilitychange', onVisible); });
onUnmounted(() => { active = false; featureEpoch++; globalThis.document.removeEventListener('visibilitychange', onVisible); });
const { job, busy, loading, error, running, load, start, cancel } = useOperation<CheckinJob>('/api/community/checkin');
const games = { hk4e_cn: '原神', hkrpg_cn: '星穹铁道', nap_cn: '绝区零' };
const resultLabel = (status: string) => ({ pending: '等待处理', signed: '签到成功', already_signed: '今日已签到', no_roles: '未绑定支持的游戏', failed: '未完成', verification_required: '需要安全验证' } as Record<string, string>)[status] ?? status;
</script>
<template>
  <section class="page-heading">
    <p class="eyebrow">
      MIYOUSHE UTILITIES
    </p><h1>米游社功能</h1><p class="muted">
      统一处理已添加的米游社账号，不受侧边栏当前游戏档案限制。
    </p>
  </section>
  <div class="button-row">
    <CommunityHistory />
  </div>
  <section class="surface account-form">
    <h2>游戏每日签到</h2><p class="muted">
      一键检查所有已添加米游社账号下的国服原神、星穹铁道、绝区零角色，未签到的逐个签到；官服和渠道服分别处理。
    </p>
    <p class="field-hint">
      需要 Cookie Token 或能换取它的 SToken。首次绑定和安全验证需先在米游社 App 手动处理；自动签到默认关闭，可在下方开启。
    </p>
    <div class="button-row">
      <NButton
        type="primary"
        :loading="busy"
        :disabled="busy || loading || running"
        @click="start({})"
      >
        一键签到全部账号
      </NButton><NButton
        :disabled="busy || loading"
        :loading="loading"
        @click="load"
      >
        刷新状态
      </NButton><NButton
        v-if="running"
        :disabled="busy"
        @click="cancel"
      >
        取消任务
      </NButton>
    </div>
    <p
      v-if="error"
      class="feedback error"
      role="alert"
    >
      {{ error }}
    </p>
    <div
      v-if="job"
      class="sync-result"
      aria-live="polite"
    >
      <h3>{{ operationLabel(job.status) }} · 已处理 {{ job.accountsCompleted }} / {{ job.accountsTotal }} 个米游社账号</h3><p
        v-if="job.code"
        class="feedback"
      >
        {{ operationMessage(job.code) }}
      </p>
      <div class="sync-pool-results">
        <article
          v-for="(result, index) in job.results"
          :key="`${job.id}:${index}`"
          class="sync-pool-result"
        >
          <div class="list-heading">
            <strong>{{ result.game ? games[result.game] : '米游社账号' }}</strong><NTag
              size="small"
              :bordered="false"
              :type="['signed', 'already_signed'].includes(result.status) ? 'success' : result.status === 'pending' || result.status === 'no_roles' ? 'default' : 'warning'"
            >
              {{ resultLabel(result.status) }}
            </NTag>
          </div>
          <p>米游社 {{ result.accountId }}</p><p v-if="result.uid">
            {{ result.nickname || '游戏角色' }} · UID {{ result.uid }}<br>{{ result.region }}
          </p><p
            v-if="result.code"
            class="field-hint"
          >
            {{ operationMessage(result.code) }}
          </p>
        </article>
      </div>
      <p
        v-if="running"
        class="field-hint"
      >
        正在逐个处理，可离开页面后回来查看；取消不会撤销已完成的签到。
      </p>
    </div>
    <p class="data-footnote">
      手动任务详情在服务重启后不保留。自动签到设置、执行计划和最近结果摘要会保留；重复执行会先检查官方签到状态。
    </p>
    <AutoCheckin />
  </section>
  <p
    v-if="featureError"
    class="field-hint"
  >
    {{ featureError }}
  </p>
  <GenshinTopup
    v-if="topupEnabled"
    @disabled="topupEnabled = false"
  />
</template>
