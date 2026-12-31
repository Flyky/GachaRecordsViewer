import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { FgoRecords } from '@gacha/contracts';
import { errorMessage, userRequest } from './auth.js';
import { fgo } from './profiles.js';
import { indexRecords, poolName } from './fgoRecords.js';

// Both pages read the same local archive. Re-reading also resolves the latest
// catalog entries, even if the profile's data version has not changed.
export function useFgoRecords(analysis = false) {
  const profile = fgo.currentProfile, data = shallowRef<FgoRecords | null>(null);
  const error = ref(''), busy = ref(false);
  const pools = computed(() => data.value?.pools ?? []);
  const rows = computed(() => data.value ? indexRecords(data.value) : []);
  const poolOptions = computed(() => pools.value.map(p => ({ value: p.id, label: p.name ? p.name + ' · ' + p.id : poolName(p) })));
  let epoch = 0;
  async function load() {
    const token = ++epoch, id = profile.value?.id;
    error.value = ''; busy.value = !!id;
    if (!id) return;
    try {
      const path = '/api/fgo/profiles/' + encodeURIComponent(id) + '/records';
      const result = await userRequest<FgoRecords>(analysis ? path + '?analysis=1' : path, undefined, 60000);
      if (token === epoch) data.value = result;
    } catch (cause) {
      if (token === epoch) error.value = errorMessage(cause);
    } finally { if (token === epoch) busy.value = false; }
  }
  watch([() => profile.value?.id, () => profile.value?.dataVersion], ([id], [previous]) => {
    if (id !== previous) data.value = null;
    void load();
  }, { immediate: true, flush: 'sync' });
  onUnmounted(() => { epoch++; });
  return { profile, data, busy, error, rows, pools, poolOptions, load };
}
