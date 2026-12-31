<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { NButton, NInput, NModal, NTag } from 'naive-ui';
import type { AdminUserSummary, LocalUser } from '@gacha/contracts';
import AdminUserDetail from './AdminUserDetail.vue';
import { adminSession, createUser, errorMessage, listUsers, resetPassword } from '../auth.js';

const busy = ref(false), username = ref(''), selected = ref<AdminUserSummary | null>(null);
const error = ref(''), success = ref(''), users = ref<AdminUserSummary[]>([]), target = ref<LocalUser | null>(null), showReset = ref(false);
const listError = ref(''), loadingUsers = ref(false);
async function loadUsers() {
  loadingUsers.value = true; listError.value = '';
  try { const result = await listUsers(); if (adminSession.value) users.value = result.users; } catch (cause) { listError.value = errorMessage(cause); }
  finally { loadingUsers.value = false; }
}
onMounted(() => { void loadUsers(); });
async function register() {
  if (busy.value) return;
  busy.value = true; error.value = ''; success.value = '';
  try {
    const result = await createUser(username.value.trim()); username.value = '';
    success.value = `账号「${result.user.username}」已创建，初始密码为 ${result.initialPassword}。请将账号和密码告知使用者。`; await loadUsers();
  } catch (cause) { error.value = errorMessage(cause); }
  finally { busy.value = false; }
}
function confirmReset(user: LocalUser) { target.value = user; showReset.value = true; }
async function reset() {
  if (!target.value || busy.value) return false;
  busy.value = true; error.value = ''; success.value = '';
  try {
    const result = await resetPassword(target.value.id); showReset.value = false; target.value = null;
    success.value = `账号「${result.user.username}」的密码已重置为 ${result.initialPassword}，旧登录已失效。`; await loadUsers();
  } catch (cause) { error.value = errorMessage(cause); showReset.value = false; }
  finally { busy.value = false; }
  return false;
}
</script>

<template>
  <p
    v-if="success"
    class="feedback success"
    role="status"
  >
    {{ success }}
  </p><p
    v-if="error"
    class="feedback error"
    role="alert"
  >
    {{ error }}
  </p>
  <div class="admin-grid">
    <section class="surface create-account">
      <h2>创建普通账号</h2><p class="muted">
        新账号使用初始密码登录。
      </p>
      <form
        class="stack-form"
        @submit.prevent="register"
      >
        <div class="field">
          <label for="new-username">账号名称</label><NInput
            v-model:value="username"
            :maxlength="32"
            :disabled="busy"
            placeholder="例如 traveler"
            :input-props="{ id: 'new-username', autocomplete: 'off', required: true }"
          /><p class="field-hint">
            3–32 位字母、数字、点、短横线或下划线，以字母或数字开头。
          </p>
        </div>
        <div class="initial-password">
          初始密码 <strong>12345678</strong>
        </div>
        <NButton
          type="primary"
          block
          attr-type="submit"
          :loading="busy"
          :disabled="busy"
        >
          创建账号
        </NButton>
      </form>
    </section>
    <section class="surface account-list">
      <div class="list-heading">
        <h2>账号列表 <small>{{ users.length }}</small></h2><NButton
          quaternary
          size="small"
          :loading="loadingUsers"
          :disabled="busy || loadingUsers"
          @click="loadUsers"
        >
          刷新列表
        </NButton>
      </div>
      <p class="muted">
        点击用户名查看原神与 FGO 档案、授权数量和最近活动。
      </p>
      <p
        v-if="listError"
        class="feedback error"
        role="alert"
      >
        {{ listError }}
      </p>
      <div
        v-if="!users.length && !loadingUsers && !listError"
        class="list-empty"
      >
        还没有普通账号，可以先创建一个。
      </div>
      <ul
        v-else
        class="users-list"
      >
        <li
          v-for="user in users"
          :key="user.id"
        >
          <div>
            <button
              type="button"
              class="user-link"
              aria-haspopup="dialog"
              @click="selected = user"
            >
              {{ user.username }}
            </button>
            <NTag
              size="small"
              :bordered="false"
              :type="user.isInitialPassword ? 'warning' : 'default'"
            >
              {{ user.isInitialPassword ? '初始密码' : '已修改密码' }}
            </NTag>
            <div class="user-meta">
              <span>米游社 {{ user.communityCount }} 个</span>
              <span>B 站授权 {{ user.fgoAccountCount }} 个</span>
              <span>FGO 御主 {{ user.fgoProfileCount }} 位</span>
              <span>最近登录 {{ user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : '暂无记录' }}</span>
            </div>
          </div><NButton
            size="small"
            :disabled="busy"
            :aria-label="`重置 ${user.username} 的密码`"
            @click="confirmReset(user)"
          >
            重置密码
          </NButton>
        </li>
      </ul>
    </section>
  </div>
  <NModal
    v-model:show="showReset"
    preset="dialog"
    title="确认重置密码"
    positive-text="确认重置"
    negative-text="取消"
    :loading="busy"
    :mask-closable="!busy"
    :closable="!busy"
    :close-on-esc="!busy"
    :negative-button-props="{ disabled: busy }"
    :positive-button-props="{ disabled: busy }"
    @positive-click="reset"
  >
    <p>将账号「{{ target?.username }}」的密码重置为 <strong>12345678</strong>。</p><p>该账号在所有设备上的旧登录都会失效。已保存的记录不受影响。</p>
  </NModal>
  <AdminUserDetail
    v-if="selected"
    :key="selected.id"
    :user="selected"
    @close="selected = null"
  />
</template>
<style scoped>
.user-link { background: none; border: 0; padding: 0; color: #35694b; font: inherit; font-weight: 600; cursor: pointer; overflow-wrap: anywhere; text-decoration: underline; text-underline-offset: 3px; }
.user-link:hover { color: #1b432d; }
.user-meta { display: flex; gap: 4px 16px; flex-wrap: wrap; font-size: 12px; color: #69796c; flex-basis: 100%; }
.feedback { margin-bottom: 14px; }
@media (max-width: 520px) {
  .create-account, .account-list { min-width: 0; padding: 18px; }
  .users-list li { align-items: flex-start; gap: 8px; }
  .users-list li > div { gap: 8px; }
}
</style>
