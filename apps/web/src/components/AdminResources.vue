<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { NButton, NSwitch } from 'naive-ui';
import { DICTIONARY_RESOURCES, type DictionaryStatus, type DictionarySource } from '@gacha/contracts';
import AdminBanners from './AdminBanners.vue';
import AdminDataSources from './AdminDataSources.vue';
import AdminManualImport from './AdminManualImport.vue';
import AdminProxyPrompt from './AdminProxyPrompt.vue';
import { ApiError, adminSession, errorMessage, getDictionary, refreshDictionary, importDictionary } from '../auth.js';

const source = ref<DictionarySource>('github');
const dictionary = shallowRef<DictionaryStatus | null>(null), dictionaryBusy = ref(false), dictionaryError = ref(''), dictionaryNotice = ref('');
const dictionaryProxyPrompt = ref(false);
watch(source, () => { dictionaryProxyPrompt.value = false; dictionaryError.value = ''; dictionaryNotice.value = ''; });
let active = true, dictionaryEpoch = 0;
onUnmounted(() => { active = false; dictionaryEpoch++; });
watch(adminSession, (session) => { if (!session) { dictionaryEpoch++; dictionary.value = null; dictionaryBusy.value = false; dictionaryError.value = ''; dictionaryNotice.value = ''; dictionaryProxyPrompt.value = false; } });
async function loadDictionary(refresh = false, useProxy = false, sources?: string[]) {
  if (dictionaryBusy.value) return;
  const epoch = ++dictionaryEpoch; dictionaryBusy.value = true; dictionaryError.value = ''; dictionaryNotice.value = ''; dictionaryProxyPrompt.value = false;
  try {
    const result = await (sources ? importDictionary(sources) : refresh ? refreshDictionary(source.value, useProxy) : getDictionary());
    if (!active || epoch !== dictionaryEpoch || !adminSession.value) return;
    dictionary.value = result;
    if (refresh || sources) dictionaryNotice.value = `字典已保存，共 ${result.count} 个物品。新的查询、导入和刷新会立即使用，无需重启。`;
  } catch (cause) { if (active && epoch === dictionaryEpoch && adminSession.value) {
    dictionaryError.value = errorMessage(cause);
    dictionaryProxyPrompt.value = source.value === 'github' && refresh && !useProxy && !sources && cause instanceof ApiError && cause.code === 'DICTIONARY_REFRESH_FAILED';
  } }
  finally { if (active && epoch === dictionaryEpoch) dictionaryBusy.value = false; }
}
onMounted(() => { void loadDictionary(); });
</script>

<template>
  <AdminDataSources />
  <AdminBanners :dictionary-version="dictionary?.version" />
  <section class="surface dictionary-settings">
    <div class="list-heading">
      <h2>物品字典</h2>
      <div class="dictionary-actions">
        <div class="source-switch">
          <span :class="{ current: source === 'github' }">GitHub</span>
          <NSwitch
            v-model:value="source"
            checked-value="api"
            unchecked-value="github"
            aria-label="使用 API 代替 GitHub 刷新字典"
            :disabled="dictionaryBusy"
          />
          <span :class="{ current: source === 'api' }">API</span>
        </div>
        <NButton
          :loading="dictionaryBusy"
          :disabled="dictionaryBusy"
          @click="loadDictionary(true)"
        >
          刷新字典
        </NButton>
      </div>
    </div>
    <p class="muted">
      {{ source === 'github' ? '从 GitHub 仓库获取角色和武器数据，压缩包下载可能较慢。' : '直连 genshin-db API，数据更新可能晚于 GitHub。' }}
      更新后立即生效，失败时保留原字典。
    </p>
    <p
      v-if="dictionary"
      class="field-hint dictionary-info"
    >
      {{ dictionary.storage === 'database' ? '已保存的字典' : '随应用内置字典' }} · {{ dictionary.count }} 个物品<br>
      {{ dictionary.source }} · {{ dictionary.version }}<br>
      获取时间：{{ new Date(dictionary.updatedAt).toLocaleString() }}
    </p>
    <p
      v-if="dictionary?.cacheWarning"
      class="feedback"
    >
      保存的字典暂不可用，当前使用内置字典，可尝试刷新。
    </p>
    <p
      v-if="dictionaryError"
      class="feedback error"
      role="alert"
    >
      {{ dictionaryError }}
    </p>
    <AdminProxyPrompt
      v-if="dictionaryProxyPrompt"
      :disabled="dictionaryBusy"
      @confirm="loadDictionary(true, true)"
      @cancel="dictionaryProxyPrompt = false"
    />
    <AdminManualImport
      :resources="DICTIONARY_RESOURCES"
      :disabled="dictionaryBusy"
      :max-bytes="8 * 1024 * 1024"
      @submit="loadDictionary(false, false, $event)"
    >
      <p class="field-hint">
        在能联网的电脑打开以下四个链接，分别复制完整 JSON 数组，或下载四份 JSON 后在对应位置上传。四份数据齐全后一次导入，不需要手动合并文件。
      </p>
    </AdminManualImport>
    <p
      v-if="dictionaryNotice"
      class="feedback success"
      role="status"
    >
      {{ dictionaryNotice }}
    </p>
  </section>
</template>
<style scoped>
.dictionary-actions, .source-switch { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.source-switch { gap: 8px; color: #788477; font-size: 13px; }
.current { font-weight: 600; color: #315b43; }
</style>
