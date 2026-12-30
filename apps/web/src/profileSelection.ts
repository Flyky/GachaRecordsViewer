import { computed, ref, shallowRef } from 'vue';
import type { Game } from './games.js';

export function createProfileSelection<T extends { id: string }>(game: Game) {
  const profiles = shallowRef<T[]>([]);
  const selectedProfileId = ref<string | null>(null);
  const currentProfile = computed(() => profiles.value.find(profile => profile.id === selectedProfileId.value) ?? null);
  let owner: string | undefined;
  const key = () => `grv.profile.${game}.${owner}`;

  function reset(userId: string | undefined) {
    owner = userId;
    profiles.value = [];
    selectedProfileId.value = null;
  }

  function savedSelection() {
    try {
      return localStorage.getItem(key()) ?? (game === 'genshin' ? sessionStorage.getItem('grv.profile.' + owner) : null);
    } catch { return null; }
  }

  function selectProfile(id: string) {
    if (!owner || !profiles.value.some(profile => profile.id === id)) return;
    selectedProfileId.value = id;
    try { localStorage.setItem(key(), id); } catch { /* Selection still works in memory. */ }
  }

  function replace(list: T[]) {
    if (!owner) return;
    profiles.value = list;
    const preferred = selectedProfileId.value ?? savedSelection();
    const next = list.find(profile => profile.id === preferred) ?? list[0];
    if (next) selectProfile(next.id);
    else selectedProfileId.value = null;
  }

  return { profiles, selectedProfileId, currentProfile, selectProfile, reset, replace };
}
