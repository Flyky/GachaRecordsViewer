<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { NButton, NSwitch } from 'naive-ui';
import type { FeatureSettings } from '@gacha/contracts';
import { adminSession, errorMessage, getAdminFeatures, setAdminFeature } from '../auth.js';

const features = [
  { key: 'genshinTopup', path: 'genshin-topup', name: '原神充值',
    hint: '关闭后隐藏米游社功能页的充值卡片，禁止加载商品、核对信息和新下单。已创建的官方订单不受影响。' },
  { key: 'fgoOnline', path: 'fgo-online', name: 'FGO 在线功能',
    hint: '控制 B 站扫码授权和手动刷新。关闭后已开始的刷新可继续完成。用户仍可解绑、查看本地档案、导入和导出文件。' },
] as const;
const settings = shallowRef<FeatureSettings | null>(null), busy = ref(''), error = ref(''), notice = ref('');
let active = true;
onUnmounted(() => { active = false; });
async function load(feature?: typeof features[number]) {
  if (busy.value) return;
  const session = adminSession.value;
  busy.value = feature?.key ?? 'read'; error.value = ''; notice.value = '';
  try {
    const result = feature && settings.value ? await setAdminFeature(feature.path, !settings.value[feature.key]) : await getAdminFeatures();
    if (!active || !session || session.csrfToken !== adminSession.value?.csrfToken) return;
    settings.value = result;
    if (feature) notice.value = feature.name + (result[feature.key] ? '已开启' : '已关闭') + '，用户刷新页面后可看到变化。';
  } catch (cause) { if (active && session?.csrfToken === adminSession.value?.csrfToken) error.value = errorMessage(cause); }
  finally { if (active) busy.value = ''; }
}
onMounted(() => { void load(); });
</script>

<template>
  <section class="surface dictionary-settings">
    <NButton
      v-if="!settings"
      :loading="!!busy"
      :disabled="!!busy"
      @click="load()"
    >
      读取功能设置
    </NButton>
    <template v-else>
      <div
        v-for="feature in features"
        :key="feature.key"
        class="feature"
      >
        <div class="list-heading">
          <h2>{{ feature.name }}</h2>
          <NSwitch
            :value="settings[feature.key]"
            :loading="busy === feature.key"
            :disabled="!!busy"
            :aria-label="feature.name"
            @update:value="load(feature)"
          >
            <template #checked>
              已开启
            </template>
            <template #unchecked>
              已关闭
            </template>
          </NSwitch>
        </div>
        <p class="field-hint">
          {{ feature.hint }}
        </p>
      </div>
      <p class="field-hint">
        设置重启后保留。<span v-if="settings.updatedAt">最近修改于 {{ new Date(settings.updatedAt).toLocaleString() }}</span>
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
  </section>
</template>

<style scoped>
.feature + .feature { margin-top: 20px; padding-top: 20px; border-top: 1px solid #e3eae4; }
</style>
