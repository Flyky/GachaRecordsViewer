import type { FgoRecords } from '@gacha/contracts';

function cell(value: string | number | null) {
  let text = String(value ?? '');
  // Dictionary values may come from manually uploaded files.
  if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function fgoCsv(masterId: string, records: FgoRecords) {
  const pools = new Map(records.pools.map(pool => [pool.id, pool.name]));
  const cards = new Map(records.cards.map(card => [card.id, card]));
  const kinds = { servant: '从者', equip: '概念礼装', other: '其他', unknown: '未知' };
  const lines = ['御主ID,召唤时间(UTC+8),卡池ID,卡池名称,物品ID,物品名称,类型,星级,来源'];
  for (const draw of records.draws) {
    const card = cards.get(draw.itemId);
    const time = new Date(Date.parse(draw.drawnAt) + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
    lines.push([masterId, time, draw.gachaId, pools.get(draw.gachaId) ?? null, draw.itemId, card?.name ?? null,
      kinds[card?.kind ?? 'unknown'], card?.rarity ?? null, draw.source === 'online' ? '在线刷新' : '文件导入'].map(cell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function downloadFgo(fileName: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = fileName;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
