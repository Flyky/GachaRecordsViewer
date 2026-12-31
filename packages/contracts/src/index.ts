import manifest from '../../../package.json' with { type: 'json' };
export * from './fgo.js';
export * from './fgo-archive.js';
export const APP_NAME = 'GachaRecordsViewer';
export const APP_VERSION = manifest.version;

/** Process liveness only. Database readiness has its own endpoint. */
export interface HealthResponse {
  status: 'ok';
  service: typeof APP_NAME;
  version: string;
}

export interface LocalUser {
  id: string;
  username: string;
  isInitialPassword: boolean;
  createdAt: string;
}

export interface UserSessionResponse { user: LocalUser; csrfToken: string }
export interface AdminSessionResponse { admin: { username: 'admin' }; csrfToken: string }
export interface AdminUserSummary extends LocalUser {
  communityCount: number;
  fgoAccountCount: number;
  fgoProfileCount: number;
  lastLoginAt: string | null;
}
export interface AdminUsersResponse { users: AdminUserSummary[] }
export interface AdminUserDetail extends AdminUserSummary {
  lastRefreshAt: string | null;
  lastCheckinAt: string | null;
  communityAccounts: string[];
  fgoProfiles: { masterId: string; name: string; level: number | null; capturedAt: string | null; recordCount: number }[];
  profiles: { accountId: string | null; uid: string; region: string; recordCount: number }[];
}
export type DictionarySource = 'github' | 'api';
export interface AccountPasswordResponse { user: LocalUser; initialPassword: '12345678' }
export interface ApiErrorResponse { error: { code: string } }

export interface ImportProfileReport {
  index: number; uid: string; timezone: number; lang: string | null;
  targetProfileId: string | null; dataVersion: number | null;
  total: number; inserted: number; duplicates: number; enriched: number;
  conflicts: number; conflictDetails: { id: string; fields: string[] }[];
  blockers: string[]; metadataWarnings: number; metadataIncomplete: number; metadataConflicts: number;
  firstTime: string | null; lastTime: string | null;
}
export interface ImportPreviewResponse {
  version: 'v4.0' | 'v4.1' | 'v4.2' | 'raw-v1'; fileHash: string; previewToken: string; expiresAt: number;
  profiles: ImportProfileReport[]; skippedBlocks: string[]; warnings: string[];
}
export interface ImportResultResponse { batchId: string; profiles: ImportProfileReport[]; skippedBlocks: string[] }
export interface GameProfileSummary {
  id: string; uid: string; game: 'hk4e'; region: string; timezone: number; lang: string | null;
  historyStatus: string; dataVersion: number; recordCount: number;
  firstTime: string | null; lastTime: string | null; metadataIncomplete: number;
}
export interface ProfilesResponse { profiles: GameProfileSummary[] }

export const RECORD_POOLS = ['100', '200', '301', '302', '500'] as const;
export type RecordPool = typeof RECORD_POOLS[number];
export const RECORD_PAGE_SIZES = [20, 50, 100, 200] as const;
export interface RecordFilters {
  from?: string; to?: string; pools?: RecordPool[]; itemTypes?: ('character' | 'weapon')[];
  ranks?: (3 | 4 | 5)[]; name?: string; order?: 'asc' | 'desc';
}
export interface RecordPageRequest extends RecordFilters { page?: number; pageSize?: typeof RECORD_PAGE_SIZES[number] }
export interface RecordListItem {
  id: string; itemId: string | null; time: string; name: string | null; itemType: 'character' | 'weapon' | null;
  rank: 3 | 4 | 5 | null; gachaType: string; pool: RecordPool; groupOrdinal: number;
  metadataStatus: 'complete' | 'incomplete' | 'conflict';
  pity: { count: number | null; status: 'exact' | 'partial-history' | 'unknown-rarity'; reasons: ('unknown-start' | 'known-gap' | 'unknown-rarity')[] };
}
export interface RecordPageResponse {
  profileId: string; uid: string; timezone: number; historyCount: number; total: number;
  page: number; pageSize: number; pageCount: number; records: RecordListItem[];
  totalsByPool: Partial<Record<RecordPool, number>>; metadataIncomplete: boolean;
}

export interface AnalysisMetadata { incompleteRecords: number; conflictRecords: number; unknownRankRecords: number }
export interface AnalysisContext { profileId: string; uid: string; timezone: number; dataVersion: number; dictionaryVersion: string; bannerVersion: string; historyCount: number; metadataIssues: AnalysisMetadata }
export interface ItemStatistic { itemId: string | null; key?: string; name: string | null; quantity: number }
export interface ItemAnalysisResponse extends AnalysisContext {
  itemType: 'character' | 'weapon'; order: 'asc' | 'desc'; selectedTypeCount: number; otherTypeCount: number;
  groups: { rank: 3 | 4 | 5; total: number; items: ItemStatistic[] }[];
  unclassified: { total: number; items: (ItemStatistic & { reasons: ('unknown-type' | 'unknown-rank' | 'conflicting-metadata' | 'unsupported-combination')[] })[] };
}
export interface MonthlyCounts { total: number; fiveStars: number; standard: number; characterEvent: number; weaponEvent: number }
export interface MonthlyAnalysisResponse extends AnalysisContext {
  months: (MonthlyCounts & { month: string })[]; totals: MonthlyCounts; fiveStarCountsIncomplete: boolean;
}
export interface DailyAnalysisResponse extends AnalysisContext {
  year: number; pool: RecordPool | null; calendarTimeZone: 'Asia/Shanghai'; availableYears: number[];
  days: { date: string; count: number }[]; total: number; maxDailyCount: number; hasRecords: boolean;
}
export interface LuckAnalysisResponse extends AnalysisContext {
  pools: { pool: '301' | '302' | '200' | '500'; totalPulls: number; fiveStars: number; completeIntervals: number;
    excludedFiveStars: number; averageFiveStarPulls: number | null; observedPullsPerFiveStar: number | null; unknownRankRecords: number }[];
  bannerSource: { name: string; revision: string; url: string; firstStart: string | null; lastEnd: string | null };
  character: { upFiveStars: number; offBannerFiveStars: number; unclassifiedFiveStars: number; unknownStateFiveStars: number; inconsistentFiveStars: number;
    smallAttempts: number; smallWins: number; smallLosses: number; guaranteedUps: number; smallWinRate: number | null;
    averageUpPulls: number | null; upCostSamples: number; maxWinStreak: number | null; maxLossStreak: number | null };
}

export type CredentialKind = 'stoken' | 'ltoken' | 'cookieToken';
export interface CapabilityResult {
  status: 'verified' | 'unverified' | 'missing' | 'invalid' | 'verification_required' | 'error' | 'authkey_verified';
  checkedAt: string | null; code?: string;
}
export interface CommunityCapabilities {
  identity: CapabilityResult; roles: CapabilityResult; wish: CapabilityResult & { profileId?: string };
  tokens: Record<CredentialKind, CapabilityResult>;
  lastValidation: CapabilityResult;
}
export interface CommunityAccount {
  id: string; provider: 'cn'; accountId: string; capabilities: CommunityCapabilities;
  credentials: { type: CredentialKind; present: boolean; maskedValue: string | null }[];
  profiles: { id: string; uid: string; region: string; timezone: number }[];
}
export interface CommunityAccountsResponse { accounts: CommunityAccount[] }
export interface CredentialRevealResponse { accountId: string; mid: string | null; type: CredentialKind; value: string }
export interface ImportableCredentials { accountId: string; mid?: string; stoken?: string; ltoken?: string; cookieToken?: string }
export interface CredentialExportResponse { credentials: ImportableCredentials }
export interface DictionaryStatus {
  source: string; version: string; count: number; updatedAt: string;
  storage: 'builtin' | 'database'; updating: boolean; cacheWarning: boolean;
}

export interface MiyousheQrSession {
  id: string;
  status: 'creating' | 'waiting' | 'scanned' | 'confirming' | 'confirmed' | 'cancelled' | 'expired' | 'verification_required' | 'failed';
  expiresAt: string; pollAfterMs: number; communityAccountId?: string; code?: string;
  failure?: { stage: string; upstreamCode?: number };
}
export interface MiyousheQrResponse { session: MiyousheQrSession }
export interface MiyousheQrCreateResponse extends MiyousheQrResponse { qrUrl: string }

export type SyncPool = '100' | '200' | '301' | '302' | '500';
export interface SyncPoolProgress {
  pool: SyncPool; status: 'queued' | 'running' | 'retrying' | 'completed' | 'failed';
  pages: number; fetched: number; inserted: number; duplicates: number; enriched: number; retries: number; authKeyRenewals: number;
  code: string | null; stopReason: 'upstream_end' | 'checkpoint' | null;
}
export interface SyncJob {
  id: string; profileId: string; status: 'queued' | 'running' | 'retrying' | 'completed' | 'partial' | 'failed' | 'cancelled' | 'interrupted';
  mode: 'incremental' | 'full'; createdAt: string; updatedAt: string; finishedAt: string | null; retryOf: string | null;
  failureCode: string | null; pools: SyncPoolProgress[];
}
export interface SyncJobResponse { job: SyncJob }
export interface SyncJobsResponse { jobs: SyncJob[] }
export type OperationStatus = 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
export interface OperationJob { id: string; status: OperationStatus; createdAt: string; updatedAt: string; finishedAt: string | null; code: string | null }
export type CheckinGame = 'hk4e_cn' | 'hkrpg_cn' | 'nap_cn';
export interface CheckinResult {
  communityAccountId: string; accountId: string; game: CheckinGame | null; uid: string | null; region: string | null; nickname: string | null;
  status: 'pending' | 'signed' | 'already_signed' | 'no_roles' | 'failed' | 'verification_required'; code: string | null;
  failure?: CommunityTaskFailure;
}
export interface CheckinJob extends OperationJob { results: CheckinResult[]; accountsCompleted: number; accountsTotal: number }
export interface CheckinJobResponse { job: CheckinJob | null }
export interface CommunityTaskFailure { code: string; stage?: string; upstreamCode?: number }
export type CommunityTaskKind = 'authorization' | 'validation' | 'checkin' | 'sync';
export interface CommunityHistoryTask {
  id: string; kind: CommunityTaskKind; source: 'qr' | 'manual' | 'automatic';
  status: 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled' | 'expired' | 'verification_required' | 'interrupted';
  createdAt: string; finishedAt: string | null; communityAccountId: string | null; accountId: string | null; uid: string | null;
  failure?: CommunityTaskFailure;
  counts: Partial<Record<'fetched' | 'inserted' | 'duplicates' | 'enriched' | 'signed' | 'alreadySigned' | 'failed', number>>;
  details: { accountId?: string; uid?: string; game?: CheckinGame; pool?: string; status: string; failure?: CommunityTaskFailure }[];
}
export interface CommunityHistoryResponse {
  generatedAt: string; accounts: CommunityAccount[]; tasks: CommunityHistoryTask[]; total: number; page: number; pageSize: number;
  active: CommunityHistoryTask[]; storageWarning: boolean;
  latest: { communityAccountId: string; authorization: string | null; sync: string | null; checkin: string | null }[];
}
export const AUTO_CHECKIN_MIN_MINUTE = 90;
export const AUTO_CHECKIN_MAX_MINUTE = 1350;
export const AUTO_CHECKIN_STEP_MINUTE = 10;
export interface AutoCheckinInput { enabled: boolean; startMinute: number; endMinute: number }
export interface AutoCheckinRun {
  day: string; scheduledFor: string; jobId: string; startedAt: string | null; finishedAt: string | null;
  status: OperationStatus | 'skipped' | 'interrupted'; code: string | null;
  signed: number; alreadySigned: number; failed: number;
}
export interface AutoCheckinSettings extends AutoCheckinInput {
  timezone: 'Asia/Shanghai'; nextRunAt: string | null; lastRun: AutoCheckinRun | null; updatedAt: string | null;
}
export const WISH_LINK_REGIONS = [
  { value: 'cn_gf01', label: '国服官服', timezone: 8, overseas: false },
  { value: 'cn_qd01', label: '国服渠道服', timezone: 8, overseas: false },
  { value: 'os_usa', label: '美服', timezone: -5, overseas: true },
  { value: 'os_euro', label: '欧服', timezone: 1, overseas: true },
  { value: 'os_asia', label: '亚服', timezone: 8, overseas: true },
  { value: 'os_cht', label: '台港澳服', timezone: 8, overseas: true },
] as const;
export type WishLinkRegion = typeof WISH_LINK_REGIONS[number]['value'];
export interface WishLinkJob extends OperationJob {
  uid: string | null; profileId: string | null; region: WishLinkRegion;
  pools: { pool: SyncPool; status: 'queued' | 'running' | 'completed' | 'failed'; pages: number; fetched: number; inserted: number; duplicates: number; enriched: number; code: string | null }[];
}
export interface WishLinkJobResponse { job: WishLinkJob | null }

export const API_MOCK_FORMATS = ['wish-link', 'miyoushe', 'uigf'] as const;
export type ApiMockFormat = typeof API_MOCK_FORMATS[number];
export interface ApiMockLink {
  id: string; profileId: string; uid: string; format: ApiMockFormat;
  recordCount: number; createdAt: number; expiresAt: number; url: string;
}
export interface ApiMockResponse { link: ApiMockLink | null; serverTime: number }

export interface BannerStatus {
  unresolvedMembers?: number;
  source: string; version: string; count: number; firstStart: string; lastEnd: string; updatedAt: string;
  storage: 'builtin' | 'database'; updating: boolean; cacheWarning: boolean;
}
export interface FeatureSettings { genshinTopup: boolean; fgoOnline: boolean; updatedAt: string | null }
export interface DataSourceSettings { githubProxy: string; updatedAt: string | null }
export const DICTIONARY_RESOURCES = (['characters', 'weapons'] as const).flatMap((folder) =>
  (['ChineseSimplified', 'English'] as const).map((language) => ({ folder, language,
    label: `${folder === 'characters' ? '角色' : '武器'} · ${language === 'ChineseSimplified' ? '简体中文' : '英文'}`,
    url: `https://genshin-db-api.vercel.app/api/v5/${folder}?query=names&matchCategories=true&verboseCategories=true&resultLanguage=${language}`,
  })));
export const BANNER_SOURCE_URL = 'https://raw.githubusercontent.com/MadeBaruna/paimon-moe/main/src/data/banners.js';
export const BANNER_JSON_URL = 'https://raw.githubusercontent.com/Flyky/GachaRecordsViewer/main/packages/gacha-core/src/catalog/character-banners.json';
export type TopupMethod = 'alipay' | 'wechatpay';
export interface TopupRole { uid: string; region: 'cn_gf01'; nickname: string }
export interface TopupGoods { id: string; name: string; amount: number; currency: 'CNY'; tier: string; available: boolean; description: string }
export interface TopupCatalog { roles: TopupRole[]; uid: string | null; goods: TopupGoods[]; methods: TopupMethod[] }
export interface TopupQuote { id: string; communityAccountId: string; accountId: string; role: TopupRole; goods: TopupGoods; method: TopupMethod; expiresAt: number }
export type TopupStatus = 'creating' | 'pending' | 'paid' | 'unknown' | 'verification_required' | 'failed' | 'archived';
export interface TopupOrder {
  id: string; communityAccountId: string; accountId: string; uid: string; region: 'cn_gf01'; goodsId: string; goodsName: string;
  amount: number; currency: 'CNY'; method: TopupMethod; status: TopupStatus; createdAt: string; updatedAt: string;
  orderNo: string | null; qrUrl: string | null; expiresAt: number | null; code: string | null;
}

export const FGO_RESOURCES = {
  dictionary: [
    { label: '从者、概念礼装与强化素材', url: 'https://api.atlasacademy.io/export/CN/basic_svt.json' },
    { label: '指令纹章', url: 'https://api.atlasacademy.io/export/CN/basic_command_code.json' },
  ],
  banners: [{ label: '国服历史卡池', url: 'https://api.atlasacademy.io/export/CN/nice_gacha.json' }],
} as const;
export type FgoResource = keyof typeof FGO_RESOURCES;
export interface FgoResourceStatus {
  count: number; version: string; updatedAt: string | null; source: 'direct' | 'manual' | null;
  retained: number; updating: boolean; cacheWarning: boolean;
  servants?: number; equips?: number; commandCodes?: number; featuredPools?: number;
}
