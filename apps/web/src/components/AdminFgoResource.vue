<script setup lang="ts">
import { onMounted, ref, shallowRef } from 'vue';
import { NButton } from 'naive-ui';
import { FGO_RESOURCES, type FgoResource, type FgoResourceStatus } from '@gacha/contracts';
import { adminSession, errorMessage, getFgoResource, refreshFgoResource, importFgoResource } from '../auth.js';
import AdminManualImport from './AdminManualImport.vue';

const props = defineProps<{ kind: FgoResource }>();
const isDictionary = props.kind === 'dictionary';
const status = shallowRef<FgoResourceStatus | null>(null);
const busy = ref(false), error = ref(''), notice = ref('');
async function load(action: 'status' | 'refresh' | 'import', sources?: string[]) {
  if (busy.value) return;
  const session = adminSession.value;
  busy.value = true; error.value = ''; notice.value = '';
  try {
    const result = await (sources ? importFgoResource(props.kind, sources)
      : action === 'refresh' ? refreshFgoResource(props.kind) : getFgoResource(props.kind));
    if (!session || session.csrfToken !== adminSession.value?.csrfToken) return;
    status.value = result;
    if (action !== 'status') notice.value = `已保存 ${result.count} 条资料，无需重启服务。`;
  } catch (cause) {
    if (session?.csrfToken === adminSession.value?.csrfToken) error.value = errorMessage(cause);
  } finally { busy.value = false; }
}
onMounted(() => { void load('status'); });
</script>

<template>
  <section class="surface dictionary-settings">
    <div class="list-heading">
      <h2>{{ isDictionary ? 'FGO 物品字典' : 'FGO 历史卡池' }}</h2>
      <NButton
        :loading="busy"
        :disabled="busy"
        @click="load('refresh')"
      >
        {{ isDictionary ? '刷新字典' : '刷新历史卡池' }}
      </NButton>
    </div>
    <p class="field-hint">
      {{ isDictionary ? '从 Atlas Academy 获取国服从者、概念礼装、强化素材和指令纹章。'
        : '从 Atlas Academy 获取国服卡池名称、开放时间和推荐从者 ID。早期卡池可能缺失，已保存的卡池会保留。' }}
    </p>
    <template v-if="status">
      <p
        v-if="status.updatedAt"
        class="field-hint dictionary-info"
      >
        <template v-if="isDictionary">
          从者 {{ status.servants }} · 概念礼装 {{ status.equips }} · 指令纹章 {{ status.commandCodes }} · 含素材共 {{ status.count }} 条
        </template>
        <template v-else>
          共 {{ status.count }} 个卡池 · {{ status.featuredPools }} 个有推荐从者信息
        </template>
        <br>{{ status.source === 'manual' ? '手动导入' : '在线刷新' }} · {{ status.version }} · {{ new Date(status.updatedAt).toLocaleString() }}
        <template v-if="status.retained">
          <br>其中 {{ status.retained }} 条沿用以前保存的资料。
        </template>
      </p>
      <p
        v-else
        class="field-hint dictionary-info"
      >
        {{ status.cacheWarning ? '已保存的数据无法读取，请重新刷新或导入。' : '尚未保存数据，请在线刷新或手动导入。' }}
      </p>
      <p
        v-if="status.updating"
        role="status"
        class="field-hint"
      >
        已有更新任务在运行，稍后重新打开页面可查看结果。
      </p>
    </template>
    <p
      v-if="error"
      class="feedback error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="feedback success"
      role="status"
    >
      {{ notice }}
    </p>
    <AdminManualImport
      :resources="FGO_RESOURCES[kind]"
      :disabled="busy"
      :max-bytes="8 * 1024 * 1024"
      @submit="load('import', $event)"
    >
      <p class="field-hint">
        服务器直连失败时，可在本机打开下方链接，粘贴完整的 JSON 数组或上传对应文件。每份不超过 8 MiB。
        {{ isDictionary ? '两份文件需一起提交。' : '' }}
      </p>
    </AdminManualImport>
  </section>
</template>
