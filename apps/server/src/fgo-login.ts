import { decodeFgoLogin, fgoLoginDocument, MAX_FGO_LOGIN_BYTES } from '@gacha/contracts';
import { fgoRepository } from '@gacha/db';
import type { FastifyInstance } from 'fastify';
import type { AuthOptions } from './auth/routes.js';
import { ApiError } from './auth/security.js';
import { registerFgoArchive } from './fgo-archive.js';
import { fgoOverview } from './fgo-overview.js';
import { fgoRecords } from './fgo-records.js';
import { fgoServants } from './fgo-servants.js';
import type { fgoResourceService } from './fgo-resources.js';

export function registerFgoLogin(app: FastifyInstance, auth: AuthOptions, resources: Awaited<ReturnType<typeof fgoResourceService>>) {
  const friendPool = (id: string) => resources.banners.get(id)?.type === 'friendPoint';
  const repo = fgoRepository(auth.connection, friendPool);
  registerFgoArchive(app, repo, friendPool, auth.now ?? Date.now);
  app.get('/api/fgo/profiles', { onRequest: app.authenticateUser }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { profiles: await repo.summaries(request.principal!.user!.id), onlineEnabled: auth.fgoOnlineEnabled?.() ?? true,
      friendPoolIds: resources.banners.idsWhere(pool => pool.type === 'friendPoint') };
  });
  app.post<{ Body: { document: unknown } }>('/api/fgo/login/import', {
    onRequest: app.authenticateUser, bodyLimit: MAX_FGO_LOGIN_BYTES,
    schema: { body: { type: 'object', additionalProperties: false, required: ['document'], properties: { document: { type: 'object' } } } },
  }, async request => {
    let decoded;
    try {
      decoded = decodeFgoLogin(request.body.document, friendPool);
      if (Date.parse(decoded.capturedAt) > (auth.now ?? Date.now)() + 300000) throw new Error('FGO_INVALID_TIME');
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      throw new ApiError(400, ['FGO_INVALID_TIME', 'FGO_MASTER_MISMATCH'].includes(reason) ? reason : 'FGO_INVALID_LOGIN');
    }
    return repo.saveLogin(request.principal!.user!.id, { source: 'file', cache: decoded.cache, capturedAt: decoded.capturedAt });
  });
  app.get<{ Params: { id: string } }>('/api/fgo/profiles/:id/overview', { onRequest: app.authenticateUser }, async (request, reply) => {
    const owner = request.principal!.user!.id, id = request.params.id;
    const snapshot = await repo.snapshot(owner, id);
    if (!snapshot) throw new ApiError(404, 'FGO_SNAPSHOT_MISSING');
    reply.header('Cache-Control', 'no-store');
    return fgoOverview(snapshot.cache, await repo.pools(owner, id), resources);
  });
  app.get<{ Params: { id: string } }>('/api/fgo/profiles/:id/servants', { onRequest: app.authenticateUser }, async (request, reply) => {
    const snapshot = await repo.snapshot(request.principal!.user!.id, request.params.id);
    if (!snapshot) throw new ApiError(404, 'FGO_SNAPSHOT_MISSING');
    reply.header('Cache-Control', 'no-store');
    return fgoServants(snapshot, resources.dictionary);
  });
  app.get<{ Params: { id: string }; Querystring: { analysis?: string } }>('/api/fgo/profiles/:id/records', { onRequest: app.authenticateUser }, async (request, reply) => {
    const owner = request.principal!.user!.id, id = request.params.id;
    if (!await repo.get(owner, id)) throw new ApiError(404, 'PROFILE_NOT_FOUND');
    reply.header('Cache-Control', 'no-store');
    const archive = await repo.records(owner, id);
    if (request.query.analysis !== '1') return fgoRecords(archive, resources);
    return fgoRecords(archive, resources, { snapshot: await repo.snapshot(owner, id) });
  });
  app.get<{ Params: { id: string } }>('/api/fgo/profiles/:id/login', { onRequest: app.authenticateUser }, async (request, reply) => {
    const snapshot = await repo.snapshot(request.principal!.user!.id, request.params.id);
    if (!snapshot) throw new ApiError(404, 'FGO_SNAPSHOT_MISSING');
    reply.header('Cache-Control', 'no-store');
    reply.header('Content-Disposition', `attachment; filename="fgo-cn-login-${Date.parse(snapshot.capturedAt)}.json"`);
    return fgoLoginDocument(snapshot, friendPool);
  });
}
