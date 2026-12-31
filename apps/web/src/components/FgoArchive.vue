<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import { NButton } from 'naive-ui';
import { decodeFgoArchive, decodeFgoHistory, MAX_FGO_ARCHIVE_BYTES, type FgoArchive,
  type FgoHistory, type FgoMergeResult, type FgoRecords } from '@gacha/contracts';
import { ApiError, errorMessage, userRequest } from '../auth.js';
import { downloadFgo, fgoCsv } from '../fgo-export.js';
import { fgo, fgoFriendPools, refreshFgoProfiles } from '../profiles.js';

type Preview = { name: string; file: string } & (
  { kind: 'backup'; data: FgoArchive; capturedAt: string } |
  { kind: 'history'; data: FgoHistory; id: string; unidentified: boolean });
const profile = fgo.currentProfile;
const preview = shallowRef<Preview>();
const existing = computed(() => fgo.profiles.value.find(p => p.masterId === preview.value?.data.masterId));
const busy = ref(''), message = ref(''), error = ref('');
const base = (id: string) => '/api/fgo/profiles/' + encodeURIComponent(id);
let epoch = 0;
function clear() { epoch++; preview.value = undefined; message.value = ''; error.value = ''; }
watch(() => profile.value?.id, clear, { flush: 'sync' });
onUnmounted(clear);

async function download(kind: 'backup' | 'csv') {
  const selected = profile.value;
  if (!selected || busy.value) return;
  const current = epoch;
  message.value = ''; error.value = ''; busy.value = kind;
  try {
    const path = base(selected.id), suffix = selected.masterId + '-' + Date.now();
    if (kind === 'backup') {
      const data = await userRequest<FgoArchive>(path + '/archive', undefined, 90000);
      if (current !== epoch) return;
      const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
      downloadFgo('fgo-cn-backup-' + suffix + '.json', file);
      if (file.size > MAX_FGO_ARCHIVE_BYTES) error.value = '已下载备份，但大小超过当前网页恢复上限 50 MiB。';
    } else {
      const records = await userRequest<FgoRecords>(path + '/records', undefined, 90000);
      if (current !== epoch) return;
      if (!records.draws.length) { error.value = '暂无逐抽履历，无法从卡池累计次数生成 CSV。'; return; }
      downloadFgo('fgo-cn-draws-' + suffix + '.csv',
        new Blob([fgoCsv(selected.masterId, records)], { type: 'text/csv;charset=utf-8' }));
    }
  } catch (cause) { if (current === epoch) error.value = errorMessage(cause); }
  finally { busy.value = ''; }
}

async function choose(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0];
  input.value = '';
  if (!file || busy.value) return;
  clear();
  const current = epoch;
  if (file.size > MAX_FGO_ARCHIVE_BYTES) { error.value = '文件超过 50 MiB。'; return; }
  busy.value = 'read';
  try {
    const bytes = await file.arrayBuffer();
    if (current !== epoch) return;
    const data = JSON.parse(new globalThis.TextDecoder('utf-8', { fatal: true }).decode(bytes));
    const friend = (id: string) => fgoFriendPools.value.has(id);
    let next: Preview;
    if (data?.format != null) {
      const result = decodeFgoArchive(data, friend);
      next = { kind: 'backup', name: result.name, file: file.name, data: result.archive, capturedAt: result.input.capturedAt };
    } else {
      const selected = profile.value;
      if (!selected) { error.value = '导入履历前请先导入登录 JSON 或恢复御主备份。'; return; }
      const { history, unidentified } = decodeFgoHistory(data, selected.masterId, friend);
      next = { kind: 'history', name: selected.name, file: file.name, id: selected.id, data: history, unidentified };
    }
    if (new Blob([JSON.stringify(next.data)]).size > MAX_FGO_ARCHIVE_BYTES) {
      error.value = '展开后的数据超过 50 MiB，请分批导入履历。'; return;
    }
    preview.value = next;
  } catch (cause) {
    const code = cause instanceof Error ? cause.message : '';
    error.value = ['FGO_MASTER_MISMATCH', 'FGO_DRAW_CONFLICT', 'FGO_INVALID_TIME'].includes(code)
      ? errorMessage(new ApiError(code)) : '未识别到有效备份或非友情池履历。请检查文件版本和内容，登录 JSON 请在下方单独导入。';
  } finally { busy.value = ''; }
}

async function save() {
  const pending = preview.value, current = epoch;
  if (!pending || busy.value) return;
  busy.value = 'save'; error.value = ''; message.value = '';
  try {
    const url = pending.kind === 'backup' ? '/api/fgo/archive/restore' : base(pending.id) + '/history/import';
    const result = await userRequest<FgoMergeResult>(url, { ...pending.data }, 90000);
    if (current !== epoch) return;
    preview.value = undefined;
    const info = pending.kind === 'backup'
      ? `${result.updated ? '已保存登录快照' : '保留已有快照'}，新增 ${result.addedPools} 个卡池，更新 ${result.updatedPools} 个卡池计数。` : '';
    await refreshFgoProfiles(result.id);
    if (profile.value?.id === result.id || current === epoch) {
      message.value = `「${pending.name}」${info}新增 ${result.inserted} 抽，跳过 ${result.duplicates} 条重复履历。`;
    }
  } catch (cause) { if (current === epoch) error.value = errorMessage(cause); }
  finally { busy.value = ''; }
}
</script>

<template>
  <section class="surface data-section">
    <div class="section-heading">
      <h2>御主备份与召唤履历</h2>
      <p class="muted">
        备份包含最近的登录快照、历史卡池计数和逐抽履历。文件含好友码等个人信息，请妥善保管。B 站授权需单独绑定。
      </p>
    </div>
    <template v-if="profile">
      <h3>{{ profile.name }} <small>御主 ID {{ profile.masterId }}</small></h3>
      <div class="button-row">
        <NButton
          type="primary"
          :loading="busy === 'backup'"
          :disabled="!!busy || !profile.capturedAt"
          @click="download('backup')"
        >
          下载御主备份
        </NButton>
        <NButton
          :loading="busy === 'csv'"
          :disabled="!!busy"
          @click="download('csv')"
        >
          导出履历 CSV
        </NButton>
      </div>
      <p class="field-hint">
        CSV 按北京时间每抽一行，仅用于表格分析。迁移档案请使用 JSON 备份。
      </p>
    </template>
    <div class="upload-area">
      <label
        class="file-label"
        for="fgo-archive"
      >恢复备份或导入召唤履历</label>
      <input
        id="fgo-archive"
        type="file"
        accept=".json,application/json"
        :disabled="!!busy"
        @change="choose"
      >
      <p class="field-hint">
        选择本应用备份或国服召唤履历 JSON（userGachaDrawHistory），最多 50 MiB。浏览器先筛选字段，确认后上传。自动跳过友情池。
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
      <h3>{{ preview.name }} <small>御主 ID {{ preview.data.masterId }}</small></h3>
      <p class="field-hint">
        {{ preview.file }} · {{ preview.data.draws.length }} 条逐抽履历
      </p>
      <template v-if="preview.kind === 'backup'">
        <p>{{ existing ? '合并已有档案' : '新建御主档案' }} · {{ preview.data.counts.length }} 个卡池计数 · 快照时间 {{ new Date(preview.capturedAt).toLocaleString() }}</p>
        <p class="field-hint">
          按备份中的御主 ID 恢复。快照和各卡池计数分别保留较新数据，逐抽履历去重合并。
        </p>
      </template>
      <template v-else>
        <p
          v-if="preview.unidentified"
          class="feedback error"
          role="alert"
        >
          部分履历没有御主 ID，无法核对归属。请确认所有记录均属于上方御主。
        </p>
        <p class="field-hint">
          只补入当前御主缺少的履历，不修改登录快照和卡池累计次数。
        </p>
      </template>
      <div class="button-row">
        <NButton
          type="primary"
          :disabled="!!busy"
          :loading="busy === 'save'"
          @click="save"
        >
          {{ preview.kind === 'backup' ? '确认恢复' : '确认导入履历' }}
        </NButton>
        <NButton
          :disabled="!!busy"
          @click="clear"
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
</template>

<style scoped>
.button-row, .upload-area { margin-top: 12px; }
h3, .field-hint { overflow-wrap: anywhere; }
</style>
