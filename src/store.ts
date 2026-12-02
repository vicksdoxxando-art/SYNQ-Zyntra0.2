import {
  generateRecoveryCodes,
  generateSalt,
  hashSecret,
} from '@/utils/security';
import {
  clearChatDeletedOverride,
  cloudAcknowledgeWarning,
  cloudAddComment,
  cloudAddHighlight,
  cloudAddStory,
  cloudAdminAction,
  cloudCreateDm,
  cloudCreateGroup,
  cloudCreatePost,
  cloudCreateRequest,
  cloudDeleteChat,
  cloudDeleteComment,
  cloudDeleteHighlight,
  cloudDeleteNote,
  cloudDeleteOwnAccount,
  cloudDeletePost,
  cloudDeleteStory,
  cloudMarkChatRead,
  cloudMarkNotificationsRead,
  cloudPatchChat,
  cloudPublishAnnouncement,
  cloudSaveWatchParty,
  cloudSendMessage,
  cloudSentinelaShutdown,
  cloudSubmitReport,
  cloudToggleCommentLike,
  cloudToggleFollow,
  cloudToggleLike,
  cloudToggleSave,
  cloudUpdateProfile,
  cloudUpsertNote,
  cloudUpvoteRequest,
  cloudViewStory,
  makeDmChatId,
} from '@/services/cloudSync';

export type MediaKind = 'image' | 'gif' | 'video';

export interface TextOverlayItem {
  id: string;
  text: string;
  color: string;
  x: number; // percentage 0-100
  y: number; // percentage 0-100
}

export interface PreparedMedia {
  kind: MediaKind;
  dataUrl: string;
  posterUrl?: string;
  mimeType: string;
  name: string;
  exifStripped?: boolean;
  filter?: string;
  isBoomerang?: boolean;
  textOverlays?: TextOverlayItem[];
}

export interface ProfileBadge {
  id: string;
  label: string;
  dataUrl: string;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  cover: string;
  explicit?: boolean;
  previewUrl?: string;
  startSec?: number;
  durationSec: number; // 15 or 30
}

export interface StatusBubble {
  emoji: string;
  text: string;
  music?: MusicTrack;
}

export type ConnectionPlatform =
  | 'spotify'
  | 'steam'
  | 'playstation'
  | 'xbox'
  | 'riot'
  | 'roblox';

export interface UserConnection {
  platform: ConnectionPlatform;
  connected: boolean;
  username: string;
  showOnProfile: boolean;
  currentGame?: string;
  playingNow?: boolean;
  startedAt?: number;
}

export interface SpotifyActivity {
  title: string;
  artist: string;
  album: string;
  cover: string;
  elapsedSec: number;
  durationSec: number;
  previewUrl?: string;
  externalUrl?: string;
  active: boolean;
}

export interface UserSettings {
  // Básicos - Notificações
  pushNotifications: boolean;
  soundEffects: boolean;
  messagePreviews: boolean;
  // Básicos - Mídia & Interface
  autoPlayReels: boolean;
  startVideosMuted: boolean;
  autoPlayNotesMusic: boolean;
  dataSaverMode: boolean;
  reducedMotion: boolean;
  // Avançados - Privacidade
  privateAccount: boolean;
  allowDmsFrom: 'everyone' | 'followers' | 'nobody';
  showActivityStatus: boolean;
  readReceipts: boolean;
  confirmExternalLinks: boolean;
  // Avançados - Segurança & Anti-OSINT
  stripExifOnUpload: boolean;
  blurSensitiveMedia: boolean;
  twoFactorEnabled: boolean;
  appLockEnabled: boolean;
  appLockTimeoutSec: 0 | 60 | 300;
  mutedKeywords: string[];
}

export interface UserSecurity {
  salt: string;
  pinHash?: string;
  passcodeHash?: string;
  recoveryCodesHashes?: string[];
  failedAttempts: number;
  lockedUntil?: number;
  lastSecurityAuditAt?: number;
}

export type VerificationTier = 'none' | 'blue' | 'monochrome' | 'gold' | 'platinum';

export interface AuthUser {
  id: string;
  name: string;
  handle: string;
  email: string;
  avatar?: string;
  banner?: string;
  bio: string;
  statusBubble: StatusBubble;
  link: string;
  bioSong?: MusicTrack;
  spotifyActivity: SpotifyActivity;
  connections: UserConnection[];
  badges: ProfileBadge[];
  followersList: string[];
  followingList: string[];
  role: 'owner' | 'moderator' | 'user';
  badgeTier: VerificationTier;
  verified?: boolean;
  isFounder?: boolean;
  isOfficial?: boolean;
  authorizedUserIds?: string[];
  isGhost?: boolean;
  suspended?: boolean;
  suspendedReason?: string;
  banned?: boolean;
  warningMessage?: string;
  warningAt?: number;
  lastSessionIp?: string;
  settings?: UserSettings;
  security?: UserSecurity;
  createdAt: number;
}

export interface PostComment {
  id: string;
  authorId: string;
  author: string;
  handle: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  authorBadgeTier?: VerificationTier;
  isOfficial?: boolean;
  text: string;
  createdAt: number;
  likes: number;
  likedByIds?: string[];
}

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  authorBadgeTier?: VerificationTier;
  isOfficial?: boolean;
  caption: string;
  media?: PreparedMedia;
  music?: MusicTrack;
  kind: 'reel' | 'post';
  niche?: string;
  tags?: string[];
  audioTrack?: string;
  likes: number;
  likedByIds: string[];
  savedByIds: string[];
  comments: PostComment[];
  createdAt: number;
}

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  authorBadgeTier?: VerificationTier;
  caption: string;
  media: PreparedMedia;
  music?: MusicTrack;
  createdAt: number;
  viewedByIds: string[];
}

export interface ProfileHighlight {
  id: string;
  ownerId: string;
  title: string;
  coverUrl: string;
  items: StoryItem[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName?: string;
  text: string;
  media?: PreparedMedia;
  createdAt: number;
}

export interface ChatNote {
  userId: string;
  handle: string;
  name: string;
  avatar?: string;
  text: string;
  music?: MusicTrack;
  updatedAt: number;
}

export interface ChatThread {
  id: string;
  isOfficial?: boolean;
  isGroup?: boolean;
  ownerId?: string;
  participantIds: string[];
  peerId: string;
  peerName: string;
  peerHandle: string;
  peerAvatar?: string;
  customNickname?: string;
  muted?: boolean;
  blocked?: boolean;
  statusText: string;
  unread: number;
  messages: ChatMessage[];
}

export interface CryptoAsset {
  id: string;
  symbol: string;
  name: string;
  price: number;
  change24h: number;
  change1h?: number;
  change5m?: number;
  marketCap: string;
  volume24h: string;
  high24h: number;
  low24h: number;
  sparkline: number[];
  starred?: boolean;
  category?: 'major' | 'meme';
  source?: 'coingecko' | 'coincap' | 'dexscreener';
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  tokenAddress?: string;
  dexUrl?: string;
  logoUrl?: string;
  liquidityUsd?: number;
  liquidityFormatted?: string;
  fdvUsd?: number;
  fdvFormatted?: string;
  txns24h?: { buys: number; sells: number };
  pairCreatedAt?: number;
}

export type ReportTargetType = 'story' | 'post' | 'reel' | 'chat' | 'profile';

export interface ReportEntry {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  targetUserId: string;
  targetHandle: string;
  reporterId: string;
  reporterHandle: string;
  reason: string;
  contentPreview: string;
  createdAt: number;
  status: 'open' | 'resolved' | 'dismissed';
}

export interface CommunityRequest {
  id: string;
  title: string;
  category: 'Movie' | 'Series' | 'Anime';
  note: string;
  authorId: string;
  authorHandle: string;
  upvoterIds: string[];
  status: 'Pending' | 'Approved' | 'Added';
  createdAt: number;
}

export interface OfficialAnnouncement {
  id: string;
  title: string;
  body: string;
  tag: 'Announcement' | 'Trailer' | 'Cinema';
  videoUrl?: string;
  posterUrl?: string;
  createdAt: number;
}

export interface NotificationItem {
  id: string;
  category: 'following' | 'comment' | 'system';
  actorHandle: string;
  actorName: string;
  text: string;
  createdAt: number;
  read: boolean;
}

export interface LoginActivityEntry {
  id: string;
  userId: string;
  handle: string;
  method: 'Account' | 'Ghost ID' | 'Official Switch';
  device: string;
  sessionIp: string;
  createdAt: number;
}

export interface WatchPartyState {
  roomId: string;
  videoUrl: string;
  title: string;
  playing: boolean;
  currentTime: number;
  updatedAt: number;
  ownerId?: string;
  ownerName?: string;
  ownerHandle?: string;
  uploaderId?: string;
  uploaderName?: string;
  uploaderHandle?: string;
  roomShutdown?: boolean;
  shutdownAlertId?: string;
  messages: { id: string; sender: string; text: string; createdAt: number }[];
}

export interface SentinelaParticipant {
  uid: string;
  name: string;
  handle: string;
  sessionIp: string;
}

export interface SentinelaAlert {
  id: string;
  code: 'CRITICAL_CSAM';
  timestamp: string;
  createdAt: number;
  roomId: string;
  roomTitle: string;
  offendingLink: string;
  detectedTrigger: 'link' | 'title' | 'chat' | 'frame';
  reason: string;
  roomOwner: SentinelaParticipant;
  uploader: SentinelaParticipant;
  participants: SentinelaParticipant[];
  status: 'active_freeze' | 'banned' | 'resolved';
}

const STORAGE_KEYS = {
  BRAND_NAME: 'synq_v4_brand_name',
  ACCOUNTS: 'synq_v4_accounts',
  CURRENT_USER_ID: 'synq_v4_current_user_id',
  RETURN_OWNER_ID: 'synq_v4_return_owner_id',
  POSTS: 'synq_v4_posts',
  STORIES: 'synq_v4_stories',
  HIGHLIGHTS: 'synq_v4_highlights',
  CHATS: 'synq_v4_chats',
  CHAT_NOTES: 'synq_v4_chat_notes',
  CRYPTO: 'synq_v4_crypto',
  CRYPTO_STARRED: 'synq_v4_crypto_starred',
  REPORTS: 'synq_v4_reports',
  REQUESTS: 'synq_v4_requests',
  OFFICIAL_ANNOUNCEMENTS: 'synq_v4_official_announcements',
  NOTIFICATIONS: 'synq_v4_notifications',
  LOGIN_ACTIVITY: 'synq_v4_login_activity',
  WATCH_PARTY: 'synq_v4_watch_party',
  SAVED_TRACKS: 'synq_v4_saved_tracks',
  SENTINELA_ALERTS: 'synq_v4_sentinela_alerts',
  DEVICE_ACCOUNT_IDS: 'synq_v4_device_accounts',
};

export const OFFICIAL_CHANNEL_ID = 'synq-official';
export const OFFICIAL_HANDLE = '@synq.official';
export const APP_LOGO = '/assets/aistudio/Logotipo_SYNQ_Orbital_em_Preto_e_Branco_4c90b386.png';
export const OFFICIAL_AVATAR = APP_LOGO;

export const OFFICIAL_PRESETS: Array<{
  id: string;
  name: string;
  handle: string;
  bio: string;
}> = [
  {
    id: OFFICIAL_CHANNEL_ID,
    name: 'SYNQ Official',
    handle: OFFICIAL_HANDLE,
    bio: 'Canal oficial principal e anúncios da plataforma SYNQ.',
  },
  {
    id: 'synq-cinema',
    name: 'SYNQ Cinema',
    handle: '@synq.cinema',
    bio: 'Estreias Watch Party, trailers e transmissões ao vivo SYNQ.',
  },
  {
    id: 'synq-suporte',
    name: 'SYNQ Suporte',
    handle: '@synq.suporte',
    bio: 'Atendimento oficial, verificação e segurança SYNQ.',
  },
];

export function isOfficialAccountId(id: string | null | undefined): boolean {
  if (!id) return false;
  return OFFICIAL_PRESETS.some((p) => p.id === id) || id.startsWith('synq-official-');
}

export const VIDEO_NICHES = [
  'Funk',
  'Trap / Rap',
  'Phonk / Drift',
  'Eletrônica',
  'Games',
  'Anime / Edit',
  'Cinema',
  'Lifestyle',
  'Humor / Memes',
  'Música',
] as const;

const OWNER_BADGE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#1A1A20" stroke="#00D18F" stroke-width="1.8"/><path d="M8.5 12.2l2.3 2.3 4.8-5.1" stroke="#00D18F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
)}`;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  pushNotifications: true,
  soundEffects: true,
  messagePreviews: true,
  autoPlayReels: true,
  startVideosMuted: false,
  autoPlayNotesMusic: true,
  dataSaverMode: false,
  reducedMotion: false,
  privateAccount: false,
  allowDmsFrom: 'everyone',
  showActivityStatus: true,
  readReceipts: true,
  confirmExternalLinks: true,
  stripExifOnUpload: true,
  blurSensitiveMedia: false,
  twoFactorEnabled: false,
  appLockEnabled: false,
  appLockTimeoutSec: 0,
  mutedKeywords: [],
};

export const DEFAULT_CONNECTIONS: UserConnection[] = [
  { platform: 'spotify', connected: false, username: '', showOnProfile: true },
  { platform: 'steam', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'playstation', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'xbox', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'riot', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'roblox', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
];

export const EMPTY_SPOTIFY_ACTIVITY: SpotifyActivity = {
  title: '',
  artist: '',
  album: '',
  cover: '',
  elapsedSec: 0,
  durationSec: 0,
  active: false,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Handle storage quota cleanly
  }
}

export function getBrandName(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.BRAND_NAME)?.trim() || 'SYNQ';
  } catch {
    return 'SYNQ';
  }
}

export function setBrandName(name: string): string {
  const clean = name.trim().slice(0, 24) || 'SYNQ';
  try {
    localStorage.setItem(STORAGE_KEYS.BRAND_NAME, clean);
  } catch {
    // ignore
  }
  void cloudAdminAction('set_brand', { brandName: clean });
  return clean;
}

function dedupeIds(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.filter((x): x is string => typeof x === 'string' && x.length > 0)));
}

export function reconcileFollowSymmetry(accounts: AuthUser[]): AuthUser[] {
  const followerSets = new Map<string, Set<string>>();
  for (const acc of accounts) {
    followerSets.set(acc.id, new Set(dedupeIds(acc.followersList)));
  }
  for (const acc of accounts) {
    const following = dedupeIds(acc.followingList);
    for (const targetId of following) {
      const set = followerSets.get(targetId);
      if (set) set.add(acc.id);
    }
  }
  return accounts.map((acc) => ({
    ...acc,
    followingList: dedupeIds(acc.followingList),
    followersList: Array.from(followerSets.get(acc.id) ?? dedupeIds(acc.followersList)),
  }));
}

function enrichPostsFromAccounts(posts: Post[], accounts: AuthUser[]): Post[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const byHandle = new Map(accounts.map((a) => [a.handle.toLowerCase(), a]));

  return posts.map((post) => {
    const postAuthor = byId.get(post.authorId) ?? byHandle.get(post.authorHandle.toLowerCase());
    const likedByIds = dedupeIds(post.likedByIds);
    const savedByIds = dedupeIds(post.savedByIds);
    const comments: PostComment[] = (Array.isArray(post.comments) ? post.comments : []).map((c) => {
      const handleMatched = byHandle.get((c.handle || '').toLowerCase());
      const cAuthor = handleMatched?.isOfficial
        ? handleMatched
        : byId.get(c.authorId) ?? handleMatched;
      const cLikedByIds = dedupeIds(c.likedByIds);
      const tier = cAuthor
        ? resolveBadgeTier(cAuthor)
        : c.authorBadgeTier ?? (c.authorVerified ? 'blue' : 'none');
      return {
        ...c,
        author: cAuthor?.name || c.author || 'Usuário SYNQ',
        handle: cAuthor?.handle || c.handle || '@synq',
        authorAvatar: cAuthor?.avatar ?? c.authorAvatar,
        authorBadgeTier: tier,
        authorVerified: tier !== 'none',
        isOfficial: Boolean(cAuthor?.isOfficial ?? c.isOfficial),
        likedByIds: cLikedByIds,
        likes: Math.max(Number(c.likes || 0), cLikedByIds.length),
      };
    });
    const postTier = postAuthor
      ? resolveBadgeTier(postAuthor)
      : post.authorBadgeTier ?? (post.authorVerified ? 'blue' : 'none');

    return {
      ...post,
      authorName: postAuthor?.name || post.authorName,
      authorHandle: postAuthor?.handle || post.authorHandle,
      authorAvatar: postAuthor?.avatar ?? post.authorAvatar,
      authorBadgeTier: postTier,
      authorVerified: postTier !== 'none',
      isOfficial: Boolean(postAuthor?.isOfficial ?? post.isOfficial),
      likedByIds,
      likes: likedByIds.length,
      savedByIds,
      comments,
    };
  });
}

export function hydrateFromCloudPayload(payload: {
  brandName?: string;
  accounts?: AuthUser[];
  posts?: Post[];
  stories?: StoryItem[];
  highlights?: ProfileHighlight[];
  chats?: ChatThread[];
  chatNotes?: ChatNote[];
  reports?: ReportEntry[];
  requests?: CommunityRequest[];
  officialAnnouncements?: OfficialAnnouncement[];
  notifications?: NotificationItem[];
  sentinelaAlerts?: SentinelaAlert[];
}): void {
  if (payload.brandName) {
    try {
      localStorage.setItem(STORAGE_KEYS.BRAND_NAME, payload.brandName.trim() || 'SYNQ');
    } catch {
      // ignore
    }
  }

  let effectiveAccounts = getAccounts();
  if (Array.isArray(payload.accounts) && payload.accounts.length > 0) {
    const existingList = readJson<AuthUser[]>(STORAGE_KEYS.ACCOUNTS, []);
    const existingMap = new Map(existingList.map((a) => [a.id, a]));
    const remoteIds = new Set(payload.accounts.map((r) => r.id));

    const currentId = getCurrentUserId();
    const returnId = getReturnOwnerId();
    const mergedRemote = payload.accounts.map((remote) => {
      const local = existingMap.get(remote.id);
      const isSelf = remote.id === currentId || remote.id === returnId;
      return enforceRoleInvariant({
        ...remote,
        email: isSelf ? (remote.email || local?.email || '') : '',
        avatar: remote.avatar ?? local?.avatar,
        banner: remote.banner ?? local?.banner,
        bio: remote.bio || local?.bio || '',
        isGhost: Boolean(remote.isGhost || local?.isGhost || isGhostUser(remote)),
        followersList: dedupeIds([...(remote.followersList || []), ...(local?.followersList || [])]),
        followingList:
          Array.isArray(remote.followingList)
            ? dedupeIds(remote.followingList)
            : dedupeIds(local?.followingList),
        security: isSelf ? (local?.security ?? remote.security) : undefined,
      });
    });

    // Preserva contas oficiais (@synq.*) e contas locais Ghost/não-UUID que não vêm da tabela Supabase profiles
    const preservedLocals = existingList
      .filter((a) => !remoteIds.has(a.id) && (a.isOfficial || isOfficialAccountId(a.id) || a.id.startsWith('ghost-') || a.id.startsWith('usr-')))
      .map(enforceRoleInvariant);

    const combined = [...mergedRemote, ...preservedLocals];
    for (const preset of OFFICIAL_PRESETS) {
      if (!combined.some((a) => a.id === preset.id)) {
        combined.push(
          buildNewUser({
            id: preset.id,
            name: preset.name,
            handle: preset.handle,
            bio: preset.bio,
            isOfficial: true,
          })
        );
      }
    }

    effectiveAccounts = reconcileFollowSymmetry(combined);
    writeJson(STORAGE_KEYS.ACCOUNTS, effectiveAccounts);
  }

  if (Array.isArray(payload.posts)) {
    const enriched = enrichPostsFromAccounts(payload.posts, effectiveAccounts);
    writeJson(STORAGE_KEYS.POSTS, enriched);
  }
  if (Array.isArray(payload.stories)) {
    const byId = new Map(effectiveAccounts.map((a) => [a.id, a]));
    const enrichedStories = payload.stories.map((s) => {
      const author = byId.get(s.authorId);
      if (!author) return s;
      const tier = resolveBadgeTier(author);
      return {
        ...s,
        authorName: author.name,
        authorHandle: author.handle,
        authorAvatar: author.avatar ?? s.authorAvatar,
        authorBadgeTier: tier,
        authorVerified: tier !== 'none',
      };
    });
    writeJson(STORAGE_KEYS.STORIES, enrichedStories);
  }
  if (Array.isArray(payload.highlights)) writeJson(STORAGE_KEYS.HIGHLIGHTS, payload.highlights);
  if (Array.isArray(payload.chats)) writeJson(STORAGE_KEYS.CHATS, payload.chats);
  if (Array.isArray(payload.chatNotes)) writeJson(STORAGE_KEYS.CHAT_NOTES, payload.chatNotes);
  if (Array.isArray(payload.reports)) writeJson(STORAGE_KEYS.REPORTS, payload.reports);
  if (Array.isArray(payload.requests)) writeJson(STORAGE_KEYS.REQUESTS, payload.requests);
  if (Array.isArray(payload.officialAnnouncements)) {
    writeJson(STORAGE_KEYS.OFFICIAL_ANNOUNCEMENTS, payload.officialAnnouncements);
  }
  if (Array.isArray(payload.notifications)) writeJson(STORAGE_KEYS.NOTIFICATIONS, payload.notifications);
  if (Array.isArray(payload.sentinelaAlerts)) writeJson(STORAGE_KEYS.SENTINELA_ALERTS, payload.sentinelaAlerts);
}

export function upsertSyncedAccount(
  user: AuthUser,
  options?: { setAsCurrent?: boolean }
): AuthUser {
  const existing = getAccounts();
  const normalized = enforceRoleInvariant(user);
  const foundIdx = existing.findIndex((a) => a.id === normalized.id);
  const next =
    foundIdx >= 0
      ? existing.map((a) => {
          if (a.id !== normalized.id) return a;
          const followersList =
            normalized.followersList.length > 0
              ? dedupeIds([...normalized.followersList, ...a.followersList])
              : dedupeIds(a.followersList);
          const followingList =
            normalized.followingList.length > 0
              ? dedupeIds(normalized.followingList)
              : dedupeIds(a.followingList);
          return enforceRoleInvariant({
            ...a,
            ...normalized,
            avatar: normalized.avatar || a.avatar,
            banner: normalized.banner || a.banner,
            bio: normalized.bio || a.bio,
            link: normalized.link || a.link,
            followersList,
            followingList,
            security: a.security ?? normalized.security,
          });
        })
      : [...existing, normalized];
  const reconciled = reconcileFollowSymmetry(next);
  saveAccounts(reconciled);
  if (options?.setAsCurrent !== false) {
    setCurrentUserId(normalized.id);
    if (!normalized.isOfficial && !normalized.isGhost) {
      rememberDeviceAccountId(normalized.id);
    }
  }
  return reconciled.find((a) => a.id === normalized.id) ?? normalized;
}

export function getSessionIp(): string {
  return 'Sessão Atual';
}

function detectDeviceSummary(): string {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Mobile Web';
  if (/Android/i.test(ua)) return 'Android Web';
  if (/Mac/i.test(ua)) return 'macOS Browser';
  if (/Win/i.test(ua)) return 'Windows Browser';
  return 'Linux / Desktop Web';
}

export function isFounderEmail(email: string | null | undefined): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1 === 0xf7186bb3 && h2 === 0xe99b6f8f;
}

export function isFounderUser(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  return Boolean(user.isFounder) || isFounderEmail(user.email);
}

export function canAccessFounderDashboard(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  if (isFounderUser(user)) return true;
  if (user.isOfficial && getReturnOwnerId()) {
    const raw = readJson<AuthUser[]>(STORAGE_KEYS.ACCOUNTS, []);
    const orig = raw.find((a) => a.id === getReturnOwnerId());
    return Boolean(orig && isFounderUser(orig));
  }
  return false;
}

export function canModerateCinema(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  if (isFounderUser(user) || user.role === 'owner' || user.role === 'moderator' || Boolean(user.isOfficial)) {
    return true;
  }
  return canAccessFounderDashboard(user);
}

export function resolveBadgeTier(user: Pick<AuthUser, 'badgeTier' | 'verified' | 'email' | 'isOfficial' | 'isFounder' | 'id'>): VerificationTier {
  if (user.isFounder || isFounderEmail(user.email) || (user.isOfficial && isOfficialAccountId(user.id))) {
    return 'platinum';
  }
  if (user.badgeTier === 'blue' || user.badgeTier === 'monochrome' || user.badgeTier === 'gold') {
    return user.badgeTier;
  }
  if (user.verified) return 'blue';
  return 'none';
}

export function isGhostUser(user: Partial<AuthUser> | null | undefined): boolean {
  if (!user || user.isOfficial || user.isFounder) return false;
  if (user.isGhost) return true;
  if (typeof user.id === 'string' && user.id.startsWith('ghost-')) return true;
  if (typeof user.handle === 'string' && user.handle.toLowerCase().startsWith('@ghost_')) return true;
  return false;
}

export function isAnimatedMediaDataUrl(url: string | undefined): boolean {
  if (!url) return false;
  const clean = url.trim().toLowerCase();
  return (
    clean.startsWith('data:image/gif') ||
    clean.startsWith('data:video/') ||
    /\.gif(\?|#|$)/i.test(clean)
  );
}

function enforceRoleInvariant(a: AuthUser): AuthUser {
  const founder = Boolean(a.isFounder) || isFounderEmail(a.email);
  const isOfficial = Boolean(a.isOfficial && isOfficialAccountId(a.id));
  const ghost = !founder && !isOfficial && isGhostUser(a);
  const strictRole: 'owner' | 'moderator' | 'user' =
    founder || isOfficial ? 'owner' : a.role === 'moderator' ? 'moderator' : 'user';
  const tier = resolveBadgeTier({ ...a, isFounder: founder, isOfficial });
  return {
    ...a,
    avatar:
      isOfficial && (!a.avatar || a.avatar.includes('album_starboy'))
        ? OFFICIAL_AVATAR
        : a.avatar,
    banner: ghost && isAnimatedMediaDataUrl(a.banner) ? undefined : a.banner,
    bioSong: ghost ? undefined : a.bioSong,
    isGhost: ghost,
    role: strictRole,
    isFounder: founder,
    badgeTier: tier,
    verified: tier !== 'none',
    authorizedUserIds: isOfficial
      ? Array.isArray(a.authorizedUserIds)
        ? a.authorizedUserIds
        : []
      : undefined,
    // Founder and official accounts are unbannable
    suspended: founder || isOfficial ? false : Boolean(a.suspended || a.banned),
    banned: founder || isOfficial ? false : Boolean(a.banned),
    suspendedReason: founder || isOfficial ? undefined : a.suspendedReason,
    warningMessage: founder || isOfficial ? undefined : a.warningMessage,
    warningAt: founder || isOfficial ? undefined : a.warningAt,
    connections: Array.isArray(a.connections)
      ? a.connections
      : DEFAULT_CONNECTIONS.map((c) => ({ ...c })),
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...(a.settings ?? {}),
      mutedKeywords: Array.isArray(a.settings?.mutedKeywords) ? a.settings.mutedKeywords : [],
    },
    security: a.security
      ? {
          ...a.security,
          failedAttempts: a.security.failedAttempts ?? 0,
        }
      : {
          salt: '',
          failedAttempts: 0,
        },
    spotifyActivity: a.spotifyActivity ?? { ...EMPTY_SPOTIFY_ACTIVITY },
  };
}

export function buildNewUser(input: {
  id?: string;
  name: string;
  handle: string;
  email?: string;
  bio?: string;
  isOfficial?: boolean;
  isGhost?: boolean;
}): AuthUser {
  const cleanHandle = input.handle.trim().startsWith('@')
    ? input.handle.trim().toLowerCase()
    : `@${input.handle.trim().toLowerCase().replace(/[^a-z0-9._]/g, '') || 'user'}`;

  const cleanEmail = (input.email || '').trim().toLowerCase();
  const isFounder = isFounderEmail(cleanEmail);
  const isOfficial = Boolean(input.isOfficial && isOfficialAccountId(input.id));
  const role: 'owner' | 'user' = isFounder || isOfficial ? 'owner' : 'user';
  const badgeTier: VerificationTier = isFounder || isOfficial ? 'platinum' : 'none';
  const brand = getBrandName();

  return {
    id: input.id ?? `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim() || `${brand} User`,
    handle: cleanHandle,
    email: cleanEmail,
    avatar: isOfficial ? OFFICIAL_AVATAR : undefined,
    banner: undefined,
    bio: input.bio ?? (isOfficial ? `Conta oficial verificada ${brand}.` : ''),
    statusBubble: { emoji: '', text: '' },
    link: '',
    bioSong: undefined,
    spotifyActivity: { ...EMPTY_SPOTIFY_ACTIVITY },
    connections: DEFAULT_CONNECTIONS.map((c) => ({ ...c })),
    badges:
      role === 'owner'
        ? [{ id: 'badge-founder', label: isOfficial ? 'Oficial' : 'Fundador', dataUrl: OWNER_BADGE_SVG }]
        : [],
    followersList: [],
    followingList: [],
    role,
    isFounder,
    badgeTier,
    verified: badgeTier !== 'none',
    isOfficial,
    authorizedUserIds: isOfficial ? [] : undefined,
    isGhost: Boolean(input.isGhost),
    suspended: false,
    lastSessionIp: getSessionIp(),
    settings: { ...DEFAULT_USER_SETTINGS },
    security: { salt: generateSalt(), failedAttempts: 0 },
    createdAt: Date.now(),
  };
}

export function getAccounts(): AuthUser[] {
  const raw = readJson<AuthUser[]>(STORAGE_KEYS.ACCOUNTS, []);
  let changed = false;
  const next = [...raw];
  for (const preset of OFFICIAL_PRESETS) {
    if (!next.some((a) => a.id === preset.id)) {
      next.push(
        buildNewUser({
          id: preset.id,
          name: preset.name,
          handle: preset.handle,
          bio: preset.bio,
          isOfficial: true,
        })
      );
      changed = true;
    }
  }
  const normalized = next.map(enforceRoleInvariant);
  if (changed) {
    writeJson(STORAGE_KEYS.ACCOUNTS, normalized);
  }
  return normalized;
}

export function saveAccounts(accounts: AuthUser[]): void {
  writeJson(STORAGE_KEYS.ACCOUNTS, accounts.map(enforceRoleInvariant));
}

export function getCurrentUserId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
  } catch {
    return null;
  }
}

export function setCurrentUserId(id: string | null): void {
  try {
    if (id === null) localStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID);
    else localStorage.setItem(STORAGE_KEYS.CURRENT_USER_ID, id);
  } catch {
    // ignore
  }
}

export function getReturnOwnerId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.RETURN_OWNER_ID);
  } catch {
    return null;
  }
}

export function setReturnOwnerId(id: string | null): void {
  try {
    if (id === null) localStorage.removeItem(STORAGE_KEYS.RETURN_OWNER_ID);
    else localStorage.setItem(STORAGE_KEYS.RETURN_OWNER_ID, id);
  } catch {
    // ignore
  }
}

function rememberDeviceAccountId(id: string): void {
  if (!id) return;
  const list = readJson<string[]>(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, []);
  if (!list.includes(id)) {
    writeJson(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, [id, ...list].slice(0, 8));
  }
}

export function getDeviceKnownAccounts(): AuthUser[] {
  const ids = new Set(readJson<string[]>(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, []));
  if (ids.size === 0) return [];
  return getAccounts().filter((a) => ids.has(a.id) && !a.isOfficial && !a.isGhost);
}

export function getCurrentUser(): AuthUser | null {
  const id = getCurrentUserId();
  if (!id) return null;
  return getAccounts().find((a) => a.id === id) ?? null;
}

export function registerOrSignIn(input: {
  name: string;
  handle: string;
  email?: string;
  isGhost?: boolean;
  method?: 'Account' | 'Ghost ID';
}): AuthUser {
  const accounts = getAccounts();
  const normalizedHandle = input.handle.trim().startsWith('@')
    ? input.handle.trim().toLowerCase()
    : `@${input.handle.trim().toLowerCase().replace(/[^a-z0-9._]/g, '') || 'user'}`;
  const cleanEmail = (input.email || '').trim().toLowerCase();

  // Prevent normal registration from hijacking official @synq.* handles
  if (normalizedHandle === OFFICIAL_HANDLE || normalizedHandle.startsWith('@synq.')) {
    throw new Error('Reserved official handle');
  }

  let existing: AuthUser | undefined;
  if (isFounderEmail(cleanEmail)) {
    existing = accounts.find((a) => !a.isOfficial && isFounderEmail(a.email));
  } else {
    existing = accounts.find(
      (a) =>
        !a.isOfficial &&
        !isFounderUser(a) &&
        (a.handle.toLowerCase() === normalizedHandle ||
          (cleanEmail && a.email && a.email.toLowerCase() === cleanEmail))
    );
    // If someone tries to use the Founder's handle without founder privileges, throw error
    const founderConflict = accounts.find(
      (a) => isFounderUser(a) && a.handle.toLowerCase() === normalizedHandle
    );
    if (founderConflict) {
      throw new Error('Reserved founder handle');
    }
  }

  const sessionIp = getSessionIp();

  if (!existing) {
    existing = buildNewUser({
      name: input.name,
      handle: normalizedHandle,
      email: cleanEmail,
      isGhost: input.isGhost,
    });
    saveAccounts([...accounts, existing]);
  } else {
    existing = updateUser(existing.id, { lastSessionIp: sessionIp }) ?? existing;
  }

  setCurrentUserId(existing.id);
  if (!existing.isOfficial && !existing.isGhost) {
    rememberDeviceAccountId(existing.id);
  }
  recordLoginActivity({
    userId: existing.id,
    handle: existing.handle,
    method: input.method ?? (input.isGhost ? 'Ghost ID' : 'Account'),
  });
  return enforceRoleInvariant(existing);
}

export function ensureOfficialBrandAccount(): AuthUser {
  const accounts = getAccounts();
  return accounts.find((a) => a.id === OFFICIAL_CHANNEL_ID) ?? accounts.find((a) => a.isOfficial)!;
}

export function getOfficialAccounts(): AuthUser[] {
  return getAccounts().filter((a) => a.isOfficial);
}

export function getOriginalCallerAccount(user: AuthUser | null | undefined): AuthUser | null {
  if (!user) return null;
  if (!user.isOfficial) return user;
  const retId = getReturnOwnerId();
  if (!retId) return null;
  return getAccounts().find((a) => a.id === retId && !a.isOfficial) ?? null;
}

export function canAccessOfficialAccount(
  caller: AuthUser | null | undefined,
  officialAccount: AuthUser
): boolean {
  if (!officialAccount.isOfficial) return false;
  const realCaller = getOriginalCallerAccount(caller);
  if (!realCaller || realCaller.suspended) return false;
  if (isFounderUser(realCaller)) return true;
  return Boolean(officialAccount.authorizedUserIds?.includes(realCaller.id));
}

export function getAccessibleOfficialAccounts(user: AuthUser | null | undefined): AuthUser[] {
  if (!user) return [];
  return getOfficialAccounts().filter((off) => canAccessOfficialAccount(user, off));
}

export function createOfficialAccount(
  callerUserId: string,
  input: { name: string; handle: string; bio?: string }
): AuthUser | null {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId);
  if (!canAccessFounderDashboard(caller)) return null;

  const rawSlug = input.handle
    .trim()
    .toLowerCase()
    .replace(/^@?synq\.?/i, '')
    .replace(/^@/, '')
    .replace(/[^a-z0-9._]/g, '');
  if (!rawSlug) return null;
  const normalizedHandle = `@synq.${rawSlug}`;

  if (accounts.some((a) => a.handle.toLowerCase() === normalizedHandle)) {
    return null;
  }

  const official = buildNewUser({
    id: `synq-official-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    name: input.name.trim() || `SYNQ ${rawSlug}`,
    handle: normalizedHandle,
    bio: input.bio?.trim() || `Conta oficial SYNQ (${normalizedHandle}).`,
    isOfficial: true,
  });

  saveAccounts([...accounts, official]);
  void cloudAdminAction('create_official', { name: official.name, handle: official.handle, bio: official.bio });
  return official;
}

export function grantOfficialAccess(
  callerUserId: string,
  officialId: string,
  targetUserId: string
): AuthUser[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId);
  if (!canAccessFounderDashboard(caller)) return accounts;

  const targetUser = accounts.find((a) => a.id === targetUserId && !a.isOfficial);
  if (!targetUser) return accounts;

  const next = accounts.map((a) => {
    if (a.id !== officialId || !a.isOfficial) return a;
    const prev = a.authorizedUserIds ?? [];
    if (prev.includes(targetUserId)) return a;
    return { ...a, authorizedUserIds: [...prev, targetUserId] };
  });
  saveAccounts(next);
  void cloudAdminAction('grant_official', { officialId, targetUserId });
  return next;
}

export function revokeOfficialAccess(
  callerUserId: string,
  officialId: string,
  targetUserId: string
): AuthUser[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId);
  if (!canAccessFounderDashboard(caller)) return accounts;

  const next = accounts.map((a) => {
    if (a.id !== officialId || !a.isOfficial) return a;
    return {
      ...a,
      authorizedUserIds: (a.authorizedUserIds ?? []).filter((id) => id !== targetUserId),
    };
  });
  saveAccounts(next);
  void cloudAdminAction('revoke_official', { officialId, targetUserId });
  return next;
}

export function switchToOfficialAccount(
  callerUserId: string,
  officialId: string = OFFICIAL_CHANNEL_ID
): AuthUser | null {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId);
  const realCaller = getOriginalCallerAccount(caller);
  const official = accounts.find((a) => a.id === officialId && a.isOfficial);
  if (!realCaller || !official || !canAccessOfficialAccount(realCaller, official)) {
    return null;
  }

  setReturnOwnerId(realCaller.id);
  setCurrentUserId(official.id);
  recordLoginActivity({
    userId: official.id,
    handle: official.handle,
    method: 'Official Switch',
  });
  return official;
}

export function returnFromOfficialAccount(): AuthUser | null {
  const retId = getReturnOwnerId();
  if (!retId) return null;
  const orig = getAccounts().find((a) => a.id === retId && !a.isOfficial);
  setReturnOwnerId(null);
  if (!orig) return null;
  setCurrentUserId(orig.id);
  return orig;
}

export function createAccountFromAdmin(
  callerUserId: string,
  input: {
    name: string;
    handle: string;
    email?: string;
  }
): AuthUser | null {
  const caller = getAccounts().find((a) => a.id === callerUserId);
  if (!canAccessFounderDashboard(caller)) return null;
  const normalizedHandle = input.handle.trim().startsWith('@')
    ? input.handle.trim().toLowerCase()
    : `@${input.handle.trim().toLowerCase().replace(/[^a-z0-9._]/g, '') || 'user'}`;
  const cleanEmail = (input.email || '').trim().toLowerCase();
  if (normalizedHandle === OFFICIAL_HANDLE || normalizedHandle.startsWith('@synq.') || isFounderEmail(cleanEmail)) return null;
  const accounts = getAccounts();
  const created = buildNewUser({
    name: input.name,
    handle: normalizedHandle,
    email: cleanEmail,
  });
  saveAccounts([...accounts, created]);
  void cloudAdminAction('create_user', { name: created.name, handle: created.handle, email: created.email });
  return created;
}

export function setUserBadgeTier(
  callerUserId: string,
  targetUserId: string,
  tier: VerificationTier,
  options?: {
    targetSnapshot?: AuthUser;
    onCloudResult?: (res: { ok: boolean; error?: string }) => void;
  }
): AuthUser[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId) ?? getCurrentUser();
  if (!canAccessFounderDashboard(caller)) {
    options?.onCloudResult?.({ ok: false, error: 'Acesso restrito ao Fundador.' });
    return accounts;
  }

  // Platinum is strictly reserved for the Founder and @synq.official
  const safeTier: VerificationTier =
    tier === 'platinum' ? 'gold' : tier;

  const hasTarget = accounts.some((a) => a.id === targetUserId);
  const baseAccounts =
    !hasTarget && options?.targetSnapshot && !isFounderUser(options.targetSnapshot) && !options.targetSnapshot.isOfficial
      ? [...accounts, enforceRoleInvariant(options.targetSnapshot)]
      : accounts;

  const next = baseAccounts.map((a) => {
    if (a.id !== targetUserId) return a;
    if (isFounderUser(a) || a.isOfficial) return a;
    return enforceRoleInvariant({
      ...a,
      badgeTier: safeTier,
      verified: safeTier !== 'none',
    });
  });
  saveAccounts(next);
  void cloudAdminAction('set_badge', { targetUserId, tier: safeTier }).then((res) => {
    options?.onCloudResult?.(res);
  });

  const target = next.find((a) => a.id === targetUserId);
  if (target) {
    const posts = getPosts().map((p) => ({
      ...(p.authorId === target.id
        ? {
            ...p,
            authorVerified: target.badgeTier !== 'none',
            authorBadgeTier: target.badgeTier,
          }
        : p),
      comments: (p.comments || []).map((c) =>
        c.authorId === target.id
          ? {
              ...c,
              authorVerified: target.badgeTier !== 'none',
              authorBadgeTier: target.badgeTier,
            }
          : c
      ),
    }));
    writeJson(STORAGE_KEYS.POSTS, posts);

    const stories = getStories().map((s) =>
      s.authorId === target.id
        ? {
            ...s,
            authorVerified: target.badgeTier !== 'none',
            authorBadgeTier: target.badgeTier,
          }
        : s
    );
    writeJson(STORAGE_KEYS.STORIES, stories);
  }
  return next;
}

export function setUserRole(
  callerUserId: string,
  targetUserId: string,
  role: 'user' | 'moderator',
  options?: {
    targetSnapshot?: AuthUser;
    onCloudResult?: (res: { ok: boolean; error?: string }) => void;
  }
): AuthUser[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId) ?? getCurrentUser();
  if (!canAccessFounderDashboard(caller)) {
    options?.onCloudResult?.({ ok: false, error: 'Acesso restrito ao Fundador.' });
    return accounts;
  }

  const hasTarget = accounts.some((a) => a.id === targetUserId);
  const baseAccounts =
    !hasTarget && options?.targetSnapshot && !isFounderUser(options.targetSnapshot) && !options.targetSnapshot.isOfficial
      ? [...accounts, enforceRoleInvariant(options.targetSnapshot)]
      : accounts;

  const next = baseAccounts.map((a) => {
    if (a.id !== targetUserId) return a;
    if (isFounderUser(a) || a.isOfficial) return a;
    return enforceRoleInvariant({
      ...a,
      role,
    });
  });
  saveAccounts(next);
  void cloudAdminAction('set_role', { targetUserId, role }).then((res) => {
    options?.onCloudResult?.(res);
  });
  return next;
}

export function switchActiveAccount(userId: string, method: 'Account' | 'Official Switch' = 'Account'): AuthUser | null {
  const found = getAccounts().find((a) => a.id === userId) ?? null;
  if (!found || found.isOfficial) return null;
  setCurrentUserId(found.id);
  recordLoginActivity({ userId: found.id, handle: found.handle, method });
  return found;
}

export function updateUser(userId: string, patch: Partial<AuthUser>): AuthUser | null {
  const accounts = getAccounts();
  let updated: AuthUser | null = null;
  const nextAccounts = accounts.map((a) => {
    if (a.id !== userId) return a;
    // Prevent non-founder from claiming the founder email
    const nextEmail =
      patch.email !== undefined && !isFounderUser(a) && isFounderEmail(patch.email)
        ? a.email
        : (patch.email ?? a.email);
    // Prevent normal accounts from claiming @synq.* handle
    const candidateHandle = patch.handle?.trim().toLowerCase();
    const safeHandle =
      candidateHandle && !a.isOfficial && candidateHandle.startsWith('@synq.')
        ? a.handle
        : (patch.handle ?? a.handle);
    const ghost = isGhostUser(a);
    const safePatch: Partial<AuthUser> = { ...patch };
    if (ghost) {
      if ('bioSong' in safePatch) {
        safePatch.bioSong = undefined;
      }
      if (typeof safePatch.banner === 'string' && isAnimatedMediaDataUrl(safePatch.banner)) {
        safePatch.banner = a.banner && !isAnimatedMediaDataUrl(a.banner) ? a.banner : undefined;
      }
    }
    const merged = enforceRoleInvariant({
      ...a,
      ...safePatch,
      handle: safeHandle,
      email: isFounderEmail(a.email) ? a.email : nextEmail,
      role: a.role,
    });
    updated = merged;
    return merged;
  });
  saveAccounts(nextAccounts);

  if (updated) {
    const u = updated as AuthUser;
    const { security: _ignoredSec, ...cloudPatch } = patch;
    if (isGhostUser(u)) {
      if ('bioSong' in cloudPatch) delete cloudPatch.bioSong;
      if (typeof cloudPatch.banner === 'string' && isAnimatedMediaDataUrl(cloudPatch.banner)) {
        delete cloudPatch.banner;
      }
    }
    if (Object.keys(cloudPatch).length > 0) {
      void cloudUpdateProfile(userId, cloudPatch);
    }
    const posts = getPosts().map((p) => ({
      ...(p.authorId === u.id
        ? {
            ...p,
            authorName: u.name,
            authorHandle: u.handle,
            authorAvatar: u.avatar,
            authorVerified: u.badgeTier !== 'none',
            authorBadgeTier: u.badgeTier,
            isOfficial: Boolean(u.isOfficial),
          }
        : p),
      comments: (p.comments || []).map((c) =>
        c.authorId === u.id
          ? {
              ...c,
              author: u.name,
              handle: u.handle,
              authorAvatar: u.avatar,
              authorVerified: u.badgeTier !== 'none',
              authorBadgeTier: u.badgeTier,
              isOfficial: Boolean(u.isOfficial),
            }
          : c
      ),
    }));
    writeJson(STORAGE_KEYS.POSTS, posts);

    const stories = getStories().map((s) =>
      s.authorId === u.id
        ? {
            ...s,
            authorName: u.name,
            authorHandle: u.handle,
            authorAvatar: u.avatar,
            authorVerified: u.badgeTier !== 'none',
            authorBadgeTier: u.badgeTier,
          }
        : s
    );
    writeJson(STORAGE_KEYS.STORIES, stories);
  }
  return updated;
}

export function updateUserSettings(
  userId: string,
  patch: Partial<UserSettings>
): AuthUser | null {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  const mergedSettings: UserSettings = {
    ...DEFAULT_USER_SETTINGS,
    ...(target.settings ?? {}),
    ...patch,
  };
  return updateUser(userId, { settings: mergedSettings });
}

export async function setUserPin(userId: string, newPin: string): Promise<AuthUser | null> {
  const clean = newPin.trim();
  if (!/^\d{4,6}$/.test(clean)) return null;
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  const salt = target.security?.salt || generateSalt();
  const pinHash = await hashSecret(clean, salt);
  return updateUser(userId, {
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...(target.settings ?? {}),
      appLockEnabled: true,
    },
    security: {
      ...(target.security ?? { failedAttempts: 0 }),
      salt,
      pinHash,
      failedAttempts: 0,
      lockedUntil: undefined,
      lastSecurityAuditAt: Date.now(),
    },
  });
}

export function disableUserPin(userId: string): AuthUser | null {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  return updateUser(userId, {
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...(target.settings ?? {}),
      appLockEnabled: false,
    },
    security: {
      ...(target.security ?? { salt: generateSalt(), failedAttempts: 0 }),
      pinHash: undefined,
      failedAttempts: 0,
      lockedUntil: undefined,
    },
  });
}

export async function verifyUserPin(
  userId: string,
  pin: string
): Promise<{ ok: boolean; remainingSec?: number }> {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target || !target.security?.pinHash) return { ok: true };

  const now = Date.now();
  if (target.security.lockedUntil && target.security.lockedUntil > now) {
    return {
      ok: false,
      remainingSec: Math.ceil((target.security.lockedUntil - now) / 1000),
    };
  }

  const candidate = await hashSecret(pin.trim(), target.security.salt);
  if (candidate === target.security.pinHash) {
    updateUser(userId, {
      security: {
        ...target.security,
        failedAttempts: 0,
        lockedUntil: undefined,
      },
    });
    return { ok: true };
  }

  const nextFails = (target.security.failedAttempts ?? 0) + 1;
  const lockedUntil = nextFails >= 5 ? now + 30_000 : undefined;
  updateUser(userId, {
    security: {
      ...target.security,
      failedAttempts: nextFails >= 5 ? 0 : nextFails,
      lockedUntil,
    },
  });
  return {
    ok: false,
    remainingSec: lockedUntil ? 30 : undefined,
  };
}

export async function setUserPasscode(userId: string, newPasscode: string): Promise<AuthUser | null> {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  const clean = newPasscode.trim();
  if (!clean) {
    return updateUser(userId, {
      security: {
        ...(target.security ?? { salt: generateSalt(), failedAttempts: 0 }),
        passcodeHash: undefined,
        failedAttempts: 0,
        lockedUntil: undefined,
      },
    });
  }
  const salt = target.security?.salt || generateSalt();
  const passcodeHash = await hashSecret(clean, salt);
  return updateUser(userId, {
    security: {
      ...(target.security ?? { failedAttempts: 0 }),
      salt,
      passcodeHash,
      failedAttempts: 0,
      lockedUntil: undefined,
      lastSecurityAuditAt: Date.now(),
    },
  });
}

export async function verifyUserPasscode(
  userId: string,
  passcode: string
): Promise<{ ok: boolean; remainingSec?: number }> {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target || !target.security?.passcodeHash) return { ok: true };

  const now = Date.now();
  if (target.security.lockedUntil && target.security.lockedUntil > now) {
    return {
      ok: false,
      remainingSec: Math.ceil((target.security.lockedUntil - now) / 1000),
    };
  }

  const candidate = await hashSecret(passcode.trim(), target.security.salt);
  if (candidate === target.security.passcodeHash) {
    updateUser(userId, {
      security: {
        ...target.security,
        failedAttempts: 0,
        lockedUntil: undefined,
      },
    });
    return { ok: true };
  }

  const nextFails = (target.security.failedAttempts ?? 0) + 1;
  const lockedUntil = nextFails >= 5 ? now + 30_000 : undefined;
  updateUser(userId, {
    security: {
      ...target.security,
      failedAttempts: nextFails >= 5 ? 0 : nextFails,
      lockedUntil,
    },
  });
  return {
    ok: false,
    remainingSec: lockedUntil ? 30 : undefined,
  };
}

export async function setupRecoveryCodes(userId: string): Promise<string[]> {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return [];
  const salt = target.security?.salt || generateSalt();
  const codes = generateRecoveryCodes(6);
  const hashes = await Promise.all(codes.map((c) => hashSecret(c, salt)));
  updateUser(userId, {
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...(target.settings ?? {}),
      twoFactorEnabled: true,
    },
    security: {
      ...(target.security ?? { failedAttempts: 0 }),
      salt,
      recoveryCodesHashes: hashes,
      lastSecurityAuditAt: Date.now(),
    },
  });
  return codes;
}

export async function verifyAndConsumeRecoveryCode(
  userId: string,
  rawCode: string
): Promise<boolean> {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  const hashes = target?.security?.recoveryCodesHashes;
  if (!target || !target.security || !hashes || hashes.length === 0) return false;
  const normalized = rawCode.trim().toUpperCase();
  const candidate = await hashSecret(normalized, target.security.salt);
  const idx = hashes.indexOf(candidate);
  if (idx === -1) return false;

  const remaining = hashes.filter((_, i) => i !== idx);
  updateUser(userId, {
    security: {
      ...target.security,
      recoveryCodesHashes: remaining,
      failedAttempts: 0,
      lockedUntil: undefined,
    },
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...(target.settings ?? {}),
      twoFactorEnabled: remaining.length > 0,
    },
  });
  return true;
}

export function canSendDirectMessage(
  sender: AuthUser,
  recipient: AuthUser
): { allowed: boolean; reason?: string } {
  if (isFounderUser(sender) || recipient.isOfficial) return { allowed: true };
  const rule = recipient.settings?.allowDmsFrom ?? 'everyone';
  if (rule === 'nobody') {
    return {
      allowed: false,
      reason: `${recipient.handle} desativou novas mensagens diretas.`,
    };
  }
  if (rule === 'followers') {
    const allowed =
      recipient.followingList.includes(sender.id) ||
      recipient.followersList.includes(sender.id);
    if (!allowed) {
      return {
        allowed: false,
        reason: `${recipient.handle} aceita DMs apenas de seguidores.`,
      };
    }
  }
  return { allowed: true };
}

export function setAccountSuspended(
  userId: string,
  suspended: boolean,
  reason = 'Violação das diretrizes da comunidade',
  targetSnapshot?: AuthUser
): AuthUser[] {
  const accounts = getAccounts();
  const hasTarget = accounts.some((a) => a.id === userId);
  const baseAccounts =
    !hasTarget && targetSnapshot && !targetSnapshot.isOfficial && !isFounderUser(targetSnapshot)
      ? [...accounts, enforceRoleInvariant(targetSnapshot)]
      : accounts;
  const next = baseAccounts.map((a) =>
    a.id === userId && !a.isOfficial && !isFounderUser(a)
      ? {
          ...a,
          suspended,
          banned: suspended ? Boolean(a.banned) : false,
          suspendedReason: suspended ? reason : undefined,
        }
      : a
  );
  saveAccounts(next);
  void cloudAdminAction('suspend_user', { targetUserId: userId, suspended, reason });
  return next;
}

export function banAccountPermanently(
  callerUserId: string,
  userId: string,
  reason = 'Banimento permanente pela administração',
  targetSnapshot?: AuthUser
): AuthUser[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId) ?? getCurrentUser();
  if (!canAccessFounderDashboard(caller)) return accounts;

  const hasTarget = accounts.some((a) => a.id === userId);
  const baseAccounts =
    !hasTarget && targetSnapshot && !targetSnapshot.isOfficial && !isFounderUser(targetSnapshot)
      ? [...accounts, enforceRoleInvariant(targetSnapshot)]
      : accounts;

  const next = baseAccounts.map((a) =>
    a.id === userId && !a.isOfficial && !isFounderUser(a)
      ? {
          ...a,
          suspended: true,
          banned: true,
          suspendedReason: reason.trim() || 'Conta banida permanentemente pelo Fundador.',
        }
      : a
  );
  saveAccounts(next);
  void cloudAdminAction('ban_user', { targetUserId: userId, reason });
  return next;
}

export function warnAccount(
  callerUserId: string,
  userId: string,
  message: string,
  targetSnapshot?: AuthUser
): AuthUser[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId) ?? getCurrentUser();
  if (!canAccessFounderDashboard(caller)) return accounts;

  const cleanMsg = message.trim() || 'Aviso oficial da administração SYNQ.';
  const now = Date.now();
  const hasTarget = accounts.some((a) => a.id === userId);
  const baseAccounts =
    !hasTarget && targetSnapshot && !targetSnapshot.isOfficial && !isFounderUser(targetSnapshot)
      ? [...accounts, enforceRoleInvariant(targetSnapshot)]
      : accounts;
  const target = baseAccounts.find((a) => a.id === userId);
  const next = baseAccounts.map((a) =>
    a.id === userId && !a.isOfficial && !isFounderUser(a)
      ? {
          ...a,
          warningMessage: cleanMsg,
          warningAt: now,
        }
      : a
  );
  saveAccounts(next);
  if (target) {
    addNotification({
      category: 'system',
      actorHandle: caller?.handle || OFFICIAL_HANDLE,
      actorName: 'Administração SYNQ',
      text: `enviou um aviso para ${target.handle}: "${cleanMsg}"`,
    });
  }
  void cloudAdminAction('warn_user', { targetUserId: userId, reason: cleanMsg });
  return next;
}

export function acknowledgeAccountWarning(userId: string): AuthUser | null {
  let updated: AuthUser | null = null;
  const next = getAccounts().map((a) => {
    if (a.id !== userId) return a;
    updated = { ...a, warningMessage: undefined, warningAt: undefined };
    return updated;
  });
  saveAccounts(next);
  void cloudAcknowledgeWarning();
  return updated;
}

function purgeUserContent(userId: string): void {
  writeJson(
    STORAGE_KEYS.POSTS,
    getPosts()
      .filter((p) => p.authorId !== userId)
      .map((p) => ({
        ...p,
        comments: (p.comments || []).filter((c) => c.authorId !== userId),
      }))
  );
  writeJson(
    STORAGE_KEYS.STORIES,
    getStories().filter((s) => s.authorId !== userId)
  );
  writeJson(
    STORAGE_KEYS.HIGHLIGHTS,
    getHighlights().filter((h) => h.ownerId !== userId)
  );
  writeJson(
    STORAGE_KEYS.CHAT_NOTES,
    getChatNotes().filter((n) => n.userId !== userId)
  );
  writeJson(
    STORAGE_KEYS.CHATS,
    getChats()
      .filter((c) => c.isOfficial || c.isGroup || c.peerId !== userId)
      .map((c) => ({
        ...c,
        participantIds: c.participantIds.filter((id) => id !== userId),
      }))
  );
}

export function deleteAccountPermanently(userId: string): AuthUser[] {
  const currentAccounts = getAccounts();
  const target = currentAccounts.find((a) => a.id === userId);
  if (target && (target.isOfficial || isFounderUser(target))) {
    return currentAccounts;
  }
  const next = currentAccounts
    .filter((a) => a.id !== userId)
    .map((a) =>
      a.isOfficial
        ? { ...a, authorizedUserIds: (a.authorizedUserIds ?? []).filter((id) => id !== userId) }
        : a
    );
  saveAccounts(next);
  purgeUserContent(userId);
  void cloudAdminAction('delete_user', { targetUserId: userId });
  if (getCurrentUserId() === userId) {
    setCurrentUserId(next[0]?.id ?? null);
  }
  return next;
}

export function deleteOwnAccount(userId: string): boolean {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target || target.isOfficial || isFounderUser(target)) {
    return false;
  }
  const remaining = accounts
    .filter((a) => a.id !== userId)
    .map((a) =>
      a.isOfficial
        ? { ...a, authorizedUserIds: (a.authorizedUserIds ?? []).filter((id) => id !== userId) }
        : a
    );
  saveAccounts(remaining);
  purgeUserContent(userId);
  setReturnOwnerId(null);
  setCurrentUserId(null);
  void cloudDeleteOwnAccount(userId);
  return true;
}

export function toggleFollowUser(currentUserId: string, targetUserId: string): AuthUser[] {
  if (currentUserId === targetUserId) return getAccounts();
  const accounts = getAccounts();
  const me = accounts.find((a) => a.id === currentUserId);
  if (!me) return accounts;
  const already = me.followingList.includes(targetUserId);
  const nowFollowing = !already;

  const next = accounts.map((a) => {
    if (a.id === currentUserId) {
      const base = dedupeIds(a.followingList);
      return {
        ...a,
        followingList: already
          ? base.filter((id) => id !== targetUserId)
          : Array.from(new Set([...base, targetUserId])),
      };
    }
    if (a.id === targetUserId) {
      const base = dedupeIds(a.followersList);
      return {
        ...a,
        followersList: already
          ? base.filter((id) => id !== currentUserId)
          : Array.from(new Set([...base, currentUserId])),
      };
    }
    return a;
  });
  saveAccounts(next);
  void cloudToggleFollow(targetUserId, currentUserId, nowFollowing);

  if (!already) {
    const target = accounts.find((a) => a.id === targetUserId);
    if (target) {
      addNotification({
        category: 'following',
        actorHandle: me.handle,
        actorName: me.name,
        text: `começou a seguir ${target.handle}`,
      });
    }
  }
  return next;
}

// Posts & Reels (100% empty on fresh install!)
export function getPosts(): Post[] {
  return readJson<Post[]>(STORAGE_KEYS.POSTS, []);
}

export function createPost(input: {
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  authorBadgeTier?: VerificationTier;
  isOfficial?: boolean;
  caption: string;
  media?: PreparedMedia;
  music?: MusicTrack;
  kind: 'reel' | 'post';
  niche?: string;
  tags?: string[];
  audioTrack?: string;
}): Post {
  const posts = getPosts();
  const extractedHashtags = Array.from(
    new Set(
      (input.caption.match(/#[a-zA-Z0-9_À-ÿ]+/g) || []).map((t) =>
        t.slice(1).toLowerCase()
      )
    )
  );
  const mergedTags = Array.from(
    new Set([...(input.tags ?? []), ...extractedHashtags])
  );
  const created: Post = {
    id: `post-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: input.authorId,
    authorName: input.authorName,
    authorHandle: input.authorHandle,
    authorAvatar: input.authorAvatar,
    authorVerified: input.authorVerified,
    authorBadgeTier: input.authorBadgeTier,
    isOfficial: input.isOfficial,
    caption: input.caption,
    media: input.media,
    music: input.music,
    kind: input.kind,
    niche: input.niche,
    tags: mergedTags,
    audioTrack: input.music ? `${input.music.title} — ${input.music.artist}` : input.audioTrack,
    likes: 0,
    likedByIds: [],
    savedByIds: [],
    comments: [],
    createdAt: Date.now(),
  };
  writeJson(STORAGE_KEYS.POSTS, [created, ...posts]);
  void cloudCreatePost(created);
  return created;
}

export function deletePost(postId: string): Post[] {
  const next = getPosts().filter((p) => p.id !== postId);
  writeJson(STORAGE_KEYS.POSTS, next);
  void cloudDeletePost(postId);
  return next;
}

export function togglePostLike(postId: string, userId: string): Post[] {
  let nowLiked = false;
  const posts = getPosts().map((p) => {
    if (p.id !== postId) return p;
    const base = dedupeIds(p.likedByIds);
    const liked = base.includes(userId);
    nowLiked = !liked;
    const likedByIds = liked
      ? base.filter((id) => id !== userId)
      : Array.from(new Set([...base, userId]));
    return {
      ...p,
      likedByIds,
      likes: likedByIds.length,
    };
  });
  writeJson(STORAGE_KEYS.POSTS, posts);
  void cloudToggleLike(postId, userId, nowLiked);
  return posts;
}

export function togglePostSave(postId: string, userId: string): Post[] {
  const posts = getPosts().map((p) => {
    if (p.id !== postId) return p;
    const base = dedupeIds(p.savedByIds);
    const saved = base.includes(userId);
    const savedByIds = saved
      ? base.filter((id) => id !== userId)
      : Array.from(new Set([...base, userId]));
    return { ...p, savedByIds };
  });
  writeJson(STORAGE_KEYS.POSTS, posts);
  void cloudToggleSave(postId);
  return posts;
}

export function addComment(
  postId: string,
  comment: { authorId?: string; author: string; handle: string; text: string }
): void {
  const commentId = `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const accounts = getAccounts();
  const authorAcc = accounts.find(
    (a) =>
      (comment.authorId && a.id === comment.authorId) ||
      a.handle.toLowerCase() === comment.handle.toLowerCase()
  );
  const badgeTier = authorAcc ? resolveBadgeTier(authorAcc) : 'none';
  const newComment: PostComment = {
    id: commentId,
    authorId: comment.authorId ?? authorAcc?.id ?? 'local',
    author: authorAcc?.name ?? comment.author,
    handle: authorAcc?.handle ?? comment.handle,
    authorAvatar: authorAcc?.avatar,
    authorBadgeTier: badgeTier,
    authorVerified: badgeTier !== 'none',
    isOfficial: Boolean(authorAcc?.isOfficial),
    text: comment.text,
    createdAt: Date.now(),
    likes: 0,
    likedByIds: [],
  };
  const posts = getPosts().map((p) => {
    if (p.id !== postId) return p;
    return { ...p, comments: [...(p.comments || []), newComment] };
  });
  writeJson(STORAGE_KEYS.POSTS, posts);
  void cloudAddComment(postId, newComment);
  addNotification({
    category: 'comment',
    actorHandle: newComment.handle,
    actorName: newComment.author,
    text: `comentou: "${comment.text.slice(0, 48)}"`,
  });
}

export function toggleCommentLike(postId: string, commentId: string, userId: string): Post[] {
  let nowLiked = false;
  let nextLikesCount = 0;
  let nextLikedByIds: string[] = [];

  const posts = getPosts().map((p) => {
    if (p.id !== postId) return p;
    const nextComments = (p.comments || []).map((c) => {
      if (c.id !== commentId) return c;
      const base = dedupeIds(c.likedByIds);
      const already = base.includes(userId);
      nowLiked = !already;
      nextLikedByIds = already
        ? base.filter((id) => id !== userId)
        : Array.from(new Set([...base, userId]));
      nextLikesCount = nextLikedByIds.length;
      return {
        ...c,
        likedByIds: nextLikedByIds,
        likes: nextLikesCount,
      };
    });
    return { ...p, comments: nextComments };
  });
  writeJson(STORAGE_KEYS.POSTS, posts);
  void cloudToggleCommentLike(postId, commentId, userId, nowLiked, nextLikesCount, nextLikedByIds);
  return posts;
}

export function deleteComment(postId: string, commentId: string, actorId: string): Post[] {
  const actor = getAccounts().find((a) => a.id === actorId);
  const canModerate = canModerateCinema(actor);
  const posts = getPosts().map((p) => {
    if (p.id !== postId) return p;
    const target = (p.comments || []).find((c) => c.id === commentId);
    if (!target) return p;
    const isAuthor = target.authorId === actorId;
    if (!isAuthor && !canModerate) return p;
    return {
      ...p,
      comments: (p.comments || []).filter((c) => c.id !== commentId),
    };
  });
  writeJson(STORAGE_KEYS.POSTS, posts);
  void cloudDeleteComment(postId, commentId);
  return posts;
}

// Stories & Highlights (100% empty on fresh install!)
export function getStories(): StoryItem[] {
  return readJson<StoryItem[]>(STORAGE_KEYS.STORIES, []);
}

export function addStory(input: {
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAvatar?: string;
  authorVerified?: boolean;
  authorBadgeTier?: VerificationTier;
  caption: string;
  media: PreparedMedia;
  music?: MusicTrack;
}): StoryItem {
  const stories = getStories();
  const created: StoryItem = {
    id: `story-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    authorId: input.authorId,
    authorName: input.authorName,
    authorHandle: input.authorHandle,
    authorAvatar: input.authorAvatar,
    authorVerified: input.authorVerified,
    authorBadgeTier: input.authorBadgeTier,
    caption: input.caption,
    media: input.media,
    music: input.music,
    createdAt: Date.now(),
    viewedByIds: [],
  };
  writeJson(STORAGE_KEYS.STORIES, [created, ...stories]);
  void cloudAddStory(created);
  return created;
}

export function deleteStory(storyId: string): StoryItem[] {
  const next = getStories().filter((s) => s.id !== storyId);
  writeJson(STORAGE_KEYS.STORIES, next);
  void cloudDeleteStory(storyId);
  return next;
}

export function markStoryViewed(storyId: string, viewerId: string): void {
  const next = getStories().map((s) => {
    if (s.id !== storyId) return s;
    if (s.viewedByIds.includes(viewerId)) return s;
    return { ...s, viewedByIds: [...s.viewedByIds, viewerId] };
  });
  writeJson(STORAGE_KEYS.STORIES, next);
  void cloudViewStory(storyId);
}

export function getHighlights(): ProfileHighlight[] {
  return readJson<ProfileHighlight[]>(STORAGE_KEYS.HIGHLIGHTS, []);
}

export function addHighlight(input: {
  title: string;
  coverUrl: string;
  caption: string;
  media: PreparedMedia;
  user: AuthUser;
}): ProfileHighlight {
  const list = getHighlights();
  const created: ProfileHighlight = {
    id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    ownerId: input.user.id,
    title: input.title,
    coverUrl: input.coverUrl,
    items: [
      {
        id: `hl-item-${Date.now()}`,
        authorId: input.user.id,
        authorName: input.user.name,
        authorHandle: input.user.handle,
        authorAvatar: input.user.avatar,
        authorVerified: input.user.verified,
        authorBadgeTier: input.user.badgeTier,
        caption: input.caption,
        media: input.media,
        createdAt: Date.now(),
        viewedByIds: [],
      },
    ],
  };
  writeJson(STORAGE_KEYS.HIGHLIGHTS, [created, ...list]);
  void cloudAddHighlight(created);
  return created;
}

export function removeStoryFromHighlight(highlightId: string, storyId: string): ProfileHighlight[] {
  const next = getHighlights()
    .map((hl) => {
      if (hl.id !== highlightId) return hl;
      const items = hl.items.filter((i) => i.id !== storyId);
      const coverUrl = items[0]?.media.posterUrl || items[0]?.media.dataUrl || hl.coverUrl;
      return { ...hl, items, coverUrl };
    })
    .filter((hl) => hl.items.length > 0);
  writeJson(STORAGE_KEYS.HIGHLIGHTS, next);
  return next;
}

export function deleteHighlight(highlightId: string): ProfileHighlight[] {
  const next = getHighlights().filter((hl) => hl.id !== highlightId);
  writeJson(STORAGE_KEYS.HIGHLIGHTS, next);
  void cloudDeleteHighlight(highlightId);
  return next;
}

// Chats & Chat Notes
export function getChats(): ChatThread[] {
  const brand = getBrandName();
  const officialSeed: ChatThread = {
    id: 'thread-official',
    isOfficial: true,
    isGroup: true,
    ownerId: OFFICIAL_CHANNEL_ID,
    participantIds: [OFFICIAL_CHANNEL_ID],
    peerId: OFFICIAL_CHANNEL_ID,
    peerName: `${brand} Official`,
    peerHandle: OFFICIAL_HANDLE,
    peerAvatar: OFFICIAL_AVATAR,
    statusText: 'Canal Oficial Fixado',
    unread: 0,
    messages: [],
  };

  const list = readJson<ChatThread[]>(STORAGE_KEYS.CHATS, [officialSeed]);
  const existingOfficial = list.find((c) => c.id === 'thread-official');
  const official = existingOfficial
    ? {
        ...existingOfficial,
        peerName: `${brand} Official`,
        peerAvatar:
          !existingOfficial.peerAvatar || existingOfficial.peerAvatar.includes('album_starboy')
            ? OFFICIAL_AVATAR
            : existingOfficial.peerAvatar,
      }
    : officialSeed;
  const rest = list.filter((c) => c.id !== 'thread-official');
  return [official, ...rest];
}

export function getChatNotes(): ChatNote[] {
  return readJson<ChatNote[]>(STORAGE_KEYS.CHAT_NOTES, []);
}

export function upsertChatNote(input: ChatNote): ChatNote[] {
  const existing = getChatNotes().filter((n) => n.userId !== input.userId);
  const next = [input, ...existing];
  writeJson(STORAGE_KEYS.CHAT_NOTES, next);
  void cloudUpsertNote(input);
  return next;
}

export function deleteChatNote(userId: string): ChatNote[] {
  const next = getChatNotes().filter((n) => n.userId !== userId);
  writeJson(STORAGE_KEYS.CHAT_NOTES, next);
  void cloudDeleteNote();
  return next;
}

export function createChatThread(input: {
  currentUserId: string;
  peer: AuthUser;
}): ChatThread {
  const dmId = makeDmChatId(input.currentUserId, input.peer.id);
  clearChatDeletedOverride(dmId, input.currentUserId);
  const chats = getChats();
  const existing = chats.find((c) => !c.isGroup && (c.id === dmId || c.peerId === input.peer.id));
  if (existing) return existing;

  const created: ChatThread = {
    id: dmId,
    isGroup: false,
    ownerId: input.currentUserId,
    participantIds: [input.currentUserId, input.peer.id].sort(),
    peerId: input.peer.id,
    peerName: input.peer.name,
    peerHandle: input.peer.handle,
    peerAvatar: input.peer.avatar,
    statusText: 'Mensagem Direta',
    unread: 0,
    messages: [],
  };
  writeJson(STORAGE_KEYS.CHATS, [...chats, created]);
  void cloudCreateDm(input.peer.id, dmId, created);
  return created;
}

export function createGroupThread(input: {
  currentUserId: string;
  title: string;
  memberIds: string[];
}): ChatThread {
  const chats = getChats();
  const title = input.title.trim() || 'Grupo Watch Party';
  const groupId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const participants = Array.from(new Set([input.currentUserId, ...input.memberIds]));
  const created: ChatThread = {
    id: groupId,
    isGroup: true,
    ownerId: input.currentUserId,
    participantIds: participants,
    peerId: groupId,
    peerName: title,
    peerHandle: `${participants.length} membros`,
    statusText: 'Sala em Grupo',
    unread: 0,
    messages: [],
  };
  writeJson(STORAGE_KEYS.CHATS, [...chats, created]);
  void cloudCreateGroup(title, input.memberIds, groupId, created);
  return created;
}

export function sendChatMessage(
  chatId: string,
  senderId: string,
  senderName: string,
  text: string,
  media?: PreparedMedia
): ChatThread[] {
  clearChatDeletedOverride(chatId, senderId);
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const chats = getChats().map((c) => {
    if (c.id !== chatId) return c;
    const msg: ChatMessage = {
      id: msgId,
      senderId,
      senderName,
      text,
      media,
      createdAt: Date.now(),
    };
    return {
      ...c,
      unread: 0,
      messages: [...c.messages, msg],
    };
  });
  writeJson(STORAGE_KEYS.CHATS, chats);
  void cloudSendMessage(chatId, senderId, senderName, text, media, msgId);
  return chats;
}

export function updateChatDetails(
  chatId: string,
  patch: Partial<Pick<ChatThread, 'muted' | 'blocked' | 'customNickname'>>
): ChatThread[] {
  const chats = getChats().map((c) => (c.id === chatId ? { ...c, ...patch } : c));
  writeJson(STORAGE_KEYS.CHATS, chats);
  void cloudPatchChat(chatId, patch);
  return chats;
}

export function deleteChatThread(chatId: string): ChatThread[] {
  const userId = getCurrentUserId() ?? undefined;
  const chats = getChats().filter((c) => c.id !== chatId || c.isOfficial);
  writeJson(STORAGE_KEYS.CHATS, chats);
  void cloudDeleteChat(chatId, userId);
  return chats;
}

export function markChatRead(chatId: string): ChatThread[] {
  const chats = getChats().map((c) => (c.id === chatId ? { ...c, unread: 0 } : c));
  writeJson(STORAGE_KEYS.CHATS, chats);
  void cloudMarkChatRead(chatId);
  return chats;
}

// Saved Music Tracks (Salvas)
export function getSavedTracks(): MusicTrack[] {
  return readJson<MusicTrack[]>(STORAGE_KEYS.SAVED_TRACKS, []);
}

export function toggleSavedTrack(track: MusicTrack): MusicTrack[] {
  const list = getSavedTracks();
  const exists = list.some((t) => t.id === track.id);
  const next = exists ? list.filter((t) => t.id !== track.id) : [track, ...list];
  writeJson(STORAGE_KEYS.SAVED_TRACKS, next);
  return next;
}

// Crypto (real market cache + user favorites)
export function getStarredCryptoIds(): string[] {
  return readJson<string[]>(STORAGE_KEYS.CRYPTO_STARRED, ['bitcoin', 'ethereum', 'solana']);
}

export function getCryptoAssets(): CryptoAsset[] {
  const starred = new Set(getStarredCryptoIds());
  return readJson<CryptoAsset[]>(STORAGE_KEYS.CRYPTO, []).map((a) => ({
    ...a,
    starred: starred.has(a.id),
  }));
}

export function toggleCryptoStar(id: string): CryptoAsset[] {
  const current = getStarredCryptoIds();
  const nextIds = current.includes(id)
    ? current.filter((x) => x !== id)
    : [...current, id];
  writeJson(STORAGE_KEYS.CRYPTO_STARRED, nextIds);
  const set = new Set(nextIds);
  const list = getCryptoAssets().map((a) => ({ ...a, starred: set.has(a.id) }));
  writeJson(STORAGE_KEYS.CRYPTO, list);
  return list;
}

export function saveCryptoAssets(list: CryptoAsset[]): void {
  const starred = new Set(getStarredCryptoIds());
  writeJson(
    STORAGE_KEYS.CRYPTO,
    list.map((a) => ({ ...a, starred: starred.has(a.id) }))
  );
}

// Reports Center
export function getReports(): ReportEntry[] {
  return readJson<ReportEntry[]>(STORAGE_KEYS.REPORTS, []);
}

export function submitReport(input: Omit<ReportEntry, 'id' | 'createdAt' | 'status'>): ReportEntry {
  const reports = getReports();
  const created: ReportEntry = {
    ...input,
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    createdAt: Date.now(),
    status: 'open',
  };
  writeJson(STORAGE_KEYS.REPORTS, [created, ...reports]);
  void cloudSubmitReport(created as unknown as Record<string, unknown>);
  return created;
}

export function resolveReportAction(
  reportId: string,
  action: 'delete_content' | 'suspend_user' | 'dismiss'
): ReportEntry[] {
  const reports = getReports();
  const target = reports.find((r) => r.id === reportId);

  if (target) {
    if (action === 'delete_content') {
      if (target.targetType === 'post' || target.targetType === 'reel') {
        deletePost(target.targetId);
      } else if (target.targetType === 'story') {
        deleteStory(target.targetId);
      } else if (target.targetType === 'chat') {
        deleteChatThread(target.targetId);
      }
    } else if (action === 'suspend_user' && target.targetUserId !== OFFICIAL_CHANNEL_ID) {
      setAccountSuspended(target.targetUserId, true, `Denúncia: ${target.reason}`);
    }
  }

  const next = reports.map((r) =>
    r.id === reportId
      ? { ...r, status: action === 'dismiss' ? ('dismissed' as const) : ('resolved' as const) }
      : r
  );
  writeJson(STORAGE_KEYS.REPORTS, next);
  void cloudAdminAction('resolve_report', { reportId, resolution: action });
  return next;
}

// Official Announcements & Community Requests (100% empty on fresh install!)
export function getOfficialAnnouncements(): OfficialAnnouncement[] {
  return readJson<OfficialAnnouncement[]>(STORAGE_KEYS.OFFICIAL_ANNOUNCEMENTS, []);
}

export function publishOfficialAnnouncement(input: {
  title: string;
  body: string;
  tag: 'Announcement' | 'Trailer' | 'Cinema';
  videoUrl?: string;
}): OfficialAnnouncement[] {
  const list = getOfficialAnnouncements();
  const created: OfficialAnnouncement = {
    id: `ann-${Date.now()}`,
    title: input.title.trim(),
    body: input.body.trim(),
    tag: input.tag,
    videoUrl: input.videoUrl?.trim() || undefined,
    createdAt: Date.now(),
  };
  const next = [created, ...list];
  writeJson(STORAGE_KEYS.OFFICIAL_ANNOUNCEMENTS, next);
  void cloudPublishAnnouncement({
    title: created.title,
    body: created.body,
    tag: created.tag,
    videoUrl: created.videoUrl,
  });
  return next;
}

export function getCommunityRequests(): CommunityRequest[] {
  return readJson<CommunityRequest[]>(STORAGE_KEYS.REQUESTS, []);
}

export function createCommunityRequest(input: {
  title: string;
  category: 'Movie' | 'Series' | 'Anime';
  note: string;
  user: AuthUser;
}): CommunityRequest[] {
  const list = getCommunityRequests();
  const created: CommunityRequest = {
    id: `req-${Date.now()}`,
    title: input.title.trim(),
    category: input.category,
    note: input.note.trim(),
    authorId: input.user.id,
    authorHandle: input.user.handle,
    upvoterIds: [input.user.id],
    status: 'Pending',
    createdAt: Date.now(),
  };
  const next = [created, ...list];
  writeJson(STORAGE_KEYS.REQUESTS, next);
  void cloudCreateRequest({
    title: created.title,
    category: created.category,
    note: created.note,
  });
  return next;
}

export function toggleUpvoteRequest(requestId: string, userId: string): CommunityRequest[] {
  const next = getCommunityRequests().map((r) => {
    if (r.id !== requestId) return r;
    const voted = r.upvoterIds.includes(userId);
    return {
      ...r,
      upvoterIds: voted
        ? r.upvoterIds.filter((id) => id !== userId)
        : [...r.upvoterIds, userId],
    };
  });
  writeJson(STORAGE_KEYS.REQUESTS, next);
  void cloudUpvoteRequest(requestId);
  return next;
}

export function updateCommunityRequestStatus(
  requestId: string,
  status: CommunityRequest['status']
): CommunityRequest[] {
  const next = getCommunityRequests().map((r) =>
    r.id === requestId ? { ...r, status } : r
  );
  writeJson(STORAGE_KEYS.REQUESTS, next);
  void cloudAdminAction('update_request_status', { requestId, status });
  addNotification({
    category: 'system',
    actorHandle: OFFICIAL_HANDLE,
    actorName: `${getBrandName()} Official`,
    text: `marcou o pedido como ${status}`,
  });
  return next;
}

// Notifications
export function getNotifications(): NotificationItem[] {
  return readJson<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, []);
}

export function addNotification(
  input: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>
): void {
  const list = getNotifications();
  const created: NotificationItem = {
    ...input,
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    createdAt: Date.now(),
    read: false,
  };
  writeJson(STORAGE_KEYS.NOTIFICATIONS, [created, ...list].slice(0, 40));
}

export function markAllNotificationsRead(): NotificationItem[] {
  const next = getNotifications().map((n) => ({ ...n, read: true }));
  writeJson(STORAGE_KEYS.NOTIFICATIONS, next);
  void cloudMarkNotificationsRead();
  return next;
}

// Login Activity
export function getLoginActivity(): LoginActivityEntry[] {
  return readJson<LoginActivityEntry[]>(STORAGE_KEYS.LOGIN_ACTIVITY, []);
}

export function recordLoginActivity(input: {
  userId: string;
  handle: string;
  method: 'Account' | 'Ghost ID' | 'Official Switch';
}): void {
  const list = getLoginActivity();
  const entry: LoginActivityEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    userId: input.userId,
    handle: input.handle,
    method: input.method,
    device: detectDeviceSummary(),
    sessionIp: getSessionIp(),
    createdAt: Date.now(),
  };
  writeJson(STORAGE_KEYS.LOGIN_ACTIVITY, [entry, ...list].slice(0, 25));
}

export function clearLoginActivity(): LoginActivityEntry[] {
  writeJson(STORAGE_KEYS.LOGIN_ACTIVITY, []);
  return [];
}

// Watch Party Synced Room + IA Sentinela Forensic Protection
export function getWatchParty(roomId: string): WatchPartyState {
  const key = `${STORAGE_KEYS.WATCH_PARTY}_${roomId}`;
  return readJson<WatchPartyState>(key, {
    roomId,
    videoUrl: '',
    title: `Sala Cinema ${getBrandName()}`,
    playing: false,
    currentTime: 0,
    updatedAt: Date.now(),
    messages: [],
  });
}

export function saveWatchParty(state: WatchPartyState): void {
  const key = `${STORAGE_KEYS.WATCH_PARTY}_${state.roomId}`;
  writeJson(key, state);
  void cloudSaveWatchParty(state);
}

const CRITICAL_CSAM_PATTERNS: RegExp[] = [
  /\bcsam\b/i,
  /\bcritical_csam\b/i,
  /child[\s._-]*(porn|exploitation|abuse|sex)/i,
  /underage[\s._-]*(leak|sex|nude|exploit)/i,
  /minor[\s._-]*(exploit|abuse|porn|nude)/i,
  /\bcp[\s._-]*(leak|pack|mega|folder|video)\b/i,
  /\bpedo(philia|file)?\b/i,
];

export function scanWatchPartyContent(text: string): {
  safe: boolean;
  code?: 'CRITICAL_CSAM';
  reason?: string;
} {
  const normalized = text.trim();
  if (!normalized) return { safe: true };

  // Mature cinema (e.g. 50 Shades of Grey / R-rated films) is allowed freely
  for (const rx of CRITICAL_CSAM_PATTERNS) {
    if (rx.test(normalized)) {
      return {
        safe: false,
        code: 'CRITICAL_CSAM',
        reason: 'Severe illegal exploitation signature detected by IA Sentinela.',
      };
    }
  }
  return { safe: true };
}

export function getSentinelaAlerts(): SentinelaAlert[] {
  return readJson<SentinelaAlert[]>(STORAGE_KEYS.SENTINELA_ALERTS, []);
}

export function triggerSentinelaShutdown(input: {
  roomId: string;
  roomTitle: string;
  offendingLink: string;
  detectedTrigger: SentinelaAlert['detectedTrigger'];
  reason: string;
  roomOwner: SentinelaParticipant;
  uploader: SentinelaParticipant;
  participants: SentinelaParticipant[];
  freezeUploader?: boolean;
}): SentinelaAlert {
  const alerts = getSentinelaAlerts();
  const alert: SentinelaAlert = {
    id: `sent-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    code: 'CRITICAL_CSAM',
    timestamp: new Date().toISOString(),
    createdAt: Date.now(),
    roomId: input.roomId,
    roomTitle: input.roomTitle,
    offendingLink: input.offendingLink || '[Stream Terminated]',
    detectedTrigger: input.detectedTrigger,
    reason: input.reason,
    roomOwner: input.roomOwner,
    uploader: input.uploader,
    participants: input.participants,
    status: 'active_freeze',
  };
  writeJson(STORAGE_KEYS.SENTINELA_ALERTS, [alert, ...alerts]);

  // Shut down room and kill offending link immediately
  const existingRoom = getWatchParty(input.roomId);
  saveWatchParty({
    ...existingRoom,
    videoUrl: '',
    playing: false,
    currentTime: 0,
    roomShutdown: true,
    shutdownAlertId: alert.id,
    updatedAt: Date.now(),
  });

  // Freeze offending uploader account immediately (never founder)
  const uploaderAcct = getAccounts().find((a) => a.id === input.uploader.uid);
  if (input.freezeUploader !== false && !isFounderUser(uploaderAcct)) {
    setAccountSuspended(
      input.uploader.uid,
      true,
      `CRITICAL_CSAM — Bloqueio de emergência IA Sentinela (Dossiê ${alert.id})`
    );
  }
  void cloudSentinelaShutdown(input as unknown as Record<string, unknown>);

  return alert;
}

export function banSentinelaActors(callerUserId: string, alertId: string): SentinelaAlert[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId);
  if (!canAccessFounderDashboard(caller)) return getSentinelaAlerts();

  const alerts = getSentinelaAlerts();
  const target = alerts.find((a) => a.id === alertId);
  if (target) {
    const uploaderAcct = accounts.find((a) => a.id === target.uploader.uid);
    if (!isFounderUser(uploaderAcct)) {
      setAccountSuspended(
        target.uploader.uid,
        true,
        `Banimento Permanente — IA Sentinela (${target.code} · ${target.id})`
      );
    }
    const ownerAcct = accounts.find((a) => a.id === target.roomOwner.uid);
    if (!isFounderUser(ownerAcct)) {
      setAccountSuspended(
        target.roomOwner.uid,
        true,
        `Banimento por Responsabilidade da Sala — IA Sentinela (${target.code} · ${target.id})`
      );
    }
  }

  const next = alerts.map((a) =>
    a.id === alertId ? { ...a, status: 'banned' as const } : a
  );
  writeJson(STORAGE_KEYS.SENTINELA_ALERTS, next);
  void cloudAdminAction('ban_sentinela', { alertId });
  return next;
}

// Auto EXIF Metadata Stripper via HTML5 <canvas> (respects user's EXIF & Data Saver settings)
export function prepareFile(
  file: File,
  options?: { stripExif?: boolean; dataSaver?: boolean }
): Promise<PreparedMedia> {
  const activeSettings = getCurrentUser()?.settings;
  const stripExif = options?.stripExif ?? activeSettings?.stripExifOnUpload !== false;
  const dataSaver = options?.dataSaver ?? Boolean(activeSettings?.dataSaverMode);

  return new Promise((resolve, reject) => {
    const isVideo = file.type.startsWith('video/');
    const isGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
    const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

    if (isVideo) {
      if (file.size <= 8 * 1024 * 1024) {
        const reader = new FileReader();
        reader.onload = () => {
          resolve({
            kind: 'video',
            dataUrl: String(reader.result),
            mimeType: file.type || 'video/mp4',
            name: file.name,
          });
        };
        reader.onerror = () => reject(new Error('Failed to read video file'));
        reader.readAsDataURL(file);
      } else {
        const url = URL.createObjectURL(file);
        resolve({
          kind: 'video',
          dataUrl: url,
          mimeType: file.type || 'video/mp4',
          name: file.name,
        });
      }
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.onload = () => {
      const rawUrl = String(reader.result);
      if (isGif || isSvg || !stripExif) {
        resolve({
          kind: isGif ? 'gif' : 'image',
          dataUrl: rawUrl,
          mimeType: file.type || (isGif ? 'image/gif' : isSvg ? 'image/svg+xml' : 'image/jpeg'),
          name: file.name,
          exifStripped: false,
        });
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxDim = dataSaver ? 800 : 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ kind: 'image', dataUrl: rawUrl, mimeType: file.type, name: file.name, exifStripped: false });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const jpegQuality = dataSaver ? 0.72 : 0.86;
        const outUrl =
          outMime === 'image/png'
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', jpegQuality);
        resolve({
          kind: 'image',
          dataUrl: outUrl,
          mimeType: outMime,
          name: file.name,
          exifStripped: true,
        });
      };
      img.onerror = () =>
        resolve({ kind: 'image', dataUrl: rawUrl, mimeType: file.type, name: file.name, exifStripped: false });
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}
