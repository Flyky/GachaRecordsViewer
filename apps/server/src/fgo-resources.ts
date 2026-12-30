import { createHash } from 'node:crypto';
import { FGO_RESOURCES, type FgoResource, type FgoResourceStatus } from '@gacha/contracts';
import { snapshotRepository, type DatabaseConnection } from '@gacha/db';
import type { FastifyInstance } from 'fastify';
import { ApiError } from './auth/security.js';
import { parseFgoBanners, parseFgoItems, type FgoItem, type FgoBanner } from './fgo-catalog.js';
import { readPublicJson, requestPublicData } from './public-data.js';

export interface FgoResourceOptions { fetch?: typeof globalThis.fetch; now?: () => number }
type Snapshot<T> = { entries: T[]; updatedAt: string; source: 'direct' | 'manual'; retained: number; version: string };
const versionOf = (entries: unknown[]) => createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 12);

async function resource<T extends { id: number }>(connection: DatabaseConnection, options: FgoResourceOptions,
  kind: FgoResource, parse: (files: unknown[]) => T[], restore: (items: T[]) => T[],
  stats: (entries: T[]) => Partial<FgoResourceStatus>) {
  const repo = snapshotRepository(connection), key = 'fgo-cn-' + kind + '-v1', files = FGO_RESOURCES[kind];
  let snapshot: Snapshot<T> | undefined, index = new Map<string, T>(), cacheWarning = false;
  function install(data: Snapshot<T>) {
    const next = new Map(data.entries.map(entry => [String(entry.id), entry]));
    if (next.size !== data.entries.length) throw new Error('Duplicate IDs');
    snapshot = data; index = next; cacheWarning = false;
  }
  try {
    const saved = await repo.load(key) as Snapshot<T> | undefined;
    if (saved !== undefined) {
      const entries = restore(saved.entries);
      if (!['direct', 'manual'].includes(saved.source) || !Number.isFinite(Date.parse(saved.updatedAt))
        || saved.version !== versionOf(entries) || !Number.isInteger(saved.retained) || saved.retained < 0) throw new Error('Invalid cache');
      install({ ...saved, entries });
    }
  } catch { cacheWarning = true; }

  let controller: AbortController | undefined, pending: Promise<FgoResourceStatus> | undefined, closed = false;
  const status = (): FgoResourceStatus => ({
    count: index.size, version: snapshot?.version ?? '', retained: snapshot?.retained ?? 0, source: snapshot?.source ?? null,
    updatedAt: snapshot?.updatedAt ?? null, updating: !!pending, cacheWarning, ...stats(snapshot?.entries ?? []),
  });
  async function update(signal: AbortSignal, sources?: string[]) {
    let entries: T[];
    try {
      const inputs = sources ? sources.map(source => {
        if (Buffer.byteLength(source) > 8 * 1024 * 1024) throw new Error('Oversized file');
        return JSON.parse(source.replace(/^\uFEFF/, '')) as unknown;
      }) : await Promise.all(files.map(({ url }) => requestPublicData(url, readPublicJson,
        { fetch: options.fetch ?? globalThis.fetch, signal, directTimeoutMs: 30000 })));
      entries = parse(inputs);
      if (new Set(entries.map(row => row.id)).size !== entries.length) throw new Error('Duplicate IDs');
    } catch {
      throw new ApiError(sources ? 400 : 502, sources ? 'FGO_RESOURCE_INVALID' : 'FGO_RESOURCE_FAILED');
    }
    // Upstream occasionally removes old pools. Keep previously seen IDs available for historical records.
    const previous = new Map(index);
    for (const entry of entries) previous.delete(String(entry.id));
    entries.push(...previous.values());
    entries.sort((a, b) => a.id - b.id);
    const next: Snapshot<T> = { entries, updatedAt: new Date((options.now ?? Date.now)()).toISOString(),
      retained: previous.size, source: sources ? 'manual' : 'direct', version: versionOf(entries) };
    if (closed || signal.aborted) throw new ApiError(503, 'FGO_RESOURCE_FAILED');
    await repo.save(key, next);
    install(next);
    return { ...status(), updating: false };
  }
  return {
    status, get: (id: string) => index.get(id),
    idsWhere: (matches: (entry: T) => boolean) => [...index.values()].filter(matches).map(entry => String(entry.id)),
    refresh(sources?: string[]) {
      if (closed) throw new ApiError(503, 'FGO_RESOURCE_FAILED');
      if (pending) throw new ApiError(409, 'FGO_RESOURCE_BUSY');
      controller = new AbortController();
      pending = update(controller.signal, sources).finally(() => {
        controller?.abort(); controller = undefined; pending = undefined;
      });
      return pending;
    },
    async close() { closed = true; controller?.abort(); await pending?.catch(() => undefined); },
  };
}

export async function fgoResourceService(connection: DatabaseConnection, options: FgoResourceOptions = {}) {
  const dictionary = await resource<FgoItem>(connection, options, 'dictionary',
    files => parseFgoItems(files[0], files[1]),
    entries => parseFgoItems(entries.filter(item => item.type !== 'commandCode'), entries.filter(item => item.type === 'commandCode'))
      .sort((a, b) => a.id - b.id),
    entries => ({
      servants: entries.filter(item => item.collectionNo > 0 && !['servantEquip', 'commandCode'].includes(item.type)).length,
      equips: entries.filter(item => item.type === 'servantEquip').length,
      commandCodes: entries.filter(item => item.type === 'commandCode').length,
    }));
  const banners = await resource<FgoBanner>(connection, options, 'banners', files => parseFgoBanners(files[0]),
    parseFgoBanners, entries => ({ featuredPools: entries.filter(pool => pool.featuredSvtIds.length > 0).length }));
  return { dictionary, banners };
}

export function registerFgoResources(app: FastifyInstance, service: Awaited<ReturnType<typeof fgoResourceService>>) {
  for (const kind of ['dictionary', 'banners'] as const) {
    const path = '/api/admin/fgo/' + kind, target = service[kind], count = FGO_RESOURCES[kind].length;
    app.addHook('onClose', async () => target.close());
    app.get(path, { onRequest: app.authenticateAdmin }, async () => target.status());
    app.post(path + '/refresh', { onRequest: app.authenticateAdmin,
      schema: { body: { type: 'object', additionalProperties: false, properties: {} } },
    }, async () => target.refresh());
    app.post<{ Body: { sources: string[] } }>(path + '/import', { onRequest: app.authenticateAdmin, bodyLimit: 24 * 1024 * 1024,
      schema: { body: { type: 'object', additionalProperties: false, required: ['sources'], properties: {
        sources: { type: 'array', minItems: count, maxItems: count, items: { type: 'string', minLength: 1, maxLength: 8 * 1024 * 1024 } },
      } } },
    }, async request => target.refresh(request.body.sources));
  }
}
