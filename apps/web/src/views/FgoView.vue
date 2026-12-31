<script setup lang="ts">
import { RouterLink } from 'vue-router';
import GameIcon from '../components/GameIcon.vue';
import type { GamePage } from '../games.js';

defineProps<{ page: GamePage }>();
const details: Record<string, string> = {
  records: '后续可按卡池查询召唤履历。登录 JSON 中的卡池次数会与逐抽记录分开显示。',
  analysis: '后续可按从者、概念礼装和召唤日期查看统计。',
  servants: '后续可查看御主持有的从者与养成进度。',
  accounts: '后续将支持 B 站扫码授权。在线刷新可能使游戏掉线，操作前会再次确认。',
};
</script>

<template>
  <section class="page-heading">
    <p class="eyebrow">
      Fate/Grand Order · 国服
    </p>
    <h1>{{ page.title }}</h1>
  </section>
  <section class="empty-archive fgo-preview">
    <GameIcon game="fgo" />
    <h2>{{ page.title }}暂未开放</h2>
    <p class="muted">
      {{ details[page.section] }}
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
.fgo-preview svg {
  width: 64px;
  height: 64px;
  margin-bottom: 24px;
}
</style>
