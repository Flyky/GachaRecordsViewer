import { computed, shallowRef } from 'vue';
import type { AccountPasswordResponse, AdminSessionResponse, AdminUsersResponse, AdminUserDetail, DictionarySource, FgoResource, FgoResourceStatus, UserSessionResponse, DictionaryStatus, BannerStatus, FeatureSettings, DataSourceSettings } from '@gacha/contracts';
import { appUrl } from './base.js';

type Role = 'user' | 'admin';
export class ApiError extends Error {
  constructor(readonly code: string, readonly status = 0, readonly retryAfter = 0, readonly details?: unknown) { super(code); }
}
export const userSession = shallowRef<UserSessionResponse | null>(null);
export const adminSession = shallowRef<AdminSessionResponse | null>(null);
const dismissed = shallowRef(false);
let reminderTag = '', userEpoch = 0, adminEpoch = 0;
let exitReason = 'expired';
export function userExitQuery() {
  if (exitReason === 'password-changed') return { notice: 'password-changed' };
  return exitReason === 'logout' ? {} : { reason: 'expired' };
}
export const showInitialReminder = computed(() => userSession.value?.user.isInitialPassword && !dismissed.value);
export function forgetUser(reason = 'expired') { exitReason = reason; userEpoch++; userSession.value = null; dismissed.value = false; reminderTag = ''; }
export function forgetAdmin() { adminEpoch++; adminSession.value = null; }
function storageGet() { try { return sessionStorage.getItem('grv.reminder'); } catch { return null; } }
export function dismissInitialReminder() {
  dismissed.value = true;
  try { sessionStorage.setItem('grv.reminder', reminderTag); } catch { /* In-memory dismissal still works. */ }
}
async function acceptUser(session: UserSessionResponse, epoch: number) {
  if (!globalThis.crypto?.subtle) {
    if (epoch !== userEpoch) return;
    dismissed.value = userSession.value?.csrfToken === session.csrfToken && dismissed.value;
    userSession.value = session; return;
  }
  // Persist only a one-way marker, never the CSRF token or session cookie.
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session.csrfToken));
  if (epoch !== userEpoch) return;
  reminderTag = `${session.user.id}:${Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  dismissed.value = storageGet() === reminderTag; userSession.value = session;
}
async function request<T>(path: string, role: Role, body?: Record<string, unknown>, timeout = 15000): Promise<T> {
  const csrf = role === 'user' ? userSession.value?.csrfToken : adminSession.value?.csrfToken;
  const epoch = role === 'user' ? userEpoch : adminEpoch;
  let response: Response;
  try {
    response = await fetch(appUrl(path), { method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) } : {},
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeout) });
  } catch { throw new ApiError('NETWORK_ERROR'); }
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = payload?.error?.code ?? 'REQUEST_FAILED';
    if ((code === 'UNAUTHENTICATED' || code === 'SESSION_CHANGED') && epoch === (role === 'user' ? userEpoch : adminEpoch)) {
      if (role === 'user') forgetUser(); else forgetAdmin();
    }
    throw new ApiError(code, response.status, Number(response.headers.get('retry-after')) || 0, payload?.error?.details);
  }
  if (!payload) throw new ApiError('REQUEST_FAILED');
  return payload as T;
}
/** Discard a response from an account or session that has since been replaced. */
export async function userRequest<T>(path: string, body?: Record<string, unknown>, timeout = 15000): Promise<T> {
  const session = userSession.value;
  if (!session) throw new ApiError('UNAUTHENTICATED', 401);
  try {
    const result = await request<T>(path, 'user', body, timeout);
    if (userSession.value?.user.id !== session.user.id || userSession.value.csrfToken !== session.csrfToken) throw new ApiError('SESSION_CHANGED');
    return result;
  } catch (error) {
    if (userSession.value?.user.id !== session.user.id || userSession.value.csrfToken !== session.csrfToken) throw new ApiError('SESSION_CHANGED');
    throw error;
  }
}
export async function refreshUser() {
  const epoch = ++userEpoch;
  try { await acceptUser(await request<UserSessionResponse>('/api/auth/me', 'user'), epoch); }
  catch (error) { if (!(error instanceof ApiError && error.code === 'UNAUTHENTICATED')) throw error; }
}
export async function refreshAdmin() {
  const epoch = ++adminEpoch;
  try { const session = await request<AdminSessionResponse>('/api/admin/me', 'admin'); if (epoch === adminEpoch) adminSession.value = session; }
  catch (error) { if (!(error instanceof ApiError && error.code === 'UNAUTHENTICATED')) throw error; }
}
export async function loginUser(username: string, password: string) {
  forgetUser(); const epoch = userEpoch;
  await acceptUser(await request<UserSessionResponse>('/api/auth/login', 'user', { username, password }), epoch);
}
export async function loginAdmin(password: string) {
  forgetAdmin(); const epoch = adminEpoch;
  const session = await request<AdminSessionResponse>('/api/admin/login', 'admin', { username: 'admin', password });
  if (epoch === adminEpoch) adminSession.value = session;
}
export async function logout(role: Role) {
  try { await request<void>(`/api/${role === 'user' ? 'auth' : 'admin'}/logout`, role, {}); }
  catch (error) { if (!(error instanceof ApiError && error.code === 'UNAUTHENTICATED')) throw error; }
  if (role === 'user') forgetUser('logout'); else forgetAdmin();
}
export async function changePassword(currentPassword: string, newPassword: string) {
  await request<void>('/api/auth/password', 'user', { currentPassword, newPassword }); forgetUser('password-changed');
}
export const listUsers = () => request<AdminUsersResponse>('/api/admin/users', 'admin');
export const getAdminUser = (id: string) => request<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(id)}`, 'admin');
export const createUser = (username: string) => request<AccountPasswordResponse>('/api/admin/users', 'admin', { username });
export const resetPassword = (id: string) => request<AccountPasswordResponse>(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, 'admin', {});
export const getFgoResource = (kind: FgoResource) => request<FgoResourceStatus>(`/api/admin/fgo/${kind}`, 'admin');
export const refreshFgoResource = (kind: FgoResource) => request<FgoResourceStatus>(`/api/admin/fgo/${kind}/refresh`, 'admin', {}, 60000);
export const importFgoResource = (kind: FgoResource, sources: string[]) => request<FgoResourceStatus>(`/api/admin/fgo/${kind}/import`, 'admin', { sources }, 60000);
export const getDictionary = () => request<DictionaryStatus>('/api/admin/dictionary', 'admin');
export const refreshDictionary = (source: DictionarySource, useProxy = false) => request<DictionaryStatus>('/api/admin/dictionary/refresh', 'admin', { source, useProxy }, 60000);
export const importDictionary = (sources: string[]) => request<DictionaryStatus>('/api/admin/dictionary/import', 'admin', { sources }, 60000);
export const getBanners = () => request<BannerStatus>('/api/admin/banners', 'admin');
export const getDataSources = () => request<DataSourceSettings>('/api/admin/data-sources', 'admin');
export const saveDataSources = (githubProxy: string) => request<DataSourceSettings>('/api/admin/data-sources', 'admin', { githubProxy });
export const refreshBanners = (useProxy = false) => request<BannerStatus>('/api/admin/banners/refresh', 'admin', { useProxy }, 60000);
export const importBanners = (content: string) => request<BannerStatus>('/api/admin/banners/import', 'admin', { content }, 60000);
export const getAdminFeatures = () => request<FeatureSettings>('/api/admin/features', 'admin');
export const setAdminFeature = (feature: 'genshin-topup' | 'fgo-online', enabled: boolean) =>
  request<FeatureSettings>('/api/admin/features/' + feature, 'admin', { enabled });
export function errorMessage(error: unknown) {
  if (!(error instanceof ApiError)) return '操作未完成，请稍后重试。';
  if (error.code === 'RATE_LIMITED') return `尝试次数较多，请约 ${Math.max(1, Math.ceil(error.retryAfter / 60))} 分钟后再试。`;
  const messages: Record<string, string> = {
    NETWORK_ERROR: '暂时无法连接服务，请检查网络后重试。', INVALID_CREDENTIALS: '账号或密码不正确，请重新输入。',
    UNAUTHENTICATED: '登录已失效，请重新登录。', SESSION_CHANGED: '账号密码已变化，请重新登录。',
    USERNAME_TAKEN: '这个账号已存在，请换一个名称。', INVALID_USERNAME: '账号需为 3–32 位字母、数字、点、短横线或下划线，以字母或数字开头；不能使用 admin。',
    INVALID_REQUEST: '请检查填写内容是否符合要求。', USER_NOT_FOUND: '该账号已不存在，请刷新列表。',
    ORIGIN_REJECTED: '当前访问地址与服务配置不一致，请使用正确的站点地址。', CSRF_REJECTED: '登录状态已变化，请刷新页面后重试。',
    FGO_INVALID_LOGIN: '请使用完整的 FGO 国服登录响应 JSON，检查御主、卡片和物品数据。',
    FGO_INVALID_TIME: '登录时间无效或晚于服务器时间，请检查文件与服务器时钟。',
    FGO_MASTER_MISMATCH: '文件包含不同御主的数据，无法合并。',
    FGO_INVALID_ARCHIVE: '文件格式或记录无效，请检查备份版本、卡池计数与履历时间。',
    FGO_ARCHIVE_CHANGED: '导出期间档案发生变化，请等待刷新结束后重新导出。',
    FGO_DRAW_CONFLICT: '同一条履历对应不同卡片，已取消整次导入。请核对文件来源和御主。',
    FGO_SNAPSHOT_MISSING: '找不到该御主的登录快照，请刷新档案后重试。',
    PROFILE_NOT_FOUND: '档案不存在或不可访问，请刷新档案列表。',
    FGO_ACCOUNT_MISSING: '未找到这份授权，请重新读取账号列表。',
    FGO_ONLINE_DISABLED: '管理员已关闭 FGO 在线功能，请刷新页面。已有授权与本地档案仍会保留。',
    FGO_ACCOUNT_EXISTS: '此 B 站账号已保存，请关闭弹窗后使用“重新授权”。',
    FGO_ACCOUNT_MISMATCH: '扫码账号与原账号不同，原授权保持不变。',
    FGO_ACCOUNT_CHANGED: '原授权已变更，请重新读取账号列表。',
    FGO_AUTH_EXPIRED: '访问凭证已过期，请重新授权。',
    FGO_SYNC_BUSY: '已有刷新任务正在进行，请稍后重新读取状态。',
    FGO_CONFIRM_REQUIRED: '请先确认游戏掉线风险。',
    FGO_QR_GONE: '授权会话已结束，请重新生成二维码。',
    FGO_QR_BUSY: '授权正在处理，请稍后重试。',
    FGO_QR_CREATE_FAILED: '申请二维码失败，请检查服务器与 B 站的网络连接，稍后重试。',
    FGO_QR_POLL_FAILED: '未能获取 B 站授权结果，请重新扫码。',
    FGO_RESOURCE_BUSY: '这份 FGO 数据正在更新，请稍后重试。',
    FGO_RESOURCE_FAILED: '无法从 Atlas Academy 获取有效数据，已保留原数据。可展开下方的手动导入。',
    FGO_RESOURCE_INVALID: '导入失败，已保留原数据。请按顺序提供完整的国服 JSON 文件，并检查文件格式和重复 ID。',
    DICTIONARY_BUSY: '字典正在刷新，请稍后重试。', DICTIONARY_UNAVAILABLE: '服务正在停止，请稍后重试。',
    DICTIONARY_REFRESH_FAILED: '字典刷新失败，已保留原字典。请检查网络或切换数据来源。若新字典缺少已有物品，也会拒绝更新。',
    BANNER_BUSY: '历史卡池正在刷新，请稍后重试。', BANNER_UNAVAILABLE: '服务正在停止，请稍后重试。',
    BANNER_CHARACTER_UNKNOWN: '历史卡池包含尚未收录的角色，请先刷新物品字典，再重试刷新历史卡池。',
    BANNER_REFRESH_FAILED: '历史卡池刷新失败，已保留原数据。请检查 GitHub 网络连接或已保存的代理服务；代理须支持 GitHub API 和原始文件。',
    DATA_PROXY_INVALID: '请填写不带账号、参数或片段的 HTTPS 代理前缀，例如 https://gh-proxy.com/；留空可停用。',
    DATA_PROXY_BUSY: '网络设置正在保存，请稍后重试。',
    DATA_PROXY_REQUIRED: '请先在公共数据网络设置中填写并保存代理前缀，再使用代理刷新。',
    DICTIONARY_IMPORT_INVALID: '字典导入失败，已保留原数据。请按标注顺序提供四份完整的 JSON 数组；不得缺少现有物品或名称、ID、星级信息。',
    BANNER_IMPORT_INVALID: '卡池导入失败，已保留原数据。请提供完整的 banners.js、卡池 JSON 数组或应用卡池快照；覆盖范围不能少于现有数据。',
    FEATURE_BUSY: '功能设置正在保存，请稍后重试。', TOPUP_DISABLED: '管理员已关闭原神充值功能。',
  };
  return messages[error.code] ?? '操作未完成，请稍后重试。';
}
