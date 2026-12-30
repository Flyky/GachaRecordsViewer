import { ref, watch } from 'vue';
import type { GameProfileSummary, ProfilesResponse } from '@gacha/contracts';
import { errorMessage, userRequest, userSession } from './auth.js';
import { createProfileSelection } from './profileSelection.js';

const genshin = createProfileSelection<GameProfileSummary>('genshin');
export const { profiles, selectedProfileId, currentProfile, selectProfile } = genshin;
export const fgo = createProfileSelection<{ id: string; name: string }>('fgo');
export const profilesLoading = ref(false), profilesError = ref('');
let generation = 0, owner: string | undefined;
export async function refreshProfiles() {
  if (!owner) return false;
  const requestGeneration = ++generation;
  profilesLoading.value = true; profilesError.value = '';
  try {
    const result = await userRequest<ProfilesResponse>('/api/profiles');
    if (requestGeneration !== generation) return false;
    genshin.replace(result.profiles);
    return true;
  } catch (error) {
    if (requestGeneration === generation) profilesError.value = `无法更新档案列表。${errorMessage(error)}`;
    return false;
  } finally { if (requestGeneration === generation) profilesLoading.value = false; }
}
watch(() => userSession.value?.user.id, (id) => {
  generation++; owner = id; genshin.reset(id); fgo.reset(id);
  profilesLoading.value = false; profilesError.value = '';
}, { immediate: true, flush: 'sync' });

export const timezoneLabel = (offset: number) => `UTC${offset >= 0 ? '+' : ''}${offset}`;
export function regionLabel(region: string) {
  return ({ unknown: '离线档案', cn_gf01: '国服官服', cn_qd01: '国服渠道服', os_usa: '美服', os_euro: '欧服', os_asia: '亚服', os_cht: '港澳台服' } as Record<string, string>)[region] ?? region;
}
