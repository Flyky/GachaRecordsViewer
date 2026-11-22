import { randomUUID } from 'node:crypto';
import type { MiyousheQrSession } from '@gacha/contracts';
import { CommunityError } from '@gacha/db';
import { createDevice, MiyousheClient, ProbeError, type DeviceContext, type QrTicket } from '@gacha/providers';
import { ApiError } from '../auth/security.js';
import type { communityService, CommunityTarget } from './service.js';

export interface QrOptions {
  client?: (device: DeviceContext, signal: AbortSignal) => Pick<MiyousheClient, 'createQr' | 'queryQr'>;
  history?: (owner: string, session: MiyousheQrSession & { createdAt: string; accountId?: string }) => Promise<void>;
}
interface Entry {
  id: string; owner: string; sessionHash: string; status: MiyousheQrSession['status']; expiresAt: number;
  device: DeviceContext; controller: AbortController; ticket?: QrTicket; target?: CommunityTarget;
  nextPoll: number; polls: number; inFlight: boolean; committing: boolean; finishedAt?: number;
  communityAccountId?: string; code?: string;
  failure?: MiyousheQrSession['failure'];
  createdAt: string; accountId?: string;
}
const active = (entry: Entry) => ['creating', 'waiting', 'scanned', 'confirming'].includes(entry.status);
const interval = 2000, lifetime = 180000, retention = 300000, maxPolls = 90, capacity = 128;
export function qrService(community: ReturnType<typeof communityService>, options: QrOptions = {}, now = Date.now) {
  const entries = new Map<string, Entry>();
  let closed = false;
  const writes = new Set<Promise<void>>();
  function record(entry: Entry) {
    const pending = Promise.resolve().then(() => options.history?.(entry.owner, { ...view(entry), createdAt: entry.createdAt,
      ...(entry.accountId ?? entry.target?.accountId ? { accountId: entry.accountId ?? entry.target!.accountId } : {}),
      ...(entry.communityAccountId ?? entry.target?.id ? { communityAccountId: entry.communityAccountId ?? entry.target!.id } : {}),
    })).then(() => undefined).catch(() => undefined);
    writes.add(pending); void pending.finally(() => writes.delete(pending));
  }
  function finish(entry: Entry, status: Entry['status'], code?: string) {
    entry.status = status; entry.finishedAt = now(); delete entry.ticket;
    if (code) entry.code = code;
    entry.controller.abort();
    record(entry);
  }
  function cleanup() {
    for (const [id, entry] of entries) {
      if (active(entry) && !entry.committing && now() >= entry.expiresAt) finish(entry, 'expired', 'QR_EXPIRED');
      if (entry.finishedAt !== undefined && now() - entry.finishedAt >= retention) entries.delete(id);
    }
  }
  const timer = setInterval(cleanup, 5000); timer.unref();
  function view(entry: Entry): MiyousheQrSession {
    return { id: entry.id, status: entry.status, expiresAt: new Date(entry.expiresAt).toISOString(),
      pollAfterMs: active(entry) ? Math.max(entry.inFlight ? interval : 0, entry.nextPoll - now(), 0) : 0,
      ...(entry.communityAccountId ? { communityAccountId: entry.communityAccountId } : {}), ...(entry.code ? { code: entry.code } : {}),
      ...(entry.failure ? { failure: entry.failure } : {}) };
  }
  function owned(owner: string, sessionHash: string, id: string) {
    cleanup(); const entry = entries.get(id);
    if (!entry || entry.owner !== owner || entry.sessionHash !== sessionHash) throw new ApiError(404, 'QR_NOT_FOUND');
    return entry;
  }
  function assertLive(entry: Entry) {
    if (closed || !active(entry)) throw new ApiError(409, 'QR_NO_LONGER_ACTIVE');
    if (now() >= entry.expiresAt) throw new ApiError(410, 'QR_EXPIRED');
  }
  function failed(entry: Entry, error: unknown) {
    if (!active(entry)) return;
    if (error instanceof ProbeError) entry.failure = { stage: error.stage,
      ...(error.upstreamCode === undefined ? {} : { upstreamCode: error.upstreamCode }) };
    else entry.failure = { stage: entry.status === 'confirming' ? 'saveAuthorization' : 'queryQr' };
    const code = error instanceof ProbeError ? `MIYOUSHE_${error.code.toUpperCase()}`
      : error instanceof ApiError || error instanceof CommunityError ? error.code : 'QR_FAILED';
    finish(entry, code === 'QR_EXPIRED' || code === 'MIYOUSHE_EXPIRED' ? 'expired'
      : code === 'MIYOUSHE_CANCELLED' ? 'cancelled' : code === 'MIYOUSHE_VERIFICATION_REQUIRED' ? 'verification_required' : 'failed', code);
  }
  const client = (entry: Entry) => options.client?.(entry.device, entry.controller.signal)
    ?? new MiyousheClient({ device: entry.device, signal: entry.controller.signal });
  return {
    async close() {
      closed = true; clearInterval(timer);
      for (const entry of entries.values()) { if (active(entry)) finish(entry, 'failed', 'SERVER_STOPPED'); else entry.controller.abort(); }
      await Promise.all(writes); entries.clear();
    },
    async create(owner: string, sessionHash: string, communityAccountId?: string) {
      if (closed) throw new ApiError(503, 'QR_UNAVAILABLE');
      cleanup();
      if ([...entries.values()].some((entry) => entry.owner === owner && active(entry))) throw new ApiError(409, 'QR_ALREADY_ACTIVE');
      if (entries.size >= capacity) throw new ApiError(503, 'QR_CAPACITY');
      const entry: Entry = { id: randomUUID(), owner, sessionHash, status: 'creating', expiresAt: now() + lifetime, createdAt: new Date(now()).toISOString(),
        device: createDevice(), controller: new AbortController(), nextPoll: 0, polls: 0, inFlight: true, committing: false };
      entries.set(entry.id, entry);
      try {
        if (communityAccountId) entry.target = await community.target(owner, communityAccountId);
        assertLive(entry);
        const ticket = await client(entry).createQr();
        assertLive(entry);
        if (!Number.isFinite(ticket.expiresAt)) throw new ProbeError('protocol', 'createQr');
        entry.expiresAt = Math.min(entry.expiresAt, ticket.expiresAt);
        assertLive(entry);
        entry.ticket = ticket; entry.status = 'waiting'; entry.nextPoll = now() + interval; entry.inFlight = false; record(entry);
        return { session: view(entry), qrUrl: ticket.url };
      } catch (error) { failed(entry, error); entries.delete(entry.id); entry.controller.abort(); throw error; }
    },
    get(owner: string, sessionHash: string, id: string) { return { session: view(owned(owner, sessionHash, id)) }; },
    cancel(owner: string, sessionHash: string, id: string) {
      const entry = owned(owner, sessionHash, id);
      if (entry.committing && active(entry)) throw new ApiError(409, 'QR_COMMITTING');
      if (entry.status === 'confirmed') throw new ApiError(409, 'QR_ALREADY_CONFIRMED');
      if (active(entry)) finish(entry, 'cancelled', 'QR_CANCELLED');
      return { session: view(entry) };
    },
    async poll(owner: string, sessionHash: string, id: string) {
      const entry = owned(owner, sessionHash, id);
      if (!active(entry) || entry.inFlight || now() < entry.nextPoll) return { session: view(entry) };
      if (!entry.ticket || entry.polls >= maxPolls) { finish(entry, 'expired', 'QR_POLL_LIMIT'); return { session: view(entry) }; }
      entry.inFlight = true; entry.polls++; entry.nextPoll = now() + interval;
      try {
        const state = await client(entry).queryQr(entry.ticket);
        assertLive(entry);
        if (state.status !== 'confirmed') {
          // A delayed Init response must not regress a previously scanned session.
          if (entry.status !== 'scanned' || state.status === 'scanned') entry.status = state.status;
        } else {
          entry.accountId = state.credentials.accountId;
          delete entry.ticket; entry.status = 'confirming';
          const account = await community.authorize(owner, state.credentials, entry.device, {
            sessionHash, now, claim: () => { assertLive(entry); entry.committing = true; },
          }, entry.target, entry.controller.signal);
          entry.communityAccountId = account.id; finish(entry, 'confirmed');
        }
      } catch (error) { failed(entry, error); }
      finally { entry.inFlight = false; }
      return { session: view(entry) };
    },
  };
}
