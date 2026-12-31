<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { NButton, NModal, NPopconfirm } from 'naive-ui';
import type { FgoAccount, FgoQrSession, FgoQrStart } from '@gacha/contracts';
import { errorMessage, userRequest } from '../auth.js';
import { fgoOnline } from '../profiles.js';

const base = '/api/fgo/accounts';
const accounts = shallowRef<FgoAccount[]>([]), loaded = ref(false);
const busy = ref(''), error = ref(''), notice = ref('');
const open = ref(false), target = shallowRef<FgoAccount | null>(null);
const session = shallowRef<FgoQrSession | null>(null), image = ref(''), qrError = ref('');
const clock = ref(Date.now());
const seconds = computed(() => session.value ? Math.max(0, Math.ceil((Date.parse(session.value.expiresAt) - clock.value) / 1000)) : 0);
const time = (value: string) => new Date(value).toLocaleString();
const qrPath = (id: string) => base + '/qr/' + encodeURIComponent(id);
let active = true, epoch = 0, pollTimer: ReturnType<typeof setTimeout> | undefined, ticker: ReturnType<typeof globalThis.setInterval> | undefined;

async function load() {
  busy.value = 'list'; error.value = '';
  try {
    const data = await userRequest<{ accounts: FgoAccount[]; onlineEnabled: boolean }>(base);
    if (active) { accounts.value = data.accounts; fgoOnline.value = data.onlineEnabled; loaded.value = true; }
  } catch (cause) { error.value = errorMessage(cause); }
  finally { busy.value = ''; }
}
async function remove(account: FgoAccount) {
  if (busy.value) return;
  busy.value = 'remove'; error.value = ''; notice.value = '';
  try {
    await userRequest(base + '/' + encodeURIComponent(account.id) + '/remove', {});
    accounts.value = accounts.value.filter(item => item.id !== account.id);
    notice.value = '已删除本应用保存的授权，御主档案与召唤记录已保留。';
  } catch (cause) { error.value = errorMessage(cause); }
  finally { busy.value = ''; }
}
function cancel(id: string) {
  void userRequest(qrPath(id) + '/cancel', {}).catch(() => undefined);
}
function clear(cancelRemote = true) {
  epoch++; globalThis.clearTimeout(pollTimer); globalThis.clearInterval(ticker);
  if (cancelRemote && session.value && busy.value !== 'save') cancel(session.value.id);
  session.value = null; image.value = '';
}
function close() {
  if (busy.value === 'save') return;
  clear(); open.value = false; busy.value = '';
}
function begin(account: FgoAccount | null) {
  target.value = account; qrError.value = ''; notice.value = ''; error.value = ''; open.value = true;
}
function fail(message: string) {
  clear(); busy.value = ''; qrError.value = message;
}
async function poll(revision: number) {
  if (!session.value || epoch !== revision) return;
  try {
    const state = await userRequest<FgoQrSession>(qrPath(session.value.id) + '/poll', {});
    if (epoch !== revision) return;
    session.value = state;
    if (state.status === 'authorized') { image.value = ''; return; }
    if (state.status === 'expired' || state.status === 'cancelled') {
      fail(state.status === 'expired' ? '二维码已过期。' : '手机端已取消授权。'); return;
    }
    pollTimer = setTimeout(() => void poll(revision), 2200);
  } catch (cause) { if (epoch === revision) fail(errorMessage(cause)); }
}
async function generate() {
  if (busy.value || session.value) return;
  const revision = ++epoch;
  busy.value = 'generate'; qrError.value = '';
  try {
    const created = await userRequest<FgoQrStart>(base + '/qr', target.value ? { accountId: target.value.id } : {});
    if (epoch !== revision) { cancel(created.session.id); return; }
    session.value = created.session; image.value = created.image; clock.value = Date.now();
    ticker = globalThis.setInterval(() => {
      clock.value = Date.now();
      if (seconds.value === 0 && busy.value !== 'save') fail('授权会话已过期，请重新扫码。');
    }, 1000);
    pollTimer = setTimeout(() => void poll(revision), 2200);
  } catch (cause) { if (epoch === revision) qrError.value = errorMessage(cause); }
  finally { if (epoch === revision) busy.value = ''; }
}
async function save() {
  if (session.value?.status !== 'authorized' || busy.value) return;
  busy.value = 'save';
  try {
    const saved = await userRequest<FgoAccount>(qrPath(session.value.id) + '/save', {});
    if (!active) return;
    clear(false); open.value = false; busy.value = '';
    notice.value = `已保存 B 站 UID ${saved.mid} 的授权。`;
    await load();
  } catch (cause) { if (active) fail(errorMessage(cause)); }
}
onMounted(() => void load());
onUnmounted(() => { active = false; clear(); });
</script>

<template>
  <section class="page-heading">
    <p class="eyebrow">
      Fate/Grand Order · 国服
    </p>
    <h1>FGO 账号</h1>
    <p class="muted">
      管理 B 站账号授权。扫码和查看本页不会登录游戏。
    </p>
  </section>
  <section class="surface data-section">
    <div class="list-heading">
      <h2>已授权的 B 站账号</h2>
      <NButton
        v-if="fgoOnline"
        type="primary"
        :disabled="!!busy || !loaded"
        @click="begin(null)"
      >
        添加账号
      </NButton>
    </div>
    <p
      v-if="loaded && !fgoOnline"
      class="field-hint"
    >
      管理员已关闭 FGO 在线功能。仍可查看、解除已有授权和管理本地档案。
    </p>
    <p
      v-else-if="fgoOnline"
      class="field-hint"
    >
      B 站 UID 和御主 ID 分开管理。授权后可在 <RouterLink to="/fgo/data">
        数据管理
      </RouterLink> 中手动刷新。
    </p>
    <p
      v-if="error"
      class="feedback error"
      role="alert"
    >
      {{ error }} <NButton
        size="small"
        :disabled="!!busy"
        @click="load"
      >
        重新读取
      </NButton>
    </p>
    <p
      v-if="notice"
      class="feedback success"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="busy === 'list'"
      class="muted empty"
      role="status"
    >
      读取授权中…
    </p>
    <p
      v-else-if="loaded && !accounts.length"
      class="muted empty"
    >
      暂无授权账号。离线导入和导出登录 JSON 无需授权。
    </p>
    <article
      v-for="account in accounts"
      :key="account.id"
    >
      <div>
        <strong>B 站 UID {{ account.mid }}</strong>
        <span
          class="status-badge"
          :class="{ expired: account.expired }"
        >{{ account.expired ? '已过期' : '已保存' }}</span>
        <p class="field-hint">
          授权于 {{ time(account.authorizedAt) }}<br>{{ account.expiresAt ? '预计到期 ' + time(account.expiresAt) : 'B 站未返回有效期' }}
        </p>
      </div>
      <div class="button-row">
        <NButton
          v-if="fgoOnline"
          :disabled="!!busy"
          @click="begin(account)"
        >
          重新授权
        </NButton>
        <NPopconfirm
          positive-text="解除绑定"
          negative-text="取消"
          @positive-click="remove(account)"
        >
          <template #trigger>
            <NButton
              type="error"
              secondary
              :disabled="!!busy"
            >
              解除绑定
            </NButton>
          </template>
          确认删除 UID {{ account.mid }} 在本应用保存的凭证？御主档案和召唤记录会保留。此操作不会撤销 B 站端登录。
        </NPopconfirm>
      </div>
    </article>
  </section>
  <NModal
    :show="open"
    preset="card"
    :style="{ width: 'min(440px, 94vw)' }"
    :mask-closable="false"
    :closable="busy !== 'save'"
    :close-on-esc="busy !== 'save'"
    :title="target ? '重新授权 B 站账号' : 'B 站扫码授权'"
    @update:show="value => { if (!value) close(); }"
  >
    <p v-if="target">
      请使用 B 站 UID {{ target.mid }} 扫码。
    </p>
    <p>使用哔哩哔哩 App 扫码，手机端可能显示电视端登录。此授权具有 B 站账号权限，范围超出 FGO。仅在信任此服务器时继续。</p>
    <p class="field-hint">
      手机确认后，本应用会临时接收授权。核对 UID 并保存后，服务器将加密保留访问凭证，不保存网页登录 Cookie 或续期凭证。
    </p>
    <p
      v-if="qrError"
      class="feedback error"
      role="alert"
    >
      {{ qrError }}
    </p>
    <div
      v-if="session"
      class="qr"
      role="status"
    >
      <template v-if="session.status === 'authorized'">
        <strong>B 站 UID {{ session.mid }}</strong>
        <p>请确认这是你的账号，尚未保存。</p>
      </template>
      <template v-else>
        <img
          :src="image"
          alt="请使用哔哩哔哩 App 扫描授权二维码"
        >
        <p>{{ session.status === 'scanned' ? '已扫码，请在手机端确认' : '等待扫码' }}</p>
      </template>
      <span class="field-hint">剩余 {{ seconds }} 秒</span>
    </div>
    <div class="actions">
      <NButton
        :disabled="busy === 'save'"
        @click="close"
      >
        取消
      </NButton>
      <NButton
        v-if="!session"
        type="primary"
        :loading="busy === 'generate'"
        @click="generate"
      >
        生成二维码
      </NButton>
      <NButton
        v-else-if="session.status === 'authorized'"
        type="primary"
        :loading="busy === 'save'"
        @click="save"
      >
        保存授权
      </NButton>
    </div>
  </NModal>
</template>

<style scoped>
.list-heading, article, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; justify-content: space-between; }
article { padding: 20px 0; margin-top: 18px; border-top: 1px solid #e4e9e4; }
article:last-child { padding-bottom: 0; }
.status-badge { margin-left: 10px; }
.expired { color: #98402f; background: #fff1eb; border-color: #efdfdb; }
.empty { padding: 40px 0 20px; text-align: center; font-size: 14px; }
.actions { justify-content: flex-end; margin-top: 24px; }
.qr { text-align: center; margin-top: 22px; }
.qr img { display: block; margin: auto; width: min(264px, 100%); }
.qr strong { display: block; color: #326963; font-size: 18px; margin-bottom: 8px; }
</style>
