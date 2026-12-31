import type { FgoServant, FgoServantCopy } from '@gacha/contracts';

const labels: Record<string, string> = {
  saber: '剑', archer: '弓', lancer: '枪', rider: '骑', caster: '术', assassin: '杀', berserker: '狂',
  shielder: '盾', ruler: '裁', avenger: '仇', mooncancer: '月', alterego: '分', foreigner: '降',
  pretender: '伪', beast: '兽', unbeast: '兽',
};
export function classMark(name: string | null) {
  const key = name?.toLowerCase() ?? '';
  return labels[key] ?? (key.startsWith('beast') ? '兽' : name?.slice(0, 1).toUpperCase() || '·');
}
export function classLabel(name: string | null) {
  return name ? name[0]!.toUpperCase() + name.slice(1) : '未知职阶';
}
export const stat = (n: number | null) => n === null ? '—' : n.toLocaleString('zh-CN');
export const numberLabel = (n: number) => 'No. ' + String(n).padStart(3, '0');
export function defaultFilters() {
  return { keyword: '', status: 'all', classes: [] as string[], rarity: [] as number[], training: 'any', order: 'level' };
}
export const ownership = (entry: FgoServant) => entry.copies.length ? 'held' : entry.obtained ? 'past' : 'missing';
export const ownershipLabels = { all: '全部', held: '持有中', past: '曾有未持有', missing: '未见获得记录' };

function matchesTraining(copy: FgoServantCopy, training: string) {
  switch (training) {
    case 'grand': return copy.grand;
    case 'storage': return copy.storage;
    case 'hundred': return (copy.level ?? 0) >= 100;
    case 'np5': return copy.np === 5;
    case 'skills': return copy.skills.length === 3 && copy.skills.every(n => n === 10);
    case 'ascended': return copy.ascension === 4;
    default: return true;
  }
}

export function servantRows(entries: FgoServant[], filters: ReturnType<typeof defaultFilters>) {
  const { classes, rarity, status, training, order } = filters;
  const keyword = filters.keyword.trim().toLowerCase();
  const rows = entries.flatMap(entry => {
    const { no, name, className, copies } = entry;
    if (status !== 'all' && ownership(entry) !== status) return [];
    if (classes.length && !classes.includes(className ?? '')) return [];
    if (rarity.length && !rarity.includes(entry.rarity)) return [];
    if (keyword && ![name, numberLabel(no), ...entry.ids].some(text => text.toLowerCase().includes(keyword))) return [];
    if (training === 'bond' && (entry.bond ?? 0) < 10) return [];
    const index = copies.findIndex(copy => matchesTraining(copy, training));
    if (index < 0 && !['any', 'bond'].includes(training)) return [];
    const copy = copies[index];
    const score = order === 'level' ? copy?.level : order === 'bond' ? entry.bond : order === 'np' ? copy?.np
      : order === 'rarity' ? entry.rarity : order === 'coins' ? entry.coins : 0;
    return [{ entry, copy, index, score: score ?? -1 }];
  });
  return rows.sort((a, b) => b.score - a.score || a.entry.no - b.entry.no);
}
