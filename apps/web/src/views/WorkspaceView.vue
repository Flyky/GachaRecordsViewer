<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { NButton, NSelect } from 'naive-ui';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import BrandMark from '../components/BrandMark.vue';
import { dismissInitialReminder, errorMessage, logout, refreshUser, showInitialReminder, userSession, userExitQuery } from '../auth.js';
import GameIcon from '../components/GameIcon.vue';
import { games, pages, rememberGame, savedGame, switchDestination, type Game } from '../games.js';
import { fgo, fgoLoading, fgoError, refreshFgoProfiles, profiles, profilesLoading, profilesError, selectedProfileId, selectProfile, refreshProfiles } from '../profiles.js';
const router = useRouter(), route = useRoute(), error = ref(''), busy = ref(false);
const owner = computed(() => userSession.value?.user.id);
const path = computed(() => route.matched.at(-1)?.path);
const game = ref<Game>('genshin');
watch([owner, path], ([id, target], [previousId]) => {
  if (!id) return;
  if (target === '/settings') {
    if (previousId !== id) game.value = savedGame(id);
    return;
  }
  game.value = target === '/fgo' || target?.startsWith('/fgo/') ? 'fgo' : 'genshin';
  rememberGame(id, game.value);
}, { immediate: true });
watch([owner, game], ([id, active]) => {
  if (id) void loadProfiles(active);
}, { immediate: true });
const page = computed(() => pages[game.value].find(item => item.path === path.value));
const gameName = computed(() => games.find(item => item.id === game.value)?.name);
function loadProfiles(active: Game) {
  return active === 'genshin' ? refreshProfiles() : refreshFgoProfiles();
}
const loading = computed(() => game.value === 'genshin' ? profilesLoading.value : fgoLoading.value);
const profileError = computed(() => game.value === 'genshin' ? profilesError.value : fgoError.value);
const profileOptions = computed(() => game.value === 'genshin'
  ? profiles.value.map(profile => ({ label: `原神 · ${profile.uid}`, value: profile.id }))
  : fgo.profiles.value.map(profile => ({ label: profile.name + ' · ' + (profile.friendCode || profile.masterId), value: profile.id })));
function changeProfile(id: string) {
  if (game.value === 'genshin') selectProfile(id);
  else fgo.selectProfile(id);
}
watch(userSession, (session) => { if (!session) void router.replace({ path: '/login', query: userExitQuery() }); });
async function signOut() {
  busy.value = true; error.value = '';
  try { await logout('user'); await router.replace('/login'); } catch (cause) { error.value = errorMessage(cause); }
  finally { busy.value = false; }
}
async function refreshOnFocus() { try { await refreshUser(); await loadProfiles(game.value); } catch { /* Keep the current view during a temporary network failure. */ } }
onMounted(() => globalThis.addEventListener('focus', refreshOnFocus));
onUnmounted(() => globalThis.removeEventListener('focus', refreshOnFocus));
</script>

<template>
  <div
    v-if="userSession"
    class="workspace"
  >
    <aside class="sidebar">
      <BrandMark />
      <div class="game-controls">
        <div
          class="game-switch"
          role="group"
          aria-label="切换游戏"
        >
          <button
            v-for="item in games"
            :key="item.id"
            type="button"
            :aria-pressed="game === item.id"
            :title="item.id === 'fgo' ? 'Fate/Grand Order 国服' : '原神'"
            @click="game !== item.id && router.push(switchDestination(item.id, page?.section))"
          >
            <GameIcon :game="item.id" />
            {{ item.name }}
          </button>
        </div>
        <div class="profile-picker">
          <label for="profile-select">{{ game === 'genshin' ? '当前游戏档案' : '当前御主档案' }}</label>
          <NSelect
            id="profile-select"
            :value="game === 'genshin' ? selectedProfileId : fgo.selectedProfileId.value"
            :options="profileOptions"
            :loading="loading"
            :disabled="loading || !profileOptions.length"
            :placeholder="loading ? '正在加载档案…' : profileError ? '档案加载失败' : game === 'fgo' ? '暂无御主档案' : '暂无游戏档案'"
            :aria-label="game === 'genshin' ? '当前游戏档案' : '当前御主档案'"
            @update:value="changeProfile"
          />
        </div>
      </div>
      <nav
        aria-label="主导航"
        class="main-nav"
      >
        <template
          v-for="item in pages[game]"
          :key="item.path"
        >
          <div
            v-if="item.group"
            class="nav-label"
          >
            {{ item.group }}
          </div>
          <RouterLink
            :to="item.path"
            active-class="active"
          >
            <span aria-hidden="true">{{ item.icon }}</span>{{ item.title }}
          </RouterLink>
        </template>
      </nav>
      <p class="sidebar-foot">
        GachaRecordsViewer<br>你的私人抽卡档案
      </p>
    </aside>
    <div class="workspace-body">
      <header class="workspace-header">
        <span class="breadcrumb">{{ gameName }} <span>/</span> {{ page?.title ?? '授权获取手册' }}</span>
        <div class="user-actions">
          <span
            class="avatar"
            aria-hidden="true"
          >{{ userSession.user.username.slice(0, 1).toUpperCase() }}</span><span>{{ userSession.user.username }}</span><NButton
            quaternary
            size="small"
            :loading="busy"
            :disabled="busy"
            @click="signOut"
          >
            退出登录
          </NButton>
        </div>
      </header>
      <main class="workspace-main">
        <div
          v-if="profileError"
          class="feedback error profile-load-error"
          role="alert"
        >
          <span>{{ profileError }}</span>
          <NButton
            size="small"
            :loading="loading"
            :disabled="loading"
            @click="loadProfiles(game)"
          >
            重试
          </NButton>
        </div>
        <p
          v-if="error"
          class="feedback error"
          role="alert"
        >
          {{ error }}
        </p>
        <section
          v-if="showInitialReminder"
          class="password-reminder"
          aria-label="初始密码提醒"
        >
          <div><strong>你仍在使用初始密码</strong><p>建议设置一个自己的密码，也可以稍后再改。</p></div>
          <div class="reminder-actions">
            <RouterLink
              class="text-link"
              to="/settings"
            >
              修改密码
            </RouterLink><NButton
              quaternary
              size="small"
              @click="dismissInitialReminder"
            >
              暂时忽略
            </NButton>
          </div>
        </section>
        <RouterView :key="userSession.user.id" />
      </main>
    </div>
  </div>
</template>
