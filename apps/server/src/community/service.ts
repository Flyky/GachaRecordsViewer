import { randomUUID } from 'node:crypto';
import type { CapabilityResult, CommunityAccount, CommunityCapabilities, CredentialKind, CredentialExportResponse } from '@gacha/contracts';
import { CommunityError, communityRepository, repositories, type CredentialAuthorization, type DatabaseConnection, type StoredCommunity } from '@gacha/db';
import { createDevice, MiyousheClient, parseCredentials, ProbeError, type DeviceContext, type GameRole, type ManualCredentials } from '@gacha/providers';
import { ApiError } from '../auth/security.js';
import { CredentialVault } from './vault.js';

export type CommunityClient = Pick<MiyousheClient, 'getLToken' | 'verifyLToken' | 'getCookieToken' | 'listRoles' | 'generateAuthKey'>;
export interface CommunityOptions { client?: (device: DeviceContext, signal?: AbortSignal) => CommunityClient }
export interface CommunityTarget { id: string; accountId: string; revision: string }
interface Bundle extends ManualCredentials { version: 1; device: DeviceContext; webTokenVersion?: 2 }
const kinds: CredentialKind[] = ['stoken', 'ltoken', 'cookieToken'];
const missing = (): CapabilityResult => ({ status: 'missing', checkedAt: null });
function capabilities(): CommunityCapabilities {
  return { identity: missing(), roles: missing(), wish: missing(), tokens: { stoken: missing(), ltoken: missing(), cookieToken: missing() }, lastValidation: missing() };
}
export function communityService(connection: DatabaseConnection, masterKey: Buffer, options: CommunityOptions = {}, now = Date.now) {
  const repo = communityRepository(connection), vault = new CredentialVault(masterKey), busy = new Set<string>();
  async function operation<T>(owner: string, action: () => Promise<T>) {
    if (busy.has(owner)) throw new ApiError(409, 'COMMUNITY_BUSY');
    busy.add(owner); try { return await action(); } finally { busy.delete(owner); }
  }
  function unpack(owner: string, row: StoredCommunity): Bundle {
    if (!row.encrypted_value || !row.credential_id || row.key_version !== 1) throw new ApiError(500, 'CREDENTIAL_DECRYPT_FAILED');
    return vault.open<Bundle>(row.encrypted_value, owner, row.id, row.credential_id);
  }
  async function publicAccount(owner: string, id: string): Promise<CommunityAccount> {
    const row = await repo.get(owner, id), caps = JSON.parse(row.capabilities_json) as CommunityCapabilities;
    return { id: row.id, provider: 'cn', accountId: row.account_id, capabilities: caps,
      credentials: kinds.map((type) => ({ type, present: caps.tokens[type].status !== 'missing', maskedValue: caps.tokens[type].status === 'missing' ? null : '••••••••' })),
      profiles: await repo.profiles(owner, id) };
  }
  async function check(input: ManualCredentials, device: DeviceContext, signal?: AbortSignal) {
    const client = options.client?.(device, signal) ?? new MiyousheClient({ device, ...(signal ? { signal } : {}) }), caps = capabilities();
    const timestamp = new Date(now()).toISOString();
    const verified = (): CapabilityResult => ({ status: 'verified', checkedAt: timestamp });
    if (!input.mid) throw new ApiError(400, input.stoken ? 'STOKEN_MID_REQUIRED' : 'CREDENTIAL_MID_REQUIRED');
    const bundle: Bundle = { version: 1, accountId: input.accountId, mid: input.mid, device, webTokenVersion: 2 };
    let roles: GameRole[] | undefined;
    if (input.stoken) {
      const credentials = { accountId: input.accountId, mid: input.mid, stoken: input.stoken };
      bundle.cookieToken = await client.getCookieToken(credentials); bundle.stoken = input.stoken; bundle.mid = input.mid;
      caps.tokens.stoken = verified(); caps.tokens.cookieToken = verified();
      try {
        const ltoken = await client.getLToken(credentials), identity = await client.verifyLToken(input.accountId, ltoken, input.mid);
        if (identity.mid !== input.mid) throw new ProbeError('role_mismatch', 'verifyLtoken');
        bundle.ltoken = ltoken; caps.tokens.ltoken = verified();
      } catch (error) {
        if (!(error instanceof ProbeError) || ['verification_required', 'cancelled', 'role_mismatch'].includes(error.code)) throw error;
        // Optional acquisition failed: do not save any unverified supplied LToken.
        caps.tokens.ltoken = { status: 'missing', checkedAt: timestamp, code: error.code };
      }
      caps.identity = verified();
    } else {
      if (input.ltoken) {
        const identity = await client.verifyLToken(input.accountId, input.ltoken, input.mid);
        if (input.mid && input.mid !== identity.mid) throw new ProbeError('role_mismatch', 'verifyLtoken');
        bundle.mid = identity.mid; bundle.ltoken = input.ltoken; caps.tokens.ltoken = verified(); caps.identity = verified();
      }
      if (input.cookieToken) { bundle.cookieToken = input.cookieToken; }
    }
    if (bundle.cookieToken) {
      roles = await client.listRoles(input.accountId, bundle.cookieToken, bundle.mid);
      if (roles.length > 32 || roles.some((role) => role.gameBiz !== 'hk4e_cn' || !['cn_gf01', 'cn_qd01'].includes(role.region) || !/^[1-9]\d{0,19}$/.test(role.uid)) || new Set(roles.map((role) => `${role.uid}:${role.region}`)).size !== roles.length) throw new ProbeError('protocol', 'roles');
      caps.tokens.cookieToken = verified(); caps.identity = verified(); caps.roles = verified();
    }
    if (caps.identity.status !== 'verified') throw new ApiError(400, 'NO_VERIFIABLE_CREDENTIAL');
    caps.wish = { status: bundle.stoken ? 'unverified' : 'missing', checkedAt: null, code: bundle.stoken ? 'authkey_not_checked' : 'stoken_required' };
    caps.lastValidation = verified();
    parseCredentials(JSON.stringify(bundle));
    return { bundle, caps, roles, client };
  }
  async function persist(owner: string, id: string, checked: Awaited<ReturnType<typeof check>>, revision: string | null, authorization?: CredentialAuthorization) {
    const credentialId = randomUUID();
    await repo.save(owner, { id, accountId: checked.bundle.accountId, mid: checked.bundle.mid ?? null, capabilitiesJson: JSON.stringify(checked.caps),
      credentialId, encryptedValue: vault.seal(checked.bundle, owner, id, credentialId), expectedRevision: revision,
      ...(checked.roles === undefined ? {} : { roles: checked.roles }), ...(authorization ? { authorization } : {}) });
    return publicAccount(owner, id);
  }
  return {
    close: () => vault.destroy(),
    get: publicAccount,
    storedCredentials: (owner: string, id: string) => operation(owner, async () => {
      let row = await repo.get(owner, id), bundle = unpack(owner, row);
      // Upgrade saved V1 web tokens once, before a task captures its credential revision.
      // Failed exchange/validation leaves the entire previous encrypted bundle intact.
      if (bundle.webTokenVersion !== 2 && bundle.stoken && bundle.mid) {
        await persist(owner, id, await check(bundle, bundle.device), row.credential_id!);
        row = await repo.get(owner, id); bundle = unpack(owner, row);
      }
      if (!bundle.mid) throw new ApiError(422, 'CREDENTIAL_MID_REQUIRED');
      return { revision: row.credential_id!, device: bundle.device, credentials: {
        accountId: bundle.accountId, ...(bundle.mid ? { mid: bundle.mid } : {}), ...(bundle.stoken ? { stoken: bundle.stoken } : {}),
        ...(bundle.ltoken ? { ltoken: bundle.ltoken } : {}), ...(bundle.cookieToken ? { cookieToken: bundle.cookieToken } : {}),
      } };
    }),
    wishCredentials: async (owner: string, profileId: string) => {
      const profile = await repositories(connection).profiles.get(owner, profileId);
      if (!profile || profile.game !== 'hk4e') throw new ApiError(404, 'PROFILE_NOT_FOUND');
      if (!profile.community_account_id || !['cn_gf01', 'cn_qd01'].includes(profile.region) || profile.timezone !== 8) throw new ApiError(422, 'PROFILE_NOT_BOUND');
      const row = await repo.get(owner, profile.community_account_id), bundle = unpack(owner, row);
      if (!bundle.stoken || !bundle.mid) throw new ApiError(422, 'STOKEN_REQUIRED');
      return { profile, communityAccountId: row.id, credentialId: row.credential_id!, device: bundle.device,
        credentials: { accountId: bundle.accountId, mid: bundle.mid, stoken: bundle.stoken } };
    },
    target: async (owner: string, id: string): Promise<CommunityTarget> => {
      const row = await repo.get(owner, id);
      if (!row.credential_id) throw new CommunityError('CREDENTIALS_CHANGED');
      return { id: row.id, accountId: row.account_id, revision: row.credential_id };
    },
    authorize: (owner: string, input: ManualCredentials, device: DeviceContext, authorization: CredentialAuthorization, target?: CommunityTarget, signal?: AbortSignal) => operation(owner, async () => {
      const parsed = parseCredentials(JSON.stringify(input));
      if (target) {
        const current = await repo.get(owner, target.id);
        if (current.credential_id !== target.revision) throw new CommunityError('CREDENTIALS_CHANGED');
        if (parsed.accountId !== target.accountId || current.account_id !== target.accountId) throw new CommunityError('COMMUNITY_IDENTITY_MISMATCH');
      }
      return persist(owner, target?.id ?? randomUUID(), await check(parsed, device, signal), target?.revision ?? null, authorization);
    }),
    list: async (owner: string) => {
      const result: CommunityAccount[] = [];
      for (const row of await repo.list(owner)) result.push(await publicAccount(owner, row.id));
      return result;
    },
    import: (owner: string, input: string, id?: string) => operation(owner, async () => {
      const existing = id ? await repo.get(owner, id) : undefined;
      const parsed = parseCredentials(input);
      if (existing && existing.account_id !== parsed.accountId) throw new CommunityError('COMMUNITY_IDENTITY_MISMATCH');
      const device = existing ? unpack(owner, existing).device : createDevice();
      return persist(owner, id ?? randomUUID(), await check(parsed, device), existing?.credential_id ?? null);
    }),
    validate: (owner: string, id: string, profileId?: string) => operation(owner, async () => {
      const existing = await repo.get(owner, id), original = unpack(owner, existing);
      const profile = profileId ? await repositories(connection).profiles.get(owner, profileId) : undefined;
      if (profileId && (!profile || profile.community_account_id !== id)) throw new CommunityError('PROFILE_NOT_BOUND');
      try {
        const checked = await check(original, original.device);
        if (profile) {
          if (!checked.bundle.stoken || !checked.bundle.mid) checked.caps.wish = { status: 'missing', checkedAt: new Date(now()).toISOString(), code: 'stoken_required', profileId: profile.id };
          else {
            const role = checked.roles?.find((role) => role.uid === profile.uid && role.region === profile.region);
            if (!role) throw new ProbeError('role_mismatch', 'authkey');
            await checked.client.generateAuthKey({ accountId: checked.bundle.accountId, mid: checked.bundle.mid, stoken: checked.bundle.stoken }, role);
            checked.caps.wish = { status: 'authkey_verified', checkedAt: new Date(now()).toISOString(), profileId: profile.id, code: 'history_not_checked' };
          }
        }
        return await persist(owner, id, checked, existing.credential_id!);
      } catch (error) {
        if (error instanceof ProbeError) {
          const caps = JSON.parse(existing.capabilities_json) as CommunityCapabilities, invalid = ['auth_invalid', 'expired', 'role_mismatch'].includes(error.code);
          const failure: CapabilityResult = { status: invalid ? 'invalid' : error.code === 'verification_required' ? 'verification_required' : 'error', checkedAt: new Date(now()).toISOString(), code: error.code };
          caps.lastValidation = failure;
          if (invalid || error.code === 'verification_required') { caps.identity = failure; caps.roles = failure; caps.wish = failure; for (const type of kinds) if (caps.tokens[type].status !== 'missing') caps.tokens[type] = failure; }
          await repo.failure(owner, id, existing.credential_id!, JSON.stringify(caps), invalid);
        }
        throw error;
      }
    }),
    reveal: (owner: string, id: string, type: CredentialKind) => operation(owner, async () => {
      const row = await repo.get(owner, id), bundle = unpack(owner, row), value = bundle[type];
      if (!value) throw new ApiError(404, 'CREDENTIAL_NOT_AVAILABLE');
      return { accountId: row.account_id, mid: bundle.mid ?? null, type, value };
    }),
    exportCredentials: (owner: string, id: string) => operation(owner, async (): Promise<CredentialExportResponse> => {
      const row = await repo.get(owner, id), bundle = unpack(owner, row);
      const credentials = parseCredentials(JSON.stringify({ accountId: bundle.accountId, mid: bundle.mid,
        stoken: bundle.stoken, ltoken: bundle.ltoken, cookieToken: bundle.cookieToken }));
      return { credentials };
    }),
    unlink: (owner: string, id: string) => operation(owner, async () => { await repo.remove(owner, id); }),
  };
}
