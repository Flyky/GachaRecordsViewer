import { createRouter, createWebHistory } from 'vue-router';
import { legacyPaths, loginDestination, pages, savedGame } from './games.js';
import WorkspaceView from './views/WorkspaceView.vue';
import { refreshUser, userSession } from './auth.js';
import { basePath } from './base.js';

export const router = createRouter({
  history: createWebHistory(basePath),
  routes: [
    { path: '/login', component: () => import('./views/LoginView.vue') },
    { path: '/admin', component: () => import('./views/AdminView.vue') },
    { path: '/', component: WorkspaceView, meta: { requiresUser: true }, children: [
      { path: 'genshin', component: () => import('./views/OverviewView.vue') },
      { path: 'settings', component: () => import('./views/SettingsView.vue') },
      { path: 'genshin/data', component: () => import('./views/DataView.vue') },
      { path: 'genshin/records', component: () => import('./views/RecordsView.vue') },
      { path: 'genshin/analysis', component: () => import('./views/AnalysisView.vue') },
      { path: 'accounts', component: () => import('./views/AccountsView.vue') },
      { path: 'miyoushe', component: () => import('./views/MiyousheFunctionsView.vue') },
      { path: 'help/miyoushe', component: () => import('./views/MiyousheHelpView.vue') },
      ...legacyPaths.map(path => ({ path, redirect: '/genshin' + path })),
      { path: 'fgo', component: () => import('./views/FgoOverviewView.vue') },
      { path: 'fgo/data', component: () => import('./views/FgoDataView.vue') },
      { path: 'fgo/accounts', component: () => import('./views/FgoAccountsView.vue') },
      { path: 'fgo/records', component: () => import('./views/FgoRecordsView.vue') },
      { path: 'fgo/analysis', component: () => import('./views/FgoAnalysisView.vue') },
      ...pages.fgo.filter(page => !['settings', 'overview', 'data', 'accounts', 'records', 'analysis'].includes(page.section)).map(page => ({
        path: page.path, component: () => import('./views/FgoView.vue'), props: { page },
      })),
    ] },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach(async (to) => {
  if (to.meta.requiresUser || to.path === '/login') {
    try { await refreshUser(); }
    catch {
      if (to.meta.requiresUser) return { path: '/login', query: { reason: 'unavailable', redirect: to.matched.at(-1)?.path } };
      return;
    }
    if (to.meta.requiresUser && !userSession.value) return { path: '/login', query: { redirect: to.matched.at(-1)?.path } };
    if (to.path === '/' && userSession.value) return { path: '/' + savedGame(userSession.value.user.id), query: to.query, hash: to.hash };
    if (to.path === '/login' && userSession.value) return loginDestination(to.query.redirect);
  }
});
