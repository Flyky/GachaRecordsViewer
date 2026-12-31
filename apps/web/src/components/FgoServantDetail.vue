<script setup lang="ts">
import { computed, ref } from 'vue';
import { NModal, NSelect } from 'naive-ui';
import type { FgoServant } from '@gacha/contracts';
import { cnTime } from '../fgoRecords.js';
import { classLabel, numberLabel, ownership, ownershipLabels, stat } from '../fgoServants.js';

const props = defineProps<{ entry: FgoServant; initial: number }>();
defineEmits<{ close: [] }>();
const index = ref(props.initial);
const copy = computed(() => props.entry.copies[index.value]);
const choices = computed(() => props.entry.copies.map((card, value) => ({ value,
  label: '第 ' + (value + 1) + ' 张 · ' + (card.storage ? '保管室' : '背包') + ' · Lv.' + stat(card.level)
    + ' · 宝具 ' + stat(card.np) + (card.grand ? ' · 冠位' : ''),
})));
</script>

<template>
  <NModal
    :show="true"
    preset="card"
    :style="{ width: 'min(580px, 94vw)' }"
    :title="entry.name"
    :bordered="false"
    @update:show="value => { if (!value) $emit('close'); }"
  >
    <div class="body">
      <p class="identity">
        {{ numberLabel(entry.no) }} · {{ classLabel(entry.className) }} · {{ entry.rarity }} 星 · {{ ownershipLabels[ownership(entry)] }}
      </p>
      <p class="ids">
        从者 ID {{ entry.ids.join('、') }}
      </p>
      <template v-if="entry.obtained">
        <h3>图鉴记录</h3>
        <dl class="data">
          <div><dt>羁绊等级</dt><dd>{{ stat(entry.bond) }}</dd></div>
          <div><dt>羁绊点数</dt><dd>{{ stat(entry.bondPoints) }}</dd></div>
          <div><dt>从者硬币</dt><dd>{{ stat(entry.coins) }}</dd></div>
          <div><dt>历史最高等级</dt><dd>{{ stat(entry.highestLevel) }}</dd></div>
          <div><dt>灵衣记录</dt><dd>{{ stat(entry.costumes) }}</dd></div>
          <div><dt>当前持有</dt><dd>{{ entry.copies.length }} 张</dd></div>
        </dl>
        <p
          v-if="entry.firstObtained"
          class="field-hint"
        >
          首次获得于 {{ cnTime(entry.firstObtained) }}（北京时间）
        </p>
      </template>
      <template v-if="copy">
        <h3>卡片养成</h3>
        <NSelect
          v-if="choices.length > 1"
          v-model:value="index"
          :options="choices"
          aria-label="选择持有的卡片"
        />
        <p class="location">
          {{ copy.storage ? '保管室' : '背包' }}
          <span v-if="copy.grand">冠位</span>
          <span v-if="copy.locked !== null">{{ copy.locked ? '已锁定' : '未锁定' }}</span>
        </p>
        <dl class="data">
          <div><dt>等级</dt><dd>{{ stat(copy.level) }}</dd></div>
          <div><dt>灵基再临</dt><dd>{{ stat(copy.ascension) }}</dd></div>
          <div><dt>宝具等级</dt><dd>{{ stat(copy.np) }}</dd></div>
          <div><dt>HP</dt><dd>{{ stat(copy.hp) }}</dd></div>
          <div><dt>ATK</dt><dd>{{ stat(copy.atk) }}</dd></div>
        </dl>
        <h3>技能等级</h3>
        <div class="skills">
          <div
            v-for="(value, i) in copy.skills"
            :key="i"
            :class="{ max: value === 10 }"
          >
            <span>技能 {{ i + 1 }}</span><b>{{ stat(value) }}</b>
          </div>
        </div>
        <h3>追加技能</h3>
        <div class="skills">
          <div
            v-for="(skill, i) in copy.append"
            :key="i"
            :class="{ max: skill.level === 10 }"
          >
            <span>追加 {{ i + 1 }}</span><b>{{ skill.level ?? (skill.unlocked ? '已开' : '—') }}</b>
          </div>
        </div>
        <p class="field-hint">
          “已开”表示已解锁但快照未提供等级。“—”表示没有对应记录。
        </p>
      </template>
      <p
        v-else
        class="empty"
      >
        {{ entry.obtained ? '快照中没有该从者的持有卡片，仅显示历史图鉴信息。' : '当前快照中未发现该从者的获得记录。' }}
      </p>
    </div>
  </NModal>
</template>

<style scoped>
.body { max-height: 70vh; max-height: 70dvh; overflow-y: auto; padding-right: 5px; overflow-wrap: anywhere; }
.identity { color: #305c80; font-weight: 600; }
.ids, dt, .skills span { font-size: 12px; color: #677e7a; }
.ids { margin-top: 5px; }
h3 { font-size: 14px; margin: 20px 0 10px; }
.data { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; background: #f4f7fa; border-radius: 9px; padding: 14px; }
dd { margin: 3px 0 0; font-size: 18px; color: #294e71; font-weight: 600; font-variant-numeric: tabular-nums; }
.location { display: flex; align-items: center; gap: 10px; color: #526e79; margin: 10px 0; font-size: 13px; }
.location span { color: #89601f; padding: 2px 7px; background: #fff5de; border-radius: 5px; font-size: 12px; }
.skills { display: flex; gap: 7px; }
.skills > div { flex: 1; border-radius: 8px; text-align: center; background: #f3f7f6; padding: 8px 0; color: #326963; }
.skills .max { background: #fff6e3; color: #986610; }
.skills b { display: block; font-size: 16px; margin-top: 4px; }
.field-hint { margin-top: 10px; }
.empty { margin: 20px 0 6px; color: #677e7a; }
@media (max-width: 410px) {
  .data { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .skills { gap: 4px; }
  .skills span { font-size: 11px; }
}
</style>
