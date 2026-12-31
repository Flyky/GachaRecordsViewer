<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { NButton, NModal, NSpin } from 'naive-ui';
import type { AdminUserDetail, AdminUserSummary } from '@gacha/contracts';
import { errorMessage, getAdminUser } from '../auth.js';
import { regionLabel } from '../profiles.js';

const props = defineProps<{ user: AdminUserSummary }>();
const emit = defineEmits<{ close: [] }>();
const detail = shallowRef<AdminUserDetail | null>(null), error = ref('');
const format = (value: string | null) => value ? new Date(value).toLocaleString() : '暂无记录';
const groups = computed(() => {
  if (!detail.value) return [];
  const { communityAccounts, profiles } = detail.value;
  return [...communityAccounts, null].map((accountId) => ({
    accountId, profiles: profiles.filter((profile) => profile.accountId === accountId),
  })).filter((group) => group.accountId || group.profiles.length);
});
async function load() {
  error.value = '';
  try { detail.value = await getAdminUser(props.user.id); }
  catch (cause) { error.value = errorMessage(cause); }
}
onMounted(load);
</script>

<template>
  <NModal
    show
    preset="card"
    :style="{ width: 'min(560px, 94vw)' }"
    @update:show="emit('close')"
  >
    <template #header>
      <span class="detail-title">账号详情 · {{ user.username }}</span>
    </template>
    <div
      v-if="detail"
      class="detail-body"
    >
      <dl>
        <dt>最近登录</dt><dd>{{ format(detail.lastLoginAt) }}</dd>
        <dt>最近原神刷新</dt><dd>{{ format(detail.lastRefreshAt) }}</dd>
        <dt>最近米游社签到</dt><dd>{{ format(detail.lastCheckinAt) }}</dd>
      </dl>
      <p class="field-hint">
        原神刷新包括祈愿同步和导入。签到只计算本应用实际签到成功的任务。
      </p>
      <h3>米游社账号 {{ detail.communityCount }} 个 · 原神档案 {{ detail.profiles.length }} 个</h3>
      <p
        v-if="!groups.length"
        class="muted"
      >
        暂无绑定账号或原神档案。
      </p>
      <section
        v-for="group in groups"
        :key="group.accountId ?? 'unbound'"
        class="account-group"
      >
        <strong>{{ group.accountId ? '米游社 ' + group.accountId : '未绑定米游社' }}</strong>
        <p
          v-if="!group.profiles.length"
          class="field-hint"
        >
          暂无原神档案
        </p>
        <div
          v-for="profile in group.profiles"
          :key="profile.uid + ':' + profile.region"
          class="profile-row"
        >
          <span>UID {{ profile.uid }} · {{ regionLabel(profile.region) }}</span>
          <b>{{ profile.recordCount.toLocaleString() }} 抽</b>
        </div>
      </section>
      <h3>FGO 国服 · 御主 {{ detail.fgoProfileCount }} 位</h3>
      <p class="field-hint">
        已保存 {{ detail.fgoAccountCount }} 份 B 站授权，含已过期授权。授权与御主档案分别统计。
      </p>
      <p
        v-if="!detail.fgoProfiles.length"
        class="muted"
      >
        暂无御主档案。
      </p>
      <section
        v-for="master in detail.fgoProfiles"
        :key="master.masterId"
        class="account-group"
      >
        <strong>{{ master.name }}<template v-if="master.level !== null"> · Lv.{{ master.level }}</template></strong>
        <div class="profile-row">
          <span>御主 ID {{ master.masterId }}</span>
          <b>已保存 {{ master.recordCount.toLocaleString() }} 抽</b>
        </div>
        <p class="field-hint">
          登录快照 {{ format(master.capturedAt) }}
        </p>
      </section>
    </div>
    <div v-else-if="error">
      <p
        class="feedback error"
        role="alert"
      >
        {{ error }}
      </p>
      <NButton @click="load">
        重试
      </NButton>
    </div>
    <NSpin v-else />
  </NModal>
</template>

<style scoped>
.detail-title { overflow-wrap: anywhere; }
.detail-body { max-height: 68dvh; overflow-y: auto; padding-right: 6px; overflow-wrap: anywhere; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; margin: 0; }
dt { color: #68786d; }
dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
h3 { margin: 22px 0 12px; font-size: 15px; }
.account-group { padding: 14px; margin-top: 10px; border-radius: 10px; background: #f5f7f3; }
.profile-row { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; padding-top: 8px; font-size: 13px; }
.profile-row b { color: #35694b; }
</style>
