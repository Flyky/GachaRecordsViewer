<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { NButton, NModal, NPagination, NSelect, NTag } from 'naive-ui';
import type { CommunityHistoryResponse, CommunityHistoryTask, CommunityTaskFailure, CommunityTaskKind } from '@gacha/contracts';
import { userRequest } from '../auth.js';
import { capabilityLabel, communityError, displayTime } from '../community.js';
import { operationMessage } from '../operations.js';

const show = ref(false), loading = ref(false), copying = ref(false), error = ref(''), notice = ref(''), manualCopy = ref('');
const state = shallowRef<CommunityHistoryResponse | null>(null), kind = ref<CommunityTaskKind | null>(null), account = ref<string | null>(null), page = ref(1);
const kindLabels: Record<CommunityTaskKind, string> = { authorization: '账号授权', validation: '授权校验', checkin: '游戏签到', sync: '抽卡刷新' };
const kindOptions = Object.entries(kindLabels).map(([value, label]) => ({ value, label }));
const accountOptions = computed(() => state.value?.accounts.map((value) => ({ value: value.id, label: `米游社 ${value.accountId}` })) ?? []);
const statusLabels: Record<string, string> = { queued: '等待执行', running: '执行中', completed: '已完成', partial: '部分完成', failed: '失败', cancelled: '已取消',
  expired: '已过期', verification_required: '需要官方验证', interrupted: '已中断', signed: '签到成功', already_signed: '已签到', no_roles: '没有支持的游戏角色', pending: '等待处理', retrying: '重试中' };
const games = { hk4e_cn: '原神', hkrpg_cn: '星穹铁道', nap_cn: '绝区零' };
const poolLabels: Record<string, string> = { '100': '新手池', '200': '常驻池', '301': '角色活动池', '302': '武器池', '500': '集录祈愿' };
const stageLabels: Record<string, string> = { createQr: '生成二维码', queryQr: '读取扫码结果', exchange: '兑换凭证', verifyLtoken: '校验身份', roles: '读取角色',
  authkey: '生成祈愿授权', history: '读取抽卡记录', checkin: '签到请求', checkin_roles: '读取签到角色', credentials: '检查凭证', credential_input: '解析输入', saveAuthorization: '保存授权' };
function failureLabel(value: CommunityTaskFailure) {
  const message = value.code.startsWith('SERVER_') ? '服务停止或重启，任务已中断，未自动重试。'
    : /^(MIYOUSHE_|QR_|COMMUNITY_|CREDENTIAL|STOKEN_|PROFILE_|INVALID_CREDENTIAL_INPUT)/.test(value.code) ? communityError(value.code) : operationMessage(value.code);
  return `${message}（${value.code}${value.stage ? ` · ${stageLabels[value.stage] ?? '处理任务'}` : ''}${value.upstreamCode === undefined ? '' : ` · 上游 ${value.upstreamCode}`}）`;
}
function summary(task: CommunityHistoryTask) {
  if (task.kind === 'checkin') return `成功 ${task.counts.signed ?? 0} · 已签到 ${task.counts.alreadySigned ?? 0} · 未完成 ${task.counts.failed ?? 0}`;
  if (task.kind === 'sync') return `读取 ${task.counts.fetched ?? 0} · 新增 ${task.counts.inserted ?? 0} · 重复 ${task.counts.duplicates ?? 0} · 补全 ${task.counts.enriched ?? 0}`;
  return task.source === 'qr' ? 'App 扫码授权' : task.kind === 'authorization' ? '手动导入凭证' : '重新校验已保存授权';
}
let alive = true, epoch = 0, dialogEpoch = 0, timer: ReturnType<typeof setTimeout> | undefined;
function stop() { if (timer) globalThis.clearTimeout(timer); timer = undefined; }
function schedule() {
  stop();
  if (alive && show.value && state.value?.active.length && !document.hidden) timer = setTimeout(() => { void load(); }, 5000);
}
async function load() {
  if (!show.value) return;
  const current = ++epoch; stop(); loading.value = true; error.value = '';
  const query = new globalThis.URLSearchParams({ page: String(page.value) });
  if (kind.value) query.set('kind', kind.value);
  if (account.value) query.set('account', account.value);
  try {
    const result = await userRequest<CommunityHistoryResponse>(`/api/community/history?${query}`);
    if (!alive || !show.value || current !== epoch) return;
    state.value = result; page.value = result.page;
  } catch (cause) { if (alive && show.value && current === epoch) error.value = communityError(cause); }
  finally { if (alive && current === epoch) { loading.value = false; schedule(); } }
}
async function copyDiagnostic() {
  if (copying.value || !show.value) return;
  copying.value = true; notice.value = ''; manualCopy.value = ''; const current = dialogEpoch;
  try {
    const value = await userRequest<unknown>('/api/community/diagnostics');
    if (!alive || !show.value || current !== dialogEpoch) return;
    const text = JSON.stringify(value, null, 2);
    try {
      if (!globalThis.navigator.clipboard?.writeText) throw new Error();
      await globalThis.navigator.clipboard.writeText(text);
      if (alive && show.value && current === dialogEpoch) notice.value = '诊断信息已复制：不含凭证，账号与 UID 已遮挡。';
    } catch { if (alive && show.value && current === dialogEpoch) { manualCopy.value = text; notice.value = '浏览器未允许自动复制，请手动复制下方诊断信息。'; } }
  } catch (cause) { if (alive && show.value && current === dialogEpoch) error.value = communityError(cause); }
  finally { if (alive) copying.value = false; }
}
watch(show, (value) => {
  epoch++; dialogEpoch++; stop(); loading.value = false; error.value = ''; notice.value = ''; manualCopy.value = '';
  if (value) { page.value = 1; void load(); } else state.value = null;
});
watch([kind, account], () => { page.value = 1; if (show.value) void load(); });
const visible = () => { if (!document.hidden && show.value) void load(); else stop(); };
document.addEventListener('visibilitychange', visible);
onUnmounted(() => { alive = false; epoch++; stop(); state.value = null; manualCopy.value = ''; document.removeEventListener('visibilitychange', visible); });
</script>

<template>
  <NButton
    size="small"
    quaternary
    @click="show = true"
  >
    状态与历史
  </NButton>
  <NModal
    v-model:show="show"
    preset="card"
    title="米游社状态与任务历史"
    class="community-history-modal"
    :style="{ width: 'min(940px, calc(100vw - 24px))' }"
  >
    <div class="history-body">
      <p class="muted">
        显示已保存的授权状态和最近任务。刷新显示只读取本应用数据，不会请求米游社或重新执行任务。
      </p>
      <div class="button-row">
        <NButton
          size="small"
          :loading="loading"
          :disabled="loading"
          @click="load"
        >
          刷新显示
        </NButton>
        <NButton
          size="small"
          :loading="copying"
          :disabled="copying"
          @click="copyDiagnostic"
        >
          复制诊断信息
        </NButton>
        <span
          v-if="state"
          class="field-hint"
        >更新于 {{ displayTime(state.generatedAt) }}</span>
      </div>
      <p
        v-if="error"
        class="feedback error"
        role="alert"
      >
        {{ error }}
      </p>
      <p
        v-if="notice"
        class="feedback"
        role="status"
      >
        {{ notice }}
      </p>
      <textarea
        v-if="manualCopy"
        :value="manualCopy"
        readonly
        rows="4"
        class="history-diagnostic"
        aria-label="可手动复制的诊断信息"
        @focus="($event.target as HTMLTextAreaElement).select()"
      />
      <template v-if="state">
        <p
          v-if="state.storageWarning"
          class="feedback error"
        >
          部分任务历史未能保存，列表可能不完整。请检查数据库可写性；任务本身的结果请以对应功能页面为准。
        </p>
        <h3>账号状态</h3>
        <p
          v-if="!state.accounts.length"
          class="muted"
        >
          尚未添加米游社账号，已有任务历史仍可查看。
        </p>
        <div class="history-accounts">
          <article
            v-for="linked in state.accounts"
            :key="linked.id"
            class="history-account"
          >
            <div class="list-heading">
              <strong>米游社 {{ linked.accountId }}</strong><span class="status-badge">{{ capabilityLabel(linked.capabilities.identity) }}</span>
            </div>
            <p>角色：{{ capabilityLabel(linked.capabilities.roles) }} · 祈愿：{{ capabilityLabel(linked.capabilities.wish) }}</p>
            <p class="field-hint">
              最近校验 {{ displayTime(linked.capabilities.lastValidation.checkedAt) }} · {{ capabilityLabel(linked.capabilities.lastValidation) }}
            </p>
            <p class="field-hint">
              最近授权／校验成功 {{ displayTime(state.latest.find(item => item.communityAccountId === linked.id)?.authorization ?? null) }}<br>最近抽卡刷新成功 {{ displayTime(state.latest.find(item => item.communityAccountId === linked.id)?.sync ?? null) }}<br>最近签到成功 {{ displayTime(state.latest.find(item => item.communityAccountId === linked.id)?.checkin ?? null) }}
            </p>
          </article>
        </div>
        <h3>任务历史</h3>
        <div class="history-filters">
          <NSelect
            v-model:value="kind"
            :options="kindOptions"
            clearable
            placeholder="全部任务类型"
            aria-label="任务类型"
          />
          <NSelect
            v-model:value="account"
            :options="accountOptions"
            clearable
            placeholder="全部米游社账号"
            aria-label="筛选米游社账号"
          />
        </div>
        <p class="field-hint">
          最多显示最近 100 项任务，重启后保留。授权与签到从本轮升级后开始记录；已有抽卡刷新历史可直接查看。签到任务包含全部账号，展开可查看逐角色结果。
        </p>
        <p
          v-if="!state.total"
          class="muted"
        >
          当前条件下暂无任务。
        </p>
        <div class="history-tasks">
          <article
            v-for="task in state.tasks"
            :key="task.id"
            class="history-task"
          >
            <div class="list-heading">
              <strong>{{ kindLabels[task.kind] }}{{ task.source === 'automatic' ? ' · 自动' : '' }}</strong><NTag
                size="small"
                :bordered="false"
                :type="task.status === 'completed' ? 'success' : ['queued', 'running'].includes(task.status) ? 'info' : 'warning'"
              >
                {{ statusLabels[task.status] ?? task.status }}
              </NTag>
            </div>
            <p v-if="task.accountId || task.uid">
              {{ task.accountId ? `米游社 ${task.accountId}` : '' }}{{ task.uid ? ` · UID ${task.uid}` : '' }}
            </p>
            <p class="field-hint">
              开始 {{ displayTime(task.createdAt) }}<br>结束 {{ displayTime(task.finishedAt) }}
            </p>
            <p>{{ summary(task) }}</p>
            <p
              v-if="task.failure"
              class="feedback error"
            >
              {{ failureLabel(task.failure) }}
            </p>
            <details
              v-if="task.details.length"
              :key="`${task.id}-details`"
            >
              <summary>查看明细（{{ task.details.length }} 项）</summary>
              <div class="history-details">
                <div
                  v-for="(row, index) in task.details"
                  :key="index"
                  class="history-detail"
                >
                  <p>{{ row.game ? games[row.game] : row.pool ? poolLabels[row.pool] : '米游社账号' }} · {{ statusLabels[row.status] ?? row.status }}</p>
                  <p
                    v-if="row.accountId || row.uid"
                    class="field-hint"
                  >
                    {{ row.accountId ? `米游社 ${row.accountId}` : '' }}{{ row.uid ? ` · UID ${row.uid}` : '' }}
                  </p>
                  <p
                    v-if="row.failure"
                    class="feedback error"
                  >
                    {{ failureLabel(row.failure) }}
                  </p>
                </div>
              </div>
            </details>
          </article>
        </div>
        <NPagination
          v-if="state.total > state.pageSize"
          :page="state.page"
          :page-size="state.pageSize"
          :item-count="state.total"
          :page-slot="5"
          @update:page="value => { page = value; void load(); }"
        />
      </template>
    </div>
  </NModal>
</template>

<style scoped>
.history-body { max-height: 75dvh; overflow-y: auto; overflow-x: hidden; padding-right: 4px; }
.history-body h3 { margin: 22px 0 12px; }
.history-accounts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); gap: 12px; }
.history-account, .history-task { padding: 14px; border: 1px solid var(--border, #deded9); border-radius: 10px; min-width: 0; overflow-wrap: anywhere; }
.history-account p, .history-task p { margin: 8px 0; }
.history-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.history-tasks { display: grid; gap: 12px; margin: 14px 0; }
.history-task summary { cursor: pointer; text-decoration: underline; }
.history-details { max-height: 280px; overflow-y: auto; margin-top: 10px; }
.history-detail { border-top: 1px solid var(--border, #deded9); padding: 6px 0; }
.history-diagnostic { width: 100%; box-sizing: border-box; resize: vertical; }
@media (max-width: 520px) { .history-filters { grid-template-columns: 1fr; } }
</style>
