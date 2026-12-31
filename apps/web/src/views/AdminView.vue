<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { NButton, NInput, NSpin, NTabPane, NTabs } from 'naive-ui';
import { APP_VERSION } from '@gacha/contracts';
import BrandMark from '../components/BrandMark.vue';
import AdminFgoResource from '../components/AdminFgoResource.vue';
import AdminResources from '../components/AdminResources.vue';
import AdminUsers from '../components/AdminUsers.vue';
import AdminFeatures from '../components/AdminFeatures.vue';
import { adminSession, errorMessage, loginAdmin, logout, refreshAdmin } from '../auth.js';

const checking = ref(true), busy = ref(false), password = ref(''), error = ref('');
onMounted(async () => {
  try { await refreshAdmin(); } catch (cause) { error.value = errorMessage(cause); }
  finally { checking.value = false; }
});
async function signIn() {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await loginAdmin(password.value); password.value = ''; } catch (cause) { error.value = errorMessage(cause); password.value = ''; }
  finally { busy.value = false; }
}
async function signOut() {
  busy.value = true; error.value = '';
  try { await logout('admin'); } catch (cause) { error.value = errorMessage(cause); }
  finally { busy.value = false; }
}
</script>

<template>
  <div class="admin-page">
    <header class="admin-header">
      <BrandMark /><span class="admin-label">管理页面</span><NButton
        v-if="adminSession"
        quaternary
        :loading="busy"
        :disabled="busy"
        @click="signOut"
      >
        退出管理
      </NButton>
    </header>
    <main
      v-if="checking"
      class="admin-loading"
    >
      <NSpin size="large" /><p>正在检查登录状态…</p>
    </main>
    <main
      v-else-if="!adminSession"
      class="admin-login surface"
    >
      <p class="eyebrow">
        ADMINISTRATOR
      </p><h1>管理员登录</h1><p class="muted">
        登录后可管理公共资源、普通账号和应用功能。
      </p>
      <form
        class="stack-form"
        @submit.prevent="signIn"
      >
        <div class="field">
          <label for="admin-username">管理员账号</label><NInput
            value="admin"
            readonly
            :input-props="{ id: 'admin-username', autocomplete: 'username' }"
          />
        </div>
        <div class="field">
          <label for="admin-password">管理员密码</label><NInput
            v-model:value="password"
            type="password"
            show-password-on="click"
            :maxlength="1024"
            :disabled="busy"
            :input-props="{ id: 'admin-password', autocomplete: 'current-password', required: true }"
          />
        </div>
        <p
          v-if="error"
          class="feedback error"
          role="alert"
        >
          {{ error }}
        </p>
        <NButton
          type="primary"
          block
          attr-type="submit"
          :loading="busy"
          :disabled="busy"
        >
          登录管理
        </NButton>
      </form>
    </main>
    <main
      v-else
      class="admin-content"
    >
      <section class="page-heading">
        <p class="eyebrow">
          ADMINISTRATION · v{{ APP_VERSION }}
        </p><h1>管理设置</h1><p class="muted">
          管理公共资源、普通账号和应用功能。
        </p>
      </section>
      <p
        v-if="error"
        class="feedback error"
        role="alert"
      >
        {{ error }}
      </p>
      <NTabs
        type="line"
        default-value="resources"
        animated
      >
        <NTabPane
          name="resources"
          tab="资源数据"
          display-directive="show:lazy"
        >
          <NTabs
            type="segment"
            default-value="genshin"
          >
            <NTabPane
              name="genshin"
              tab="原神"
              display-directive="show:lazy"
            >
              <AdminResources />
            </NTabPane>
            <NTabPane
              name="fgo"
              tab="FGO 国服"
              display-directive="show:lazy"
            >
              <AdminFgoResource kind="dictionary" />
              <AdminFgoResource kind="banners" />
            </NTabPane>
          </NTabs>
        </NTabPane>
        <NTabPane
          name="users"
          tab="用户数据"
          display-directive="show:lazy"
        >
          <AdminUsers />
        </NTabPane>
        <NTabPane
          name="features"
          tab="功能控制"
          display-directive="show:lazy"
        >
          <AdminFeatures />
        </NTabPane>
      </NTabs>
    </main>
  </div>
</template>
