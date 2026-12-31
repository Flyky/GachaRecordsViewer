// Atlas Academy CN exports. Keep stable IDs and public metadata only.
export interface FgoItem {
  id: number; name: string; type: string; collectionNo: number; rarity: number; className: string | null;
}
export function isFgoServant(item: FgoItem) {
  return item.collectionNo > 0 && ['normal', 'heroine', 'enemyCollectionDetail'].includes(item.type);
}
export interface FgoBanner {
  id: number; name: string; type: string; openedAt: number; closedAt: number;
  pickupId: number; featuredSvtIds: number[];
  pcMessage?: boolean;
}

function integer(value: unknown, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) throw new Error('Invalid number');
  return value;
}

function label(value: unknown, max = 256): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) throw new Error('Invalid label');
  return value.trim();
}

function rows(input: unknown): Record<string, unknown>[] {
  if (!Array.isArray(input) || !input.length || input.length > 50000
    || input.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error('Invalid rows');
  return input;
}

export function parseFgoItems(cards: unknown, codes: unknown): FgoItem[] {
  const entries: FgoItem[] = [];
  for (const row of rows(cards)) {
    const type = label(row.type, 64), collectionNo = integer(row.collectionNo);
    // basic_svt also contains enemies and four nameless placeholders without a collection number.
    if (collectionNo === 0 && !['statusUp', 'combineMaterial', 'svtMaterialTd'].includes(type)) continue;
    if (type === 'commandCode') throw new Error('Unexpected command code');
    entries.push({ id: integer(row.id, 1), name: label(row.name), type, collectionNo, rarity: integer(row.rarity),
      className: row.className == null ? null : label(row.className, 64) });
  }
  if (!entries.some(item => item.type === 'servantEquip') || !entries.some(item => item.type === 'normal')) {
    throw new Error('Incomplete card dictionary');
  }
  for (const row of rows(codes)) {
    if (row.type !== undefined && row.type !== 'commandCode') throw new Error('Unexpected code type');
    entries.push({ id: integer(row.id, 1), name: label(row.name), type: 'commandCode',
      collectionNo: integer(row.collectionNo), rarity: integer(row.rarity), className: null });
  }
  if (entries.some(item => item.rarity > 5)) throw new Error('Invalid rarity');
  return entries;
}

export function parseFgoBanners(input: unknown): FgoBanner[] {
  return rows(input).map(row => {
    const openedAt = integer(row.openedAt), closedAt = integer(row.closedAt);
    // Some archived story pools have equal start and end times. Preserve their identity.
    if (closedAt < openedAt || closedAt > 253402300799 || !Array.isArray(row.featuredSvtIds)) throw new Error('Invalid banner');
    return { id: integer(row.id, 1), name: label(row.name), type: label(row.type, 64), openedAt, closedAt,
      pickupId: integer(row.pickupId), featuredSvtIds: row.featuredSvtIds.map(id => integer(id, 1)),
      // Older cached catalogs lack flags. Preserve their original shape and version.
      ...(Array.isArray(row.flags) ? { pcMessage: row.flags.includes('pcMessage') }
        : typeof row.pcMessage === 'boolean' ? { pcMessage: row.pcMessage } : {}) };
  });
}
