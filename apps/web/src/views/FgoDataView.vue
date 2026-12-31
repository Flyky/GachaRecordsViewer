<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef } from 'vue';
import { NButton } from 'naive-ui';
import FgoSync from '../components/FgoSync.vue';
import { decodeFgoLogin, fgoLoginDocument, MAX_FGO_LOGIN_BYTES, type FgoImportResult } from '@gacha/contracts';
import { errorMessage, userRequest } from '../auth.js';
import { fgo, fgoFriendPools, refreshFgoProfiles } from '../profiles.js';

const profile = fgo.currentProfile;
const preview = shallowRef<ReturnType<typeof decodeFgoLogin> | null>(null);
const existing = computed(() => fgo.profiles.value.find(p => p.masterId === preview.value?.masterId));
const older = computed(() => !!existing.value?.capturedAt && !!preview.value && existing.value.capturedAt >= preview.value.capturedAt);
const busy = ref(''), message = ref(''), error = ref(''), exportError = ref('');
const localTime = (value: string) => new Date(value).toLocaleString();
let active = true;
onUnmounted(() => { active = false; preview.value = null; });

async function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0];
  input.value = '';
  if (!file || busy.value) return;
  preview.value = null; message.value = ''; error.value = '';
  if (file.size > MAX_FGO_LOGIN_BYTES) { error.value = '文件超过 32 MiB。'; return; }
  busy.value = 'read';
  try {
    const text = new globalThis.TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    if (active) preview.value = decodeFgoLogin(JSON.parse(text), id => fgoFriendPools.value.has(id));
  } catch (cause) {
    error.value = cause instanceof Error && cause.message === 'FGO_MASTER_MISMATCH'
      ? '文件包含多位御主的数据，请检查文件来源。' : '无法读取文件。请选择完整的国服登录响应 JSON，或本应用导出的登录 JSON。';
  } finally { busy.value = ''; }
}

async function save() {
  const data = preview.value;
  if (!data || busy.value) return;
  busy.value = 'save'; error.value = ''; exportError.value = '';
  try {
    const document = fgoLoginDocument({ source: 'file', cache: data.cache, capturedAt: data.capturedAt });
    const result = await userRequest<FgoImportResult>('/api/fgo/login/import', { document }, 90000);
    if (!active) return;
    preview.value = null;
    message.value = result.updated
      ? `已保存「${data.name}」的登录快照，新增 ${result.addedPools} 个卡池。`
      : result.addedPools ? `已补入 ${result.addedPools} 个历史卡池，保留较新的快照。` : '已有相同或较新的数据，无需重复导入。';
    await refreshFgoProfiles(result.id);
  } catch (cause) { error.value = errorMessage(cause); }
  finally { busy.value = ''; }
}

async function download() {
  const selected = profile.value;
  if (!selected?.capturedAt || busy.value) return;
  exportError.value = ''; busy.value = 'download';
  try {
    const data = await userRequest<unknown>(`/api/fgo/profiles/${encodeURIComponent(selected.id)}/login`, undefined, 90000);
    if (!active || selected.id !== profile.value?.id) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = `fgo-cn-login-${selected.masterId}-${Date.parse(selected.capturedAt)}.json`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (cause) { exportError.value = errorMessage(cause); }
  finally { busy.value = ''; }
}
</script>

<template>
  <section class="page-heading">
    <p class="eyebrow">
      Fate/Grand Order · 国服
    </p>
    <h1>数据管理</h1>
    <p class="muted">
      在线刷新需要单独确认。导入、导出登录 JSON 不会登录游戏。
    </p>
  </section>
  <div class="data-stack">
    <FgoSync />
    <section class="surface data-section">
      <div class="section-heading">
        <h2>导入登录 JSON</h2>
        <p class="muted">
          支持国服登录响应正文和本应用导出的登录 JSON。按御主 ID 合并，自动跳过友情池。登录数据包含卡池累计次数，无法还原逐抽结果。
        </p>
      </div>
      <div class="upload-area">
        <label
          class="file-label"
          for="fgo-file"
        >选择登录 JSON 文件</label>
        <input
          id="fgo-file"
          type="file"
          accept=".json,application/json"
          :disabled="!!busy"
          @change="chooseFile"
        >
        <p class="field-hint">
          最多 32 MiB。浏览器先移除登录凭证，确认后才上传筛选过的数据。
        </p>
      </div>
      <p
        v-if="busy === 'read'"
        class="field-hint"
        role="status"
      >
        正在读取文件…
      </p>
      <div
        v-if="preview"
        class="import-preview"
      >
        <h3>{{ preview.name }} <small>{{ existing ? '合并已有档案' : '新建御主档案' }}</small></h3>
        <dl class="fgo-info">
          <div><dt>御主 ID</dt><dd>{{ preview.masterId }}</dd></div>
          <div><dt>好友码</dt><dd>{{ preview.friendCode ?? '未知' }}</dd></div>
          <div><dt>登录时间</dt><dd>{{ localTime(preview.capturedAt) }}</dd></div>
          <div><dt>文件中的卡池</dt><dd>{{ preview.counts.size }} 个</dd></div>
        </dl>
        <p
          v-if="existing"
          class="field-hint"
        >
          {{ older ? '已有相同或较新的快照，只补齐缺少的卡池。' : '将更新御主资料和本次出现的卡池计数，其他卡池及逐抽记录保留。' }}
        </p>
        <div class="button-row">
          <NButton
            type="primary"
            :disabled="!!busy"
            :loading="busy === 'save'"
            @click="save"
          >
            确认导入
          </NButton>
          <NButton
            :disabled="!!busy"
            @click="preview = null; error = ''"
          >
            取消
          </NButton>
        </div>
      </div>
      <p
        v-if="message"
        class="feedback success"
        role="status"
      >
        {{ message }}
      </p>
      <p
        v-if="error"
        class="feedback error"
        role="alert"
      >
        {{ error }}
      </p>
    </section>
    <section class="surface data-section">
      <div class="section-heading">
        <h2>导出登录 JSON</h2>
        <p class="muted">
          下载当前御主最近一次登录快照，供 Chaldea 等工具分析。文件含好友码、从者和素材等个人数据，请妥善保管。完整历史和登录凭证不包含在内。
        </p>
      </div>
      <template v-if="profile?.capturedAt">
        <h3>{{ profile.name }} <small>御主 ID {{ profile.masterId }}</small></h3>
        <p class="field-hint">
          {{ profile.source === 'file' ? '文件导入' : '在线刷新' }} · {{ localTime(profile.capturedAt) }}
        </p>
        <NButton
          :disabled="!!busy"
          :loading="busy === 'download'"
          @click="download"
        >
          导出登录 JSON
        </NButton>
        <p class="field-hint">
          在 Chaldea 中使用抓包数据导入，如需选择服务器请选择国服。
        </p>
      </template>
      <p
        v-else
        class="field-hint"
      >
        暂无可导出的快照，请先手动刷新或导入登录 JSON。
      </p>
      <p
        v-if="exportError"
        class="feedback error"
        role="alert"
      >
        {{ exportError }}
      </p>
    </section>
  </div>
</template>

<style scoped>
.fgo-info { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; padding: 16px; background: #f6f8f6; border-radius: 9px; }
.fgo-info dt { font-size: 12px; color: #687c70; }
.fgo-info dd { font-size: 14px; margin: 4px 0 0; }
.fgo-info dd, h3 { overflow-wrap: anywhere; }
.button-row, .n-button { margin-top: 12px; }
.button-row .n-button { margin-top: 0; }
</style>
