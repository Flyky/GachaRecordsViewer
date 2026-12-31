import { randomUUID } from 'node:crypto';
import type { FgoAccount, FgoQrSession, FgoQrStart } from '@gacha/contracts';
import { fgoAccountRepository, type StoredFgoAccount } from '@gacha/db';
import { biliQrClient, type BiliQrClient } from '@gacha/providers';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AuthOptions } from './auth/routes.js';
import { ApiError, AuthLimiter } from './auth/security.js';
import { CredentialVault } from './community/vault.js';

interface Subject { owner: string; sessionHash: string }
interface Ticket extends Subject {
  id: string; expires: number; status: FgoQrSession['status']; controller: AbortController;
  busy: boolean; committing: boolean; nextPoll: number; code?: string;
  target?: Pick<StoredFgoAccount, 'id' | 'mid' | 'revision'>;
  pending?: StoredFgoAccount;
}

export function fgoAccounts(auth: AuthOptions, client: BiliQrClient = biliQrClient()) {
  const repo = fgoAccountRepository(auth.connection), vault = new CredentialVault(auth.credentialKey, 'fgo');
  const now = auth.now ?? Date.now, tickets = new Map<string, Ticket>();
  const expired = (time: string | null) => !!time && Date.parse(time) <= now();
  const account = (row: Omit<StoredFgoAccount, 'revision' | 'encrypted_value'>): FgoAccount => ({
    id: row.id, mid: row.mid, authorizedAt: row.authorized_at, expiresAt: row.expires_at, expired: expired(row.expires_at),
  });
  function view(ticket: Ticket): FgoQrSession {
    return { id: ticket.id, status: ticket.status, expiresAt: new Date(ticket.expires).toISOString(),
      ...(ticket.pending ? { mid: ticket.pending.mid } : {}) };
  }
  function discard(ticket: Ticket) {
    tickets.delete(ticket.id); ticket.controller.abort(); delete ticket.code; delete ticket.pending;
  }
  function cleanup() {
    for (const ticket of tickets.values()) if (!ticket.committing && ticket.expires <= now()) discard(ticket);
  }
  const timer = setInterval(cleanup, 5000); timer.unref();
  function owned(subject: Subject, id: string) {
    cleanup();
    const ticket = tickets.get(id);
    if (!ticket || ticket.owner !== subject.owner || ticket.sessionHash !== subject.sessionHash) throw new ApiError(404, 'FGO_QR_GONE');
    return ticket;
  }
  async function get(owner: string, id: string) {
    const row = await repo.get(owner, id);
    if (!row) throw new ApiError(404, 'FGO_ACCOUNT_MISSING');
    return row;
  }

  return {
    list: async (owner: string) => (await repo.list(owner)).map(account),
    // Internal only, after explicit confirmation of the logout warning.
    async forRefresh(owner: string, id: string) {
      const row = await get(owner, id);
      if (expired(row.expires_at)) throw new ApiError(409, 'FGO_AUTH_EXPIRED');
      const value = vault.open<{ accessToken: string }>(row.encrypted_value, owner, row.mid, row.revision);
      return { mid: row.mid, accessToken: value.accessToken, revision: row.revision };
    },
    async isCurrent(owner: string, id: string, revision: string) {
      const row = await repo.get(owner, id);
      return row?.revision === revision && !expired(row.expires_at);
    },
    async remove(owner: string, id: string) {
      if (!await repo.remove(owner, id)) throw new ApiError(404, 'FGO_ACCOUNT_MISSING');
      for (const ticket of tickets.values()) if (ticket.owner === owner && ticket.target?.id === id) discard(ticket);
    },
    async create(subject: Subject, accountId?: string): Promise<FgoQrStart> {
      const target = accountId ? await get(subject.owner, accountId) : null;
      cleanup();
      for (const previous of tickets.values()) {
        if (previous.sessionHash !== subject.sessionHash) continue;
        if (previous.committing) throw new ApiError(409, 'FGO_QR_BUSY');
        discard(previous);
      }
      if (tickets.size >= 64) throw new ApiError(429, 'RATE_LIMITED', 30);
      const ticket: Ticket = { ...subject, id: randomUUID(), status: 'waiting', expires: now() + 180000,
        controller: new AbortController(), busy: true, committing: false, nextPoll: 0 };
      if (target) ticket.target = { id: target.id, mid: target.mid, revision: target.revision };
      tickets.set(ticket.id, ticket);
      try {
        const result = await client.create(ticket.controller.signal);
        owned(subject, ticket.id);
        ticket.code = result.code; ticket.busy = false; ticket.nextPoll = now() + 2000;
        return { session: view(ticket), image: result.image };
      } catch (cause) {
        discard(ticket);
        throw cause instanceof ApiError ? cause : new ApiError(502, 'FGO_QR_CREATE_FAILED');
      }
    },
    async poll(subject: Subject, id: string) {
      const ticket = owned(subject, id);
      if (ticket.busy || !ticket.code || now() < ticket.nextPoll) return view(ticket);
      ticket.busy = true; ticket.nextPoll = now() + 2000;
      try {
        const result = await client.poll(ticket.code, ticket.controller.signal);
        owned(subject, id);
        if (result.status === 'authorized') {
          if (ticket.target && ticket.target.mid !== result.mid) throw new ApiError(409, 'FGO_ACCOUNT_MISMATCH');
          const revision = randomUUID(), at = now();
          ticket.pending = {
            id: ticket.target?.id ?? randomUUID(), mid: result.mid, revision,
            encrypted_value: vault.seal({ accessToken: result.accessToken }, subject.owner, result.mid, revision),
            authorized_at: new Date(at).toISOString(),
            expires_at: result.expiresIn === null ? null : new Date(at + result.expiresIn * 1000).toISOString(),
          };
          delete ticket.code;
          ticket.expires = at + 120000; ticket.status = 'authorized';
        } else if (result.status === 'expired' || result.status === 'cancelled') {
          ticket.status = result.status; discard(ticket);
        } else if (result.status === 'scanned') ticket.status = 'scanned';
        return view(ticket);
      } catch (cause) {
        discard(ticket);
        throw cause instanceof ApiError ? cause : new ApiError(502, 'FGO_QR_POLL_FAILED');
      } finally { ticket.busy = false; }
    },
    async save(subject: Subject, id: string) {
      const ticket = owned(subject, id), row = ticket.pending;
      if (!row || ticket.busy) throw new ApiError(409, 'FGO_QR_BUSY');
      ticket.busy = true;
      try {
        const status = await repo.save(subject.owner, row, ticket.target?.revision ?? null, {
          sessionHash: subject.sessionHash, now, claim() {
            owned(subject, id);
            if (expired(row.expires_at)) throw new ApiError(409, 'FGO_AUTH_EXPIRED');
            ticket.committing = true;
          },
        });
        if (status === 'invalid-session') throw new ApiError(401, 'SESSION_CHANGED');
        if (status === 'conflict') throw new ApiError(409, ticket.target ? 'FGO_ACCOUNT_CHANGED' : 'FGO_ACCOUNT_EXISTS');
        return account(row);
      } finally { discard(ticket); }
    },
    cancel(subject: Subject, id: string) {
      const ticket = owned(subject, id);
      if (ticket.committing) throw new ApiError(409, 'FGO_QR_BUSY');
      discard(ticket);
    },
    close() {
      clearInterval(timer);
      for (const ticket of tickets.values()) discard(ticket);
      vault.destroy();
    },
  };
}

export function registerFgoAccounts(app: FastifyInstance, auth: AuthOptions, client?: BiliQrClient) {
  const service = fgoAccounts(auth, client), limiter = new AuthLimiter(auth.now ?? Date.now);
  const subject = (request: FastifyRequest) => ({ owner: request.principal!.user!.id, sessionHash: request.principal!.sessionHash });
  const guard = { onRequest: app.authenticateUser, bodyLimit: 1024 };
  const empty = { ...guard, schema: { body: { type: 'object', additionalProperties: false, properties: {} } } };
  const onlineEnabled = () => auth.fgoOnlineEnabled?.() ?? true;
  const requireOnline = async () => {
    if (!onlineEnabled()) throw new ApiError(403, 'FGO_ONLINE_DISABLED');
  };
  const base = '/api/fgo/accounts';
  app.addHook('onClose', async () => service.close());
  app.get(base, guard, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { accounts: await service.list(subject(request).owner), onlineEnabled: onlineEnabled() };
  });
  app.post<{ Body: { accountId?: string } }>(base + '/qr', { ...guard, preHandler: requireOnline, schema: { body: {
    type: 'object', additionalProperties: false, properties: { accountId: { type: 'string', minLength: 1, maxLength: 128 } },
  } } }, async (request, reply) => {
    const user = subject(request);
    limiter.consume(request.ip, 'fgo:' + user.owner);
    reply.header('Cache-Control', 'no-store');
    return service.create(user, request.body.accountId);
  });
  type Params = { Params: { id: string } };
  app.post<Params>(base + '/qr/:id/poll', { ...empty, preHandler: requireOnline }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return service.poll(subject(request), request.params.id);
  });
  app.post<Params>(base + '/qr/:id/save', { ...empty, preHandler: requireOnline }, async request => service.save(subject(request), request.params.id));
  app.post<Params>(base + '/qr/:id/cancel', empty, async (request, reply) => {
    service.cancel(subject(request), request.params.id); return reply.code(204).send();
  });
  app.post<Params>(base + '/:id/remove', empty, async (request, reply) => {
    await service.remove(subject(request).owner, request.params.id); return reply.code(204).send();
  });
  return service;
}
