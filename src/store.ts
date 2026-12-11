import {
  generateRecoveryCodes,
  generateSalt,
  hashSecret,
  verifySecret,
} from '@/utils/security';
import {
  sanitizeSingleLineInput,
  sanitizeTextInput,
} from '@/utils/sanitize';
import {
  clearChatDeletedOverride,
  cloudAcknowledgeWarning,
  cloudAddComment,
  cloudAddHighlight,
  cloudAddNotification,
  cloudAddStory,
  cloudAdminAction,
  cloudCreateDm,
  cloudCreateGroup,
  cloudCreatePost,
  cloudCreateRequest,
  cloudDeleteChat,
  cloudDeleteChatMessage,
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
  cloudSendMessage,
  cloudSentinelaShutdown,
  cloudSubmitReport,
  cloudToggleCommentLike,
  cloudToggleFollow,
  cloudToggleLike,
  cloudToggleSave,
  cloudUpdateHighlight,
  cloudUpdateProfile,
  cloudUpsertNote,
  cloudUpvoteRequest,
  isChatLocallyDeleted,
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
  themeMode?: 'light' | 'dark';
  autoPlayReels: boolean;
  startVideosMuted: boolean;
  autoPlayNotesMusic: boolean;
  dataSaverMode: boolean;
  reducedMotion: boolean;
  // Avançados - Privacidade
  privateAccount: boolean;
  allowDmsFrom: 'everyone' | 'followers' | 'nobody';
  onlineStatusVisibility: 'everyone' | 'followers' | 'nobody';
  musicVisibility: 'everyone' | 'followers' | 'nobody';
  showActivityStatus: boolean;
  readReceipts: boolean;
  confirmExternalLinks: boolean;
  // Avançados - Segurança & Anti-OSINT
  stripExifOnUpload: boolean;
  blurSensitiveMedia: boolean;
  privacyScreenBlur: boolean;
  twoFactorEnabled: boolean;
  appLockEnabled: boolean;
  protectChatCryptoWithPin: boolean;
  appLockTimeoutSec: 0 | 60 | 300;
  mutedKeywords: string[];
  blockedUserIds: string[];
  mutedUserIds: string[];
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
  e2eePublicKey?: string;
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
  music?: MusicTrack;
  items: StoryItem[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName?: string;
  text: string;
  media?: PreparedMedia;
  encrypted?: boolean;
  status?: 'sending' | 'sent' | 'error';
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
  disappearingMode?: 'off' | '24h' | '7d';
  statusText: string;
  unread: number;
  messages: ChatMessage[];
  mergedIds?: string[];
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
  volume24hUsd?: number;
  marketCapUsd?: number;
  high24h: number;
  low24h: number;
  sparkline: number[];
  starred?: boolean;
  category?: 'major' | 'meme';
  source?: 'coingecko' | 'coincap' | 'binance' | 'coinpaprika' | 'dexscreener';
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
  quant?: {
    quantScore: number;
    probAltaPct: number;
    probLateralPct: number;
    probQuedaPct: number;
    confidencePct: number;
    ev24hPct: number;
    volatility24hPct: number;
    liquidityLogScore: number;
    turnoverRatio: number;
    buyPressurePct: number;
    momentumIndex: number;
    riskReward: number;
  };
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
  category: 'Recurso' | 'Comunidade' | 'Design';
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
  tag: 'Announcement' | 'Update' | 'Security';
  createdAt: number;
}

export interface NotificationItem {
  id: string;
  recipientId?: string;
  actorId?: string;
  targetId?: string;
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
  SAVED_TRACKS: 'synq_v4_saved_tracks',
  SENTINELA_ALERTS: 'synq_v4_sentinela_alerts',
  DEVICE_ACCOUNT_IDS: 'synq_v4_device_accounts',
  DELETED_BANNERS: 'synq_v4_deleted_banners',
};

function readDeletedBannerSet(): Set<string> {
  return new Set(readJson<string[]>(STORAGE_KEYS.DELETED_BANNERS, []));
}

function setBannerDeletedState(userId: string, deleted: boolean): void {
  const next = readDeletedBannerSet();
  if (deleted) next.add(userId);
  else next.delete(userId);
  writeJson(STORAGE_KEYS.DELETED_BANNERS, Array.from(next).slice(-50));
}

export const OFFICIAL_CHANNEL_ID = 'synq-official';
export const OFFICIAL_HANDLE = '@synq.official';
export const APP_LOGO = '/assets/aistudio/Logotipo_SYNQ_Neon_em_Aqua_013f438b.png';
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
  themeMode: 'light',
  autoPlayReels: true,
  startVideosMuted: false,
  autoPlayNotesMusic: true,
  dataSaverMode: false,
  reducedMotion: false,
  privateAccount: false,
  allowDmsFrom: 'everyone',
  onlineStatusVisibility: 'everyone',
  musicVisibility: 'everyone',
  showActivityStatus: true,
  readReceipts: true,
  confirmExternalLinks: true,
  stripExifOnUpload: true,
  blurSensitiveMedia: false,
  privacyScreenBlur: false,
  twoFactorEnabled: false,
  appLockEnabled: false,
  protectChatCryptoWithPin: false,
  appLockTimeoutSec: 0,
  mutedKeywords: [],
  blockedUserIds: [],
  mutedUserIds: [],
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

const IDB_MEDIA_DB = 'synq_media_vault_v1';
const IDB_MEDIA_STORE = 'post_media';

function openMediaVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_MEDIA_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_MEDIA_STORE)) {
          db.createObjectStore(IDB_MEDIA_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function savePostMediaToVault(postId: string, dataUrl: string): Promise<void> {
  if (!postId || !dataUrl || dataUrl.length < 1024) return;
  const db = await openMediaVaultDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_MEDIA_STORE, 'readwrite');
      tx.objectStore(IDB_MEDIA_STORE).put(dataUrl, postId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore IndexedDB errors
  }
}

export async function readPostMediaFromVault(postId: string): Promise<string | null> {
  if (!postId) return null;
  const db = await openMediaVaultDb();
  if (!db) return null;
  try {
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(IDB_MEDIA_STORE, 'readonly');
      const req = tx.objectStore(IDB_MEDIA_STORE).get(postId);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export const EPHEMERAL_TTL_24H_MS = 24 * 60 * 60 * 1000;

function offloadHighlightList(hlList: ProfileHighlight[], minLength: number): {
  trimmed: ProfileHighlight[];
  changed: boolean;
} {
  let changed = false;
  const trimmed = hlList.map((hl) => {
    let nextCover = hl.coverUrl;
    if (nextCover && nextCover !== '__vault__' && nextCover.length >= minLength) {
      void savePostMediaToVault(`hlcover:${hl.id}`, nextCover);
      nextCover = '__vault__';
      changed = true;
    }
    const nextItems = (Array.isArray(hl.items) ? hl.items : []).map((item) => {
      if (!item.media) return item;
      let nextData = item.media.dataUrl;
      let nextPoster = item.media.posterUrl;
      let itemChanged = false;
      if (nextData && nextData !== '__vault__' && nextData.length >= minLength) {
        void savePostMediaToVault(`hlmedia:${item.id}`, nextData);
        nextData = '__vault__';
        itemChanged = true;
      }
      if (nextPoster && nextPoster !== '__vault__' && nextPoster.length >= minLength) {
        void savePostMediaToVault(`hlposter:${item.id}`, nextPoster);
        nextPoster = '__vault__';
        itemChanged = true;
      }
      if (!itemChanged) return item;
      changed = true;
      return {
        ...item,
        media: {
          ...item.media,
          dataUrl: nextData,
          ...(nextPoster !== undefined ? { posterUrl: nextPoster } : {}),
        },
      };
    });
    return {
      ...hl,
      coverUrl: nextCover,
      items: nextItems,
    };
  });
  return { trimmed, changed };
}

function writeJson<T>(key: string, value: T): void {
  if (key === STORAGE_KEYS.HIGHLIGHTS && Array.isArray(value)) {
    for (const hl of value as unknown as ProfileHighlight[]) {
      if (hl.coverUrl && hl.coverUrl !== '__vault__' && hl.coverUrl.length >= 60_000) {
        void savePostMediaToVault(`hlcover:${hl.id}`, hl.coverUrl);
      }
      for (const item of hl.items || []) {
        if (item.media?.dataUrl && item.media.dataUrl !== '__vault__' && item.media.dataUrl.length >= 60_000) {
          void savePostMediaToVault(`hlmedia:${item.id}`, item.media.dataUrl);
        }
        if (item.media?.posterUrl && item.media.posterUrl !== '__vault__' && item.media.posterUrl.length >= 60_000) {
          void savePostMediaToVault(`hlposter:${item.id}`, item.media.posterUrl);
        }
      }
    }
  }

  const serialized = JSON.stringify(value);
  try {
    localStorage.setItem(key, serialized);
    return;
  } catch {
    // Storage quota reached — offload heavy blobs to IndexedDB vault without deleting Highlights
  }

  try {
    if (key !== STORAGE_KEYS.CRYPTO) {
      localStorage.removeItem(STORAGE_KEYS.CRYPTO);
      localStorage.setItem(key, serialized);
      return;
    }
  } catch {
    // continue eviction
  }

  const offloadPostsToVault = (minLength: number, keepRecent: number) => {
    const cachedPosts = readJson<Post[]>(STORAGE_KEYS.POSTS, []);
    if (cachedPosts.length === 0) return;
    let changed = false;
    const trimmed = cachedPosts.map((p, idx) => {
      const url = p.media?.dataUrl;
      if (!url || url === '__vault__' || url.length < minLength) return p;
      void savePostMediaToVault(p.id, url);
      if (idx < keepRecent) return p;
      changed = true;
      return {
        ...p,
        media: {
          ...p.media!,
          dataUrl: '__vault__',
        },
      };
    });
    if (changed) {
      localStorage.setItem(STORAGE_KEYS.POSTS, JSON.stringify(trimmed));
    }
  };

  try {
    const cachedHighlights = readJson<ProfileHighlight[]>(STORAGE_KEYS.HIGHLIGHTS, []);
    if (cachedHighlights.length > 0 && key !== STORAGE_KEYS.HIGHLIGHTS) {
      const { trimmed, changed } = offloadHighlightList(cachedHighlights, 40_000);
      if (changed) {
        localStorage.setItem(STORAGE_KEYS.HIGHLIGHTS, JSON.stringify(trimmed));
      }
    }

    const cachedStories = readJson<StoryItem[]>(STORAGE_KEYS.STORIES, []);
    if (cachedStories.length > 3) {
      localStorage.setItem(STORAGE_KEYS.STORIES, JSON.stringify(cachedStories.slice(0, 3)));
    }

    if (key === STORAGE_KEYS.HIGHLIGHTS && Array.isArray(value)) {
      const hlList = value as unknown as ProfileHighlight[];
      for (const threshold of [60_000, 15_000, 2_048]) {
        const { trimmed } = offloadHighlightList(hlList, threshold);
        try {
          localStorage.setItem(key, JSON.stringify(trimmed));
          return;
        } catch {
          // continue shrinking media inside highlights into IndexedDB vault
        }
      }
    }

    if (key === STORAGE_KEYS.POSTS && Array.isArray(value)) {
      const postList = value as unknown as Post[];
      for (const p of postList) {
        if (p.media?.dataUrl && p.media.dataUrl !== '__vault__' && p.media.dataUrl.length >= 120_000) {
          void savePostMediaToVault(p.id, p.media.dataUrl);
        }
      }
      for (const keepCount of [3, 1, 0]) {
        const trimmed = postList.map((p, idx) => {
          if (idx < keepCount || !p.media?.dataUrl || p.media.dataUrl === '__vault__' || p.media.dataUrl.length < 120_000) {
            return p;
          }
          return {
            ...p,
            media: {
              ...p.media,
              dataUrl: '__vault__',
            },
          };
        });
        try {
          localStorage.setItem(key, JSON.stringify(trimmed));
          return;
        } catch {
          // continue shrinking older entries
        }
      }
      const light = postList.slice(0, 20).map((p) =>
        p.media?.dataUrl && p.media.dataUrl !== '__vault__' && p.media.dataUrl.length > 80_000
          ? { ...p, media: { ...p.media, dataUrl: '__vault__' } }
          : p
      );
      localStorage.setItem(key, JSON.stringify(light));
      return;
    }

    offloadPostsToVault(80_000, 1);
    try {
      localStorage.setItem(key, serialized);
      return;
    } catch {
      offloadPostsToVault(40_000, 0);
      if (key !== STORAGE_KEYS.STORIES) {
        const remainingStories = readJson<StoryItem[]>(STORAGE_KEYS.STORIES, []);
        if (remainingStories.length > 1) {
          localStorage.setItem(STORAGE_KEYS.STORIES, JSON.stringify(remainingStories.slice(0, 1)));
        }
      }
      localStorage.setItem(key, serialized);
    }
  } catch {
    // Final fallback failed
  }
}

export async function hydratePostsFromMediaVault(): Promise<boolean> {
  const posts = readJson<Post[]>(STORAGE_KEYS.POSTS, []);
  let postChanged = false;
  const hydratedPosts = await Promise.all(
    posts.map(async (p) => {
      if (!p.media) return p;
      const needsVault =
        p.media.dataUrl === '__vault__' ||
        !p.media.dataUrl ||
        (p.media.kind === 'video' && p.media.dataUrl.startsWith('data:image/'));
      if (!needsVault) return p;
      const stored = await readPostMediaFromVault(p.id);
      if (stored && stored !== '__vault__') {
        postChanged = true;
        return {
          ...p,
          media: {
            ...p.media,
            dataUrl: stored,
          },
        };
      }
      return p;
    })
  );
  if (postChanged) {
    writeJson(STORAGE_KEYS.POSTS, hydratedPosts);
  }

  const highlights = readJson<ProfileHighlight[]>(STORAGE_KEYS.HIGHLIGHTS, []);
  let hlChanged = false;
  const hydratedHighlights = await Promise.all(
    highlights.map(async (hl) => {
      let nextCover = hl.coverUrl;
      if (!nextCover || nextCover === '__vault__') {
        const storedCover = await readPostMediaFromVault(`hlcover:${hl.id}`);
        if (storedCover && storedCover !== '__vault__') {
          nextCover = storedCover;
          hlChanged = true;
        }
      }
      const nextItems = await Promise.all(
        (hl.items || []).map(async (item) => {
          if (!item.media) return item;
          let nextData = item.media.dataUrl;
          let nextPoster = item.media.posterUrl;
          let changedItem = false;
          if (!nextData || nextData === '__vault__') {
            const storedData = await readPostMediaFromVault(`hlmedia:${item.id}`);
            if (storedData && storedData !== '__vault__') {
              nextData = storedData;
              changedItem = true;
            }
          }
          if (nextPoster === '__vault__') {
            const storedPoster = await readPostMediaFromVault(`hlposter:${item.id}`);
            if (storedPoster && storedPoster !== '__vault__') {
              nextPoster = storedPoster;
              changedItem = true;
            }
          }
          if (!changedItem) return item;
          hlChanged = true;
          return {
            ...item,
            media: {
              ...item.media,
              dataUrl: nextData,
              ...(nextPoster !== undefined ? { posterUrl: nextPoster } : {}),
            },
          };
        })
      );
      return {
        ...hl,
        coverUrl: nextCover,
        items: nextItems,
      };
    })
  );
  if (hlChanged) {
    writeJson(STORAGE_KEYS.HIGHLIGHTS, hydratedHighlights);
  }

  return postChanged || hlChanged;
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
  authoritative?: boolean;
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
  const isAuthoritative = payload.authoritative !== false;
  if (payload.brandName) {
    try {
      localStorage.setItem(STORAGE_KEYS.BRAND_NAME, payload.brandName.trim() || 'SYNQ');
    } catch {
      // ignore
    }
  }

  let effectiveAccounts = getAccounts();
  const purgedGhostIds = new Set<string>();
  const deletedBanners = readDeletedBannerSet();

  if (Array.isArray(payload.accounts) && payload.accounts.length > 0) {
    const existingList = readJson<AuthUser[]>(STORAGE_KEYS.ACCOUNTS, []);
    for (const acc of [...existingList, ...payload.accounts]) {
      if (isLegacyGhostRecord(acc)) purgedGhostIds.add(acc.id);
    }
    const cleanExisting = existingList.filter((a) => !purgedGhostIds.has(a.id));
    const existingMap = new Map(cleanExisting.map((a) => [a.id, a]));
    const cleanRemoteAccounts = payload.accounts.filter((r) => !purgedGhostIds.has(r.id));
    const remoteIds = new Set(cleanRemoteAccounts.map((r) => r.id));

    const currentId = getCurrentUserId();
    const returnId = getReturnOwnerId();
    if (currentId && purgedGhostIds.has(currentId)) {
      setCurrentUserId(null);
    }

    const mergedRemote = cleanRemoteAccounts.map((remote) => {
      const local = existingMap.get(remote.id);
      const isSelf = remote.id === currentId || remote.id === returnId;
      const effectiveEmail = isSelf ? (remote.email || local?.email || '') : '';
      const resolvedBanner =
        remote.banner && remote.banner.length > 0
          ? remote.banner
          : deletedBanners.has(remote.id)
            ? ''
            : (local?.banner || '');
      return enforceRoleInvariant({
        ...remote,
        email: effectiveEmail,
        avatar: remote.avatar || local?.avatar,
        banner: resolvedBanner,
        bio: remote.bio || local?.bio || '',
        isGhost: false,
        followersList: dedupeIds(
          [...(remote.followersList || []), ...(local?.followersList || [])].filter(
            (id) => !purgedGhostIds.has(id)
          )
        ),
        followingList: (
          Array.isArray(remote.followingList)
            ? dedupeIds(remote.followingList)
            : dedupeIds(local?.followingList)
        ).filter((id) => !purgedGhostIds.has(id)),
        security: isSelf ? (local?.security ?? remote.security) : undefined,
      });
    });

    // Preserva contas oficiais (@synq.*) e contas locais válidas que não vêm da tabela Supabase profiles
    const preservedLocals = cleanExisting
      .filter(
        (a) =>
          a.id !== 'synq-cinema' &&
          !remoteIds.has(a.id) &&
          (a.isOfficial || isOfficialAccountId(a.id) || a.id.startsWith('usr-'))
      )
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

    effectiveAccounts = dedupeAccounts(reconcileFollowSymmetry(combined), currentId ?? undefined);
    writeJson(STORAGE_KEYS.ACCOUNTS, effectiveAccounts);
  }

  if (Array.isArray(payload.posts) && (isAuthoritative || payload.posts.length > 0)) {
    const cleanPosts = payload.posts
      .filter((p) => !purgedGhostIds.has(p.authorId))
      .map((p) => ({
        ...p,
        comments: (p.comments || []).filter((c) => !purgedGhostIds.has(c.authorId)),
      }));
    const enriched = enrichPostsFromAccounts(cleanPosts, effectiveAccounts);
    writeJson(STORAGE_KEYS.POSTS, enriched);
  }
  if (Array.isArray(payload.stories) && (isAuthoritative || payload.stories.length > 0)) {
    const cutoff = Date.now() - EPHEMERAL_TTL_24H_MS;
    const byId = new Map(effectiveAccounts.map((a) => [a.id, a]));
    const enrichedStories = payload.stories
      .filter((s) => !purgedGhostIds.has(s.authorId) && Number(s.createdAt || 0) > cutoff)
      .map((s) => {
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
  if (Array.isArray(payload.highlights) && (isAuthoritative || payload.highlights.length > 0)) {
    const cleanHighlights = payload.highlights.filter((h) => !purgedGhostIds.has(h.ownerId));
    writeJson(STORAGE_KEYS.HIGHLIGHTS, cleanHighlights);
  }
  if (Array.isArray(payload.chats) && (isAuthoritative || payload.chats.length > 0)) {
    const cleanChats = payload.chats
      .filter((c) => c.isOfficial || c.isGroup || !purgedGhostIds.has(c.peerId))
      .map((c) => ({
        ...c,
        participantIds: (c.participantIds || []).filter((id) => !purgedGhostIds.has(id)),
      }));
    const dedupedChats = pruneDisappearingMessages(
      dedupeChatThreads(cleanChats, getCurrentUserId() ?? undefined, effectiveAccounts)
    );
    writeJson(STORAGE_KEYS.CHATS, dedupedChats);
  }
  if (Array.isArray(payload.chatNotes) && (isAuthoritative || payload.chatNotes.length > 0)) {
    const cutoff = Date.now() - EPHEMERAL_TTL_24H_MS;
    writeJson(
      STORAGE_KEYS.CHAT_NOTES,
      payload.chatNotes.filter(
        (n) => !purgedGhostIds.has(n.userId) && Number(n.updatedAt || 0) > cutoff
      )
    );
  }
  if (Array.isArray(payload.reports) && (isAuthoritative || payload.reports.length > 0)) {
    writeJson(STORAGE_KEYS.REPORTS, payload.reports);
  }
  if (Array.isArray(payload.requests) && (isAuthoritative || payload.requests.length > 0)) {
    writeJson(STORAGE_KEYS.REQUESTS, payload.requests);
  }
  if (
    Array.isArray(payload.officialAnnouncements) &&
    (isAuthoritative || payload.officialAnnouncements.length > 0)
  ) {
    writeJson(STORAGE_KEYS.OFFICIAL_ANNOUNCEMENTS, payload.officialAnnouncements);
  }
  if (Array.isArray(payload.notifications) && (isAuthoritative || payload.notifications.length > 0)) {
    writeJson(
      STORAGE_KEYS.NOTIFICATIONS,
      payload.notifications.filter(
        (n) =>
          !purgedGhostIds.has(String(n.actorId || '')) &&
          !purgedGhostIds.has(String(n.recipientId || ''))
      )
    );
  }
  if (Array.isArray(payload.sentinelaAlerts) && (isAuthoritative || payload.sentinelaAlerts.length > 0)) {
    writeJson(STORAGE_KEYS.SENTINELA_ALERTS, payload.sentinelaAlerts);
  }
}

export function upsertSyncedAccount(
  user: AuthUser,
  options?: { setAsCurrent?: boolean }
): AuthUser {
  const existing = getAccounts();
  const normalized = enforceRoleInvariant(user);
  const foundIdx = existing.findIndex((a) => a.id === normalized.id);
  const deletedBanners = readDeletedBannerSet();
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
          const resolvedBanner =
            normalized.banner && normalized.banner.length > 0
              ? normalized.banner
              : deletedBanners.has(a.id)
                ? ''
                : (a.banner || '');
          return enforceRoleInvariant({
            ...a,
            ...normalized,
            avatar: normalized.avatar || a.avatar,
            banner: resolvedBanner,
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
    if (!normalized.isOfficial) {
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

export function canModerateUsers(user: AuthUser | null | undefined): boolean {
  if (!user || user.suspended || user.banned) return false;
  if (canAccessFounderDashboard(user)) return true;
  return user.role === 'moderator';
}

export function canModerateTarget(
  caller: AuthUser | null | undefined,
  target: AuthUser | null | undefined
): boolean {
  if (!caller || !target) return false;
  if (caller.id === target.id) return false;
  if (isFounderUser(target) || target.isOfficial) return false;
  if (canAccessFounderDashboard(caller)) return true;
  if (canModerateUsers(caller)) {
    return target.role === 'user';
  }
  return false;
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

export function isLegacyGhostRecord(user: Partial<AuthUser> | null | undefined): boolean {
  if (!user || user.isOfficial || user.isFounder) return false;
  const cleanEmail = (user.email || '').trim().toLowerCase();
  const cleanHandle = (user.handle || '').trim().toLowerCase();
  const cleanName = (user.name || '').trim();
  if (cleanHandle.startsWith('@ghost_')) return true;
  if (typeof user.id === 'string' && user.id.startsWith('ghost-')) return true;
  if (!cleanEmail.includes('@') && /^fantasma\s/i.test(cleanName)) return true;
  if (cleanEmail.includes('@')) return false;
  return Boolean(user.isGhost);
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
  const strictRole: 'owner' | 'moderator' | 'user' =
    founder || isOfficial ? 'owner' : a.role === 'moderator' ? 'moderator' : 'user';
  const tier = resolveBadgeTier({ ...a, isFounder: founder, isOfficial });
  return {
    ...a,
    avatar:
      isOfficial &&
      (!a.avatar ||
        a.avatar.includes('album_starboy') ||
        a.avatar.includes('Logotipo_SYNQ_Orbital'))
        ? OFFICIAL_AVATAR
        : a.avatar,
    banner: a.banner,
    bioSong: a.bioSong,
    isGhost: false,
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
    isGhost: false,
    suspended: false,
    lastSessionIp: getSessionIp(),
    settings: { ...DEFAULT_USER_SETTINGS },
    security: { salt: generateSalt(), failedAttempts: 0 },
    createdAt: Date.now(),
  };
}

const ACCOUNT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GENERIC_HANDLES = new Set(['', '@user', '@synq', '@fantasma']);

function scoreAccountRecord(a: AuthUser, preferredUserId?: string): number {
  let score = 0;
  if (isFounderUser(a)) score += 2000;
  if (preferredUserId && a.id === preferredUserId) score += 900;
  if (ACCOUNT_UUID_RE.test(a.id)) score += 300;
  if (a.email && a.email.includes('@')) score += 150;
  if (a.verified || (a.badgeTier && a.badgeTier !== 'none')) score += 80;
  if (a.avatar) score += 30;
  if (a.banner) score += 15;
  if (a.bio) score += 5;
  score += Math.min(20, (a.followersList?.length || 0) + (a.followingList?.length || 0));
  return score;
}

export function dedupeAccounts(accounts: AuthUser[], preferredUserId?: string): AuthUser[] {
  const officials: AuthUser[] = [];
  const officialSeen = new Set<string>();
  const nonOfficialBuckets = new Map<string, AuthUser[]>();

  for (const rawAcc of accounts) {
    const acc = enforceRoleInvariant(rawAcc);
    if (acc.isOfficial || isOfficialAccountId(acc.id)) {
      if (!officialSeen.has(acc.id)) {
        officialSeen.add(acc.id);
        officials.push(acc);
      }
      continue;
    }

    const emailKey = (acc.email || '').trim().toLowerCase();
    const handleKey = (acc.handle || '').trim().toLowerCase();
    const bucketKey = emailKey.includes('@')
      ? `email:${emailKey}`
      : !GENERIC_HANDLES.has(handleKey)
        ? `handle:${handleKey}`
        : `id:${acc.id}`;

    const bucket = nonOfficialBuckets.get(bucketKey);
    if (bucket) {
      bucket.push(acc);
    } else {
      nonOfficialBuckets.set(bucketKey, [acc]);
    }
  }

  const dedupedUsers: AuthUser[] = [];
  const seenIds = new Set<string>();
  for (const bucket of nonOfficialBuckets.values()) {
    const sorted = [...bucket].sort(
      (a, b) => scoreAccountRecord(b, preferredUserId) - scoreAccountRecord(a, preferredUserId)
    );
    const winner = sorted[0];
    if (seenIds.has(winner.id)) continue;
    seenIds.add(winner.id);

    const mergedFollowers = dedupeIds(sorted.flatMap((u) => u.followersList || []));
    const mergedFollowing = dedupeIds(sorted.flatMap((u) => u.followingList || []));
    dedupedUsers.push(
      enforceRoleInvariant({
        ...winner,
        avatar: winner.avatar || sorted.find((u) => u.avatar)?.avatar,
        banner: winner.banner || sorted.find((u) => u.banner)?.banner,
        bio: winner.bio || sorted.find((u) => u.bio)?.bio || '',
        followersList: mergedFollowers,
        followingList: mergedFollowing,
      })
    );
  }

  return [...officials, ...dedupedUsers];
}

export function getAccounts(): AuthUser[] {
  const raw = readJson<AuthUser[]>(STORAGE_KEYS.ACCOUNTS, []);
  let changed = false;
  const ghostIds = raw.filter(isLegacyGhostRecord).map((a) => a.id);
  const next = raw.filter((a) => a.id !== 'synq-cinema' && !isLegacyGhostRecord(a));
  if (raw.some((a) => a.id === 'synq-cinema')) {
    changed = true;
  }
  if (ghostIds.length > 0) {
    changed = true;
    const currentId = getCurrentUserId();
    if (currentId && ghostIds.includes(currentId)) {
      setCurrentUserId(null);
    }
    for (const gid of ghostIds) {
      purgeUserContent(gid);
    }
  }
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
  const normalized = dedupeAccounts(next, getCurrentUserId() ?? undefined);
  if (changed || normalized.length !== raw.length) {
    writeJson(STORAGE_KEYS.ACCOUNTS, normalized);
  }
  return normalized;
}

export function saveAccounts(accounts: AuthUser[]): void {
  writeJson(STORAGE_KEYS.ACCOUNTS, dedupeAccounts(accounts, getCurrentUserId() ?? undefined));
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
  return getAccounts().filter((a) => ids.has(a.id) && !a.isOfficial && !isLegacyGhostRecord(a));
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
  method?: 'Account';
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
    });
    saveAccounts([...accounts, existing]);
  } else {
    existing = updateUser(existing.id, { lastSessionIp: sessionIp }) ?? existing;
  }

  setCurrentUserId(existing.id);
  if (!existing.isOfficial) {
    rememberDeviceAccountId(existing.id);
  }
  recordLoginActivity({
    userId: existing.id,
    handle: existing.handle,
    method: input.method ?? 'Account',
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

export function applyProfileBadgeDelta(
  targetUserId: string,
  badgeTier: VerificationTier
): boolean {
  if (!targetUserId) return false;
  const accounts = getAccounts();
  let changed = false;
  const safeTier: VerificationTier = badgeTier === 'platinum' ? 'gold' : badgeTier;

  const nextAccounts = accounts.map((a) => {
    if (a.id !== targetUserId) return a;
    if (isFounderUser(a) || a.isOfficial) return a;
    const resolved = enforceRoleInvariant({
      ...a,
      badgeTier: safeTier,
      verified: safeTier !== 'none',
    });
    if (resolved.badgeTier !== a.badgeTier || resolved.verified !== a.verified) {
      changed = true;
    }
    return resolved;
  });

  if (changed) {
    saveAccounts(nextAccounts);
  }

  const target = nextAccounts.find((a) => a.id === targetUserId);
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
  return changed;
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
    const safePatch: Partial<AuthUser> = { ...patch };
    if (typeof safePatch.name === 'string') {
      safePatch.name = sanitizeSingleLineInput(safePatch.name, 60) || a.name;
    }
    if (typeof safePatch.bio === 'string') {
      safePatch.bio = sanitizeTextInput(safePatch.bio, 320);
    }
    if (safePatch.statusBubble && typeof safePatch.statusBubble === 'object') {
      safePatch.statusBubble = {
        ...safePatch.statusBubble,
        emoji: sanitizeSingleLineInput(safePatch.statusBubble.emoji ?? '🌑', 12) || '🌑',
        text: sanitizeSingleLineInput(safePatch.statusBubble.text ?? '', 80),
      };
    }
    if (Array.isArray(safePatch.badges)) {
      safePatch.badges = safePatch.badges.map((b) => ({
        ...b,
        label: sanitizeSingleLineInput(b.label, 32),
      }));
    }
    if ('banner' in safePatch) {
      if (!safePatch.banner) {
        safePatch.banner = undefined;
        setBannerDeletedState(userId, true);
      } else {
        setBannerDeletedState(userId, false);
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
    if ('banner' in cloudPatch && !cloudPatch.banner) {
      cloudPatch.banner = '';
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

export const APP_THEME_STORAGE_KEY = 'synq_theme_mode';

export function getStoredThemeMode(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem(APP_THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyDocumentTheme(mode: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const isDark = mode === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  try {
    window.localStorage.setItem(APP_THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage restrictions
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#0B0B0D' : '#EFF8FA');
  }
}

export function updateUserSettings(userId: string, patch: Partial<UserSettings>): AuthUser | null {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  const mergedSettings: UserSettings = {
    ...DEFAULT_USER_SETTINGS,
    ...(target.settings ?? {}),
    ...patch,
  };
  if (patch.themeMode) {
    applyDocumentTheme(patch.themeMode);
  }
  return updateUser(userId, { settings: mergedSettings });
}

export async function setUserPin(
  userId: string,
  newPin: string,
  options?: { enableAppLock?: boolean; protectChatCrypto?: boolean }
): Promise<AuthUser | null> {
  const clean = newPin.trim();
  if (!/^\d{4,6}$/.test(clean)) return null;
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target) return null;
  const salt = target.security?.salt || generateSalt();
  const pinHash = await hashSecret(clean, salt);
  const nextAppLock =
    options?.enableAppLock !== undefined
      ? options.enableAppLock
      : options?.protectChatCrypto !== undefined
        ? Boolean(target.settings?.appLockEnabled)
        : true;
  const nextProtectChatCrypto =
    options?.protectChatCrypto !== undefined
      ? options.protectChatCrypto
      : Boolean(target.settings?.protectChatCryptoWithPin);
  return updateUser(userId, {
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...(target.settings ?? {}),
      appLockEnabled: nextAppLock,
      protectChatCryptoWithPin: nextProtectChatCrypto,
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
      protectChatCryptoWithPin: false,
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

  const check = await verifySecret(pin.trim(), target.security.salt, target.security.pinHash);
  if (check.match) {
    const upgradedPinHash = check.needsUpgrade
      ? await hashSecret(pin.trim(), target.security.salt)
      : target.security.pinHash;
    updateUser(userId, {
      security: {
        ...target.security,
        pinHash: upgradedPinHash,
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

  const check = await verifySecret(passcode.trim(), target.security.salt, target.security.passcodeHash);
  if (check.match) {
    const upgradedPassHash = check.needsUpgrade
      ? await hashSecret(passcode.trim(), target.security.salt)
      : target.security.passcodeHash;
    updateUser(userId, {
      security: {
        ...target.security,
        passcodeHash: upgradedPassHash,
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
  let matchedIdx = -1;
  for (let i = 0; i < hashes.length; i++) {
    const res = await verifySecret(normalized, target.security.salt, hashes[i]);
    if (res.match) {
      matchedIdx = i;
      break;
    }
  }
  if (matchedIdx === -1) return false;

  const remaining = hashes.filter((_, i) => i !== matchedIdx);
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
  if (sender.settings?.blockedUserIds?.includes(recipient.id)) {
    return {
      allowed: false,
      reason: `Você bloqueou ${recipient.handle}. Desbloqueie para enviar mensagens.`,
    };
  }
  if (recipient.settings?.blockedUserIds?.includes(sender.id)) {
    return {
      allowed: false,
      reason: `${recipient.handle} restringiu interações com sua conta.`,
    };
  }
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

export function canInitiateCall(
  caller: AuthUser,
  recipient?: AuthUser | null
): { allowed: boolean; reason?: string } {
  if (!recipient) return { allowed: true };
  if (caller.settings?.blockedUserIds?.includes(recipient.id)) {
    return {
      allowed: false,
      reason: `Você bloqueou ${recipient.handle}. Desbloqueie para ligar.`,
    };
  }
  if (recipient.settings?.blockedUserIds?.includes(caller.id)) {
    return {
      allowed: false,
      reason: `${recipient.handle} restringiu chamadas e mensagens.`,
    };
  }
  if (isFounderUser(caller) || recipient.isOfficial) return { allowed: true };
  const rule = recipient.settings?.allowDmsFrom ?? 'everyone';
  if (rule === 'nobody') {
    return {
      allowed: false,
      reason: `${recipient.handle} desativou DMs e chamadas.`,
    };
  }
  if (rule === 'followers') {
    const allowed =
      recipient.followingList.includes(caller.id) ||
      recipient.followersList.includes(caller.id);
    if (!allowed) {
      return {
        allowed: false,
        reason: `${recipient.handle} aceita chamadas apenas de seguidores.`,
      };
    }
  }
  return { allowed: true };
}

function checkThreeLevelPrivacy(
  viewer: AuthUser | null | undefined,
  target: AuthUser | null | undefined,
  rule: 'everyone' | 'followers' | 'nobody' | undefined
): boolean {
  if (!target) return false;
  if (viewer && viewer.id === target.id) return true;
  const effective = rule ?? 'everyone';
  if (effective === 'nobody') return false;
  if (effective === 'followers') {
    if (!viewer) return false;
    return (
      target.followersList.includes(viewer.id) ||
      target.followingList.includes(viewer.id)
    );
  }
  return true;
}

export function canViewOnlineStatus(
  viewer: AuthUser | null | undefined,
  target: AuthUser | null | undefined
): boolean {
  if (!target) return false;
  if (target.settings?.showActivityStatus === false) return false;
  return checkThreeLevelPrivacy(viewer, target, target.settings?.onlineStatusVisibility);
}

export function canViewMusicWidget(
  viewer: AuthUser | null | undefined,
  target: AuthUser | null | undefined
): boolean {
  if (!target) return false;
  return checkThreeLevelPrivacy(viewer, target, target.settings?.musicVisibility);
}

export function toggleBlockedUser(currentUserId: string, targetUserId: string): boolean {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) return false;
  const accounts = getAccounts();
  const current = accounts.find((a) => a.id === currentUserId);
  if (!current) return false;
  const existing = current.settings?.blockedUserIds ?? [];
  const nextBlocked = !existing.includes(targetUserId);
  const nextIds = nextBlocked
    ? Array.from(new Set([...existing, targetUserId]))
    : existing.filter((id) => id !== targetUserId);
  updateUserSettings(currentUserId, { blockedUserIds: nextIds });
  const dmId = makeDmChatId(currentUserId, targetUserId);
  const chats = getChats();
  let chatChanged = false;
  const updatedChats = chats.map((c) => {
    if (
      !c.isGroup &&
      !c.isOfficial &&
      (c.id === dmId || c.peerId === targetUserId || c.participantIds?.includes(targetUserId))
    ) {
      if (Boolean(c.blocked) !== nextBlocked) {
        chatChanged = true;
        void cloudPatchChat(c.id, { blocked: nextBlocked });
        return { ...c, blocked: nextBlocked };
      }
    }
    return c;
  });
  if (chatChanged) {
    writeJson(STORAGE_KEYS.CHATS, updatedChats);
  }
  return nextBlocked;
}

export function toggleMutedUser(currentUserId: string, targetUserId: string): boolean {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) return false;
  const accounts = getAccounts();
  const current = accounts.find((a) => a.id === currentUserId);
  if (!current) return false;
  const existing = current.settings?.mutedUserIds ?? [];
  const nextMuted = !existing.includes(targetUserId);
  const nextIds = nextMuted
    ? Array.from(new Set([...existing, targetUserId]))
    : existing.filter((id) => id !== targetUserId);
  updateUserSettings(currentUserId, { mutedUserIds: nextIds });
  const dmId = makeDmChatId(currentUserId, targetUserId);
  const chats = getChats();
  let chatChanged = false;
  const updatedChats = chats.map((c) => {
    if (
      !c.isGroup &&
      !c.isOfficial &&
      (c.id === dmId || c.peerId === targetUserId || c.participantIds?.includes(targetUserId))
    ) {
      if (Boolean(c.muted) !== nextMuted) {
        chatChanged = true;
        void cloudPatchChat(c.id, { muted: nextMuted });
        return { ...c, muted: nextMuted };
      }
    }
    return c;
  });
  if (chatChanged) {
    writeJson(STORAGE_KEYS.CHATS, updatedChats);
  }
  return nextMuted;
}

export interface ModerationCallOptions {
  targetSnapshot?: AuthUser;
  callerUserId?: string;
  onCloudResult?: (res: { ok: boolean; error?: string }) => void;
}

function normalizeModerationOpts(
  arg?: AuthUser | ModerationCallOptions
): ModerationCallOptions {
  if (!arg) return {};
  if ('id' in arg && typeof arg.id === 'string') {
    return { targetSnapshot: arg };
  }
  return arg as ModerationCallOptions;
}

export function setAccountSuspended(
  userId: string,
  suspended: boolean,
  reason = 'Violação das diretrizes da comunidade',
  targetSnapshotOrOpts?: AuthUser | ModerationCallOptions
): AuthUser[] {
  const opts = normalizeModerationOpts(targetSnapshotOrOpts);
  const accounts = getAccounts();
  const caller = opts.callerUserId
    ? accounts.find((a) => a.id === opts.callerUserId) ?? getCurrentUser()
    : getCurrentUser();
  const hasTarget = accounts.some((a) => a.id === userId);
  const baseAccounts =
    !hasTarget && opts.targetSnapshot && !opts.targetSnapshot.isOfficial && !isFounderUser(opts.targetSnapshot)
      ? [...accounts, enforceRoleInvariant(opts.targetSnapshot)]
      : accounts;
  const target = baseAccounts.find((a) => a.id === userId);
  if (caller && target && opts.callerUserId && !canModerateTarget(caller, target)) {
    opts.onCloudResult?.({ ok: false, error: 'Permissão insuficiente para moderar esta conta.' });
    return accounts;
  }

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
  void cloudAdminAction('suspend_user', { targetUserId: userId, suspended, reason }).then((res) => {
    opts.onCloudResult?.(res);
  });
  return next;
}

export function banAccountPermanently(
  callerUserId: string,
  userId: string,
  reason = 'Banimento permanente pela administração',
  targetSnapshotOrOpts?: AuthUser | ModerationCallOptions
): AuthUser[] {
  const opts = normalizeModerationOpts(targetSnapshotOrOpts);
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId) ?? getCurrentUser();
  const hasTarget = accounts.some((a) => a.id === userId);
  const baseAccounts =
    !hasTarget && opts.targetSnapshot && !opts.targetSnapshot.isOfficial && !isFounderUser(opts.targetSnapshot)
      ? [...accounts, enforceRoleInvariant(opts.targetSnapshot)]
      : accounts;
  const target = baseAccounts.find((a) => a.id === userId);

  if (!canModerateUsers(caller) || (target && !canModerateTarget(caller, target))) {
    opts.onCloudResult?.({ ok: false, error: 'Permissão insuficiente para banir esta conta.' });
    return accounts;
  }

  const next = baseAccounts.map((a) =>
    a.id === userId && !a.isOfficial && !isFounderUser(a)
      ? {
          ...a,
          suspended: true,
          banned: true,
          suspendedReason: reason.trim() || 'Conta banida permanentemente pela administração.',
        }
      : a
  );
  saveAccounts(next);
  void cloudAdminAction('ban_user', { targetUserId: userId, reason }).then((res) => {
    opts.onCloudResult?.(res);
  });
  return next;
}

export function warnAccount(
  callerUserId: string,
  userId: string,
  message: string,
  targetSnapshotOrOpts?: AuthUser | ModerationCallOptions
): AuthUser[] {
  const opts = normalizeModerationOpts(targetSnapshotOrOpts);
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId) ?? getCurrentUser();
  const hasTarget = accounts.some((a) => a.id === userId);
  const baseAccounts =
    !hasTarget && opts.targetSnapshot && !opts.targetSnapshot.isOfficial && !isFounderUser(opts.targetSnapshot)
      ? [...accounts, enforceRoleInvariant(opts.targetSnapshot)]
      : accounts;
  const target = baseAccounts.find((a) => a.id === userId);

  if (!canModerateUsers(caller) || (target && !canModerateTarget(caller, target))) {
    opts.onCloudResult?.({ ok: false, error: 'Permissão insuficiente para enviar aviso.' });
    return accounts;
  }

  const cleanMsg = message.trim() || 'Aviso oficial da administração SYNQ.';
  const now = Date.now();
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
      recipientId: target.id,
      actorId: caller?.id || OFFICIAL_CHANNEL_ID,
      category: 'system',
      actorHandle: caller?.handle || OFFICIAL_HANDLE,
      actorName: 'Administração SYNQ',
      text: `enviou um aviso oficial para você: "${cleanMsg}"`,
    });
  }
  void cloudAdminAction('warn_user', { targetUserId: userId, reason: cleanMsg }).then((res) => {
    opts.onCloudResult?.(res);
  });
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

export function deleteAccountPermanently(
  userId: string,
  opts?: ModerationCallOptions
): AuthUser[] {
  const currentAccounts = getAccounts();
  const caller = opts?.callerUserId
    ? currentAccounts.find((a) => a.id === opts.callerUserId) ?? getCurrentUser()
    : getCurrentUser();
  const target = currentAccounts.find((a) => a.id === userId) ?? opts?.targetSnapshot;
  if (!canModerateUsers(caller) || (target && !canModerateTarget(caller, target))) {
    opts?.onCloudResult?.({ ok: false, error: 'Permissão insuficiente para excluir esta conta.' });
    return currentAccounts;
  }
  if (target && (target.isOfficial || isFounderUser(target))) {
    opts?.onCloudResult?.({ ok: false, error: 'Contas Fundador/Oficial são protegidas.' });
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
  void cloudAdminAction('delete_user', { targetUserId: userId }).then((res) => {
    opts?.onCloudResult?.(res);
  });
  if (getCurrentUserId() === userId) {
    setCurrentUserId(next[0]?.id ?? null);
  }
  return next;
}

export async function deleteOwnAccountAsync(userId: string): Promise<{ ok: boolean; error?: string }> {
  const accounts = getAccounts();
  const target = accounts.find((a) => a.id === userId);
  if (!target || target.isOfficial || isFounderUser(target)) {
    return { ok: false, error: 'Contas Fundador/Oficial não podem ser excluídas.' };
  }
  const cloudRes = await cloudDeleteOwnAccount(userId);
  if (!cloudRes.ok) {
    return cloudRes;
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
  const devIds = readJson<string[]>(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, []).filter((id) => id !== userId);
  writeJson(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, devIds);
  setReturnOwnerId(null);
  setCurrentUserId(null);
  return { ok: true };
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
  const devIds = readJson<string[]>(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, []).filter((id) => id !== userId);
  writeJson(STORAGE_KEYS.DEVICE_ACCOUNT_IDS, devIds);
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
        recipientId: targetUserId,
        actorId: currentUserId,
        category: 'following',
        actorHandle: me.handle,
        actorName: me.name,
        text: 'começou a seguir você',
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
  const cleanCaption = sanitizeTextInput(input.caption, 2200);
  const extractedHashtags = Array.from(
    new Set(
      (cleanCaption.match(/#[a-zA-Z0-9_À-ÿ]+/g) || []).map((t) =>
        t.slice(1).toLowerCase()
      )
    )
  );
  const mergedTags = Array.from(
    new Set([
      ...(input.tags ?? []).map((t) => sanitizeSingleLineInput(t, 40)).filter(Boolean),
      ...extractedHashtags,
    ])
  );
  const cleanNiche = input.niche ? sanitizeSingleLineInput(input.niche, 60) : undefined;
  const created: Post = {
    id: `post-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    authorId: input.authorId,
    authorName: input.authorName,
    authorHandle: input.authorHandle,
    authorAvatar: input.authorAvatar,
    authorVerified: input.authorVerified,
    authorBadgeTier: input.authorBadgeTier,
    isOfficial: input.isOfficial,
    caption: cleanCaption,
    media: input.media,
    music: input.music,
    kind: input.kind,
    niche: cleanNiche,
    tags: mergedTags,
    audioTrack: input.music
      ? sanitizeSingleLineInput(`${input.music.title} — ${input.music.artist}`, 160)
      : input.audioTrack
        ? sanitizeSingleLineInput(input.audioTrack, 160)
        : undefined,
    likes: 0,
    likedByIds: [],
    savedByIds: [],
    comments: [],
    createdAt: Date.now(),
  };
  if (created.media?.dataUrl) {
    void savePostMediaToVault(created.id, created.media.dataUrl);
  }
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
  const cleanText = sanitizeTextInput(comment.text, 1000);
  if (!cleanText.trim()) return;
  const newComment: PostComment = {
    id: commentId,
    authorId: comment.authorId ?? authorAcc?.id ?? 'local',
    author: authorAcc?.name ?? comment.author,
    handle: authorAcc?.handle ?? comment.handle,
    authorAvatar: authorAcc?.avatar,
    authorBadgeTier: badgeTier,
    authorVerified: badgeTier !== 'none',
    isOfficial: Boolean(authorAcc?.isOfficial),
    text: cleanText,
    createdAt: Date.now(),
    likes: 0,
    likedByIds: [],
  };
  const currentPosts = getPosts();
  const targetPost = currentPosts.find((p) => p.id === postId);
  const posts = currentPosts.map((p) => {
    if (p.id !== postId) return p;
    return { ...p, comments: [...(p.comments || []), newComment] };
  });
  writeJson(STORAGE_KEYS.POSTS, posts);
  void cloudAddComment(postId, newComment);
  if (targetPost?.authorId && targetPost.authorId !== newComment.authorId) {
    addNotification({
      recipientId: targetPost.authorId,
      actorId: newComment.authorId,
      category: 'comment',
      actorHandle: newComment.handle,
      actorName: newComment.author,
      text: `comentou na sua publicação: "${cleanText.slice(0, 48)}"`,
    });
  }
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
  const canModerate = canModerateUsers(actor) || Boolean(actor?.isOfficial);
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

// Stories & Highlights (24h auto-expiration on Stories; Highlights remain permanent)
export function getStories(): StoryItem[] {
  const cutoff = Date.now() - EPHEMERAL_TTL_24H_MS;
  const raw = readJson<StoryItem[]>(STORAGE_KEYS.STORIES, []);
  const active = raw.filter((s) => Number(s.createdAt || 0) > cutoff);
  if (active.length !== raw.length) {
    writeJson(STORAGE_KEYS.STORIES, active);
  }
  return active;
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
    caption: sanitizeTextInput(input.caption, 500),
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
  caption?: string;
  media?: PreparedMedia;
  music?: MusicTrack;
  items?: Array<{ media: PreparedMedia; caption?: string; music?: MusicTrack }>;
  user: AuthUser;
}): ProfileHighlight {
  const list = getHighlights();
  const now = Date.now();
  const sourceItems =
    Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : input.media
        ? [{ media: input.media, caption: input.caption || '', music: input.music }]
        : [];
  const builtItems: StoryItem[] = sourceItems.slice(0, 20).map((entry, idx) => ({
    id: `hl-item-${now}-${idx}`,
    authorId: input.user.id,
    authorName: input.user.name,
    authorHandle: input.user.handle,
    authorAvatar: input.user.avatar,
    authorVerified: input.user.verified,
    authorBadgeTier: input.user.badgeTier,
    caption: sanitizeTextInput(entry.caption ?? input.caption ?? '', 500),
    media: entry.media,
    music: entry.music ?? input.music,
    createdAt: now + idx,
    viewedByIds: [],
  }));
  const resolvedCover =
    input.coverUrl ||
    builtItems[0]?.media.posterUrl ||
    builtItems[0]?.media.dataUrl ||
    '';
  const created: ProfileHighlight = {
    id: `hl-${now}-${Math.random().toString(36).slice(2, 5)}`,
    ownerId: input.user.id,
    title: sanitizeSingleLineInput(input.title, 50) || 'Destaque',
    coverUrl: resolvedCover,
    ...(input.music ? { music: input.music } : {}),
    items: builtItems,
  };
  if (created.coverUrl && created.coverUrl.length >= 60_000) {
    void savePostMediaToVault(`hlcover:${created.id}`, created.coverUrl);
  }
  for (const item of created.items) {
    if (item.media?.dataUrl && item.media.dataUrl.length >= 60_000) {
      void savePostMediaToVault(`hlmedia:${item.id}`, item.media.dataUrl);
    }
    if (item.media?.posterUrl && item.media.posterUrl.length >= 60_000) {
      void savePostMediaToVault(`hlposter:${item.id}`, item.media.posterUrl);
    }
  }
  writeJson(STORAGE_KEYS.HIGHLIGHTS, [created, ...list]);
  void cloudAddHighlight(created);
  return created;
}

export function removeStoryFromHighlight(highlightId: string, storyId: string): ProfileHighlight[] {
  const prev = getHighlights();
  let updatedTarget: ProfileHighlight | null = null;
  let removedAll = false;
  const next = prev
    .map((hl) => {
      if (hl.id !== highlightId) return hl;
      const items = hl.items.filter((i) => i.id !== storyId);
      const coverUrl = items[0]?.media.posterUrl || items[0]?.media.dataUrl || hl.coverUrl;
      const updated = { ...hl, items, coverUrl };
      if (items.length === 0) {
        removedAll = true;
      } else {
        updatedTarget = updated;
      }
      return updated;
    })
    .filter((hl) => hl.items.length > 0);
  writeJson(STORAGE_KEYS.HIGHLIGHTS, next);
  if (removedAll) {
    void cloudDeleteHighlight(highlightId);
  } else if (updatedTarget) {
    void cloudUpdateHighlight(updatedTarget);
  }
  return next;
}

export function deleteHighlight(highlightId: string): ProfileHighlight[] {
  const next = getHighlights().filter((hl) => hl.id !== highlightId);
  writeJson(STORAGE_KEYS.HIGHLIGHTS, next);
  void cloudDeleteHighlight(highlightId);
  return next;
}

const GENERIC_PEER_NAMES = new Set([
  '',
  'mensagem direta',
  'usuário',
  'usuario',
  'usuário synq',
  'usuario synq',
]);

function normalizePeerHandle(handle?: string): string {
  const clean = (handle || '').trim().toLowerCase();
  if (!clean || !clean.startsWith('@') || GENERIC_HANDLES.has(clean)) return '';
  return clean;
}

function buildAvatarProfileKey(name?: string, avatar?: string): string {
  const cleanName = (name || '').trim().toLowerCase();
  const cleanAvatar = (avatar || '').trim();
  if (!cleanAvatar || cleanAvatar.length < 24 || cleanAvatar === OFFICIAL_AVATAR) return '';
  if (!cleanName || GENERIC_PEER_NAMES.has(cleanName) || cleanName.startsWith('fantasma ')) return '';
  return `profile:${cleanName}::${cleanAvatar.slice(0, 96)}::${cleanAvatar.length}`;
}

function mergeChatMessageLists(threads: ChatThread[]): ChatMessage[] {
  const all = threads.flatMap((t) => (Array.isArray(t.messages) ? t.messages : []));
  const byId = new Map<string, ChatMessage>();
  const sigs = new Set<string>();
  const sorted = [...all].sort((a, b) => a.createdAt - b.createdAt);

  for (const msg of sorted) {
    if (!msg || !msg.id) continue;
    if (byId.has(msg.id)) continue;
    const bucketTs = Math.floor((msg.createdAt || 0) / 1500);
    const sig = `${msg.senderId}::${msg.text || ''}::${msg.media?.name || ''}::${bucketTs}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);
    byId.set(msg.id, msg);
  }
  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}

function resolveThreadPeer(
  thread: ChatThread,
  currentUserId: string | undefined,
  byId: Map<string, AuthUser>,
  byHandle: Map<string, AuthUser>
): AuthUser | undefined {
  const otherParticipant = Array.isArray(thread.participantIds)
    ? thread.participantIds.find((pid) => pid && pid !== currentUserId)
    : undefined;
  const fromId =
    (thread.peerId && thread.peerId !== currentUserId ? byId.get(thread.peerId) : undefined) ||
    (otherParticipant ? byId.get(otherParticipant) : undefined);
  if (fromId) return fromId;
  const normHandle = normalizePeerHandle(thread.peerHandle);
  if (normHandle) return byHandle.get(normHandle);
  return undefined;
}

function mergeDmBucket(
  group: ChatThread[],
  currentUserId: string | undefined,
  byId: Map<string, AuthUser>,
  byHandle: Map<string, AuthUser>
): ChatThread {
  const peerAccounts = group
    .map((t) => resolveThreadPeer(t, currentUserId, byId, byHandle))
    .filter((a): a is AuthUser => Boolean(a));
  const canonicalPeer = peerAccounts[0];
  const expectedDmId =
    currentUserId && canonicalPeer ? makeDmChatId(currentUserId, canonicalPeer.id) : '';

  const ranked = [...group].sort((a, b) => {
    const aExact = expectedDmId && a.id === expectedDmId ? 1 : 0;
    const bExact = expectedDmId && b.id === expectedDmId ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    const aLast = a.messages?.[a.messages.length - 1]?.createdAt || 0;
    const bLast = b.messages?.[b.messages.length - 1]?.createdAt || 0;
    if (aLast !== bLast) return bLast - aLast;

    return (b.messages?.length || 0) - (a.messages?.length || 0);
  });

  const primary = ranked[0];
  const mergedMessages = mergeChatMessageLists(group);
  const mergedIds = Array.from(
    new Set(group.flatMap((t) => [t.id, ...(Array.isArray(t.mergedIds) ? t.mergedIds : [])]))
  );
  const participantIds = Array.from(
    new Set(
      group
        .flatMap((t) => (Array.isArray(t.participantIds) ? t.participantIds : []))
        .filter(Boolean)
    )
  );
  if (currentUserId && !participantIds.includes(currentUserId)) {
    participantIds.push(currentUserId);
  }
  if (canonicalPeer && !participantIds.includes(canonicalPeer.id)) {
    participantIds.push(canonicalPeer.id);
  }

  return {
    ...primary,
    peerId: canonicalPeer?.id || primary.peerId,
    peerName: canonicalPeer?.name || primary.peerName,
    peerHandle: canonicalPeer?.handle || primary.peerHandle,
    peerAvatar: canonicalPeer?.avatar || group.find((t) => t.peerAvatar)?.peerAvatar || primary.peerAvatar,
    participantIds,
    customNickname: group.find((t) => t.customNickname)?.customNickname,
    muted: group.some((t) => t.muted),
    blocked: group.some((t) => t.blocked),
    unread: Math.max(...group.map((t) => t.unread || 0), 0),
    messages: mergedMessages,
    mergedIds: mergedIds.length > 1 ? mergedIds : primary.mergedIds,
  };
}

export function dedupeChatThreads(
  chats: ChatThread[],
  currentUserId?: string,
  accountsList?: AuthUser[]
): ChatThread[] {
  const accs = accountsList ?? readJson<AuthUser[]>(STORAGE_KEYS.ACCOUNTS, []);
  const byId = new Map(accs.map((a) => [a.id, a]));
  const byHandle = new Map<string, AuthUser>();
  for (const a of accs) {
    const h = normalizePeerHandle(a.handle);
    if (h && !byHandle.has(h)) byHandle.set(h, a);
  }

  const specialOrGroups: ChatThread[] = [];
  const seenGroupIds = new Set<string>();
  const dmRaw: ChatThread[] = [];

  for (const c of chats) {
    if (!c || !c.id) continue;
    if (c.isOfficial || c.id === 'thread-official' || c.isGroup) {
      if (!seenGroupIds.has(c.id)) {
        seenGroupIds.add(c.id);
        specialOrGroups.push(c);
      }
      continue;
    }
    dmRaw.push(c);
  }

  // Pass 1: group DM threads by canonical peer ID or non-generic @handle
  const pass1Buckets = new Map<string, ChatThread[]>();
  for (const t of dmRaw) {
    const peer = resolveThreadPeer(t, currentUserId, byId, byHandle);
    const otherId =
      peer?.id ||
      (t.peerId && t.peerId !== currentUserId ? t.peerId : '') ||
      (Array.isArray(t.participantIds) ? t.participantIds.find((pid) => pid && pid !== currentUserId) || '' : '');
    const handleKey = normalizePeerHandle(peer?.handle || t.peerHandle);
    const key = handleKey ? `handle:${handleKey}` : otherId ? `peer:${otherId}` : `id:${t.id}`;
    const list = pass1Buckets.get(key);
    if (list) list.push(t);
    else pass1Buckets.set(key, [t]);
  }

  const pass1Merged = Array.from(pass1Buckets.values()).map((bucket) =>
    mergeDmBucket(bucket, currentUserId, byId, byHandle)
  );

  // Pass 2: collapse duplicate accounts/threads sharing exact display name + uploaded avatar
  const pass2Buckets = new Map<string, ChatThread[]>();
  for (const t of pass1Merged) {
    const peer = resolveThreadPeer(t, currentUserId, byId, byHandle);
    const profileKey = buildAvatarProfileKey(peer?.name || t.peerName, peer?.avatar || t.peerAvatar);
    const key = profileKey || `thread:${t.id}`;
    const list = pass2Buckets.get(key);
    if (list) list.push(t);
    else pass2Buckets.set(key, [t]);
  }

  const dedupedDms = Array.from(pass2Buckets.values()).map((bucket) =>
    bucket.length > 1 ? mergeDmBucket(bucket, currentUserId, byId, byHandle) : bucket[0]
  );

  return [...specialOrGroups, ...dedupedDms];
}

export function pruneDisappearingMessages(chats: ChatThread[]): ChatThread[] {
  const now = Date.now();
  return chats.map((c) => {
    if (!c.disappearingMode || c.disappearingMode === 'off') return c;
    const ttlMs = c.disappearingMode === '24h' ? EPHEMERAL_TTL_24H_MS : 7 * EPHEMERAL_TTL_24H_MS;
    const filtered = c.messages.filter((m) => now - (m.createdAt || 0) <= ttlMs);
    if (filtered.length === c.messages.length) return c;
    return { ...c, messages: filtered };
  });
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
          !existingOfficial.peerAvatar ||
          existingOfficial.peerAvatar.includes('album_starboy') ||
          existingOfficial.peerAvatar.includes('Logotipo_SYNQ_Orbital')
            ? OFFICIAL_AVATAR
            : existingOfficial.peerAvatar,
      }
    : officialSeed;
  const rest = list.filter((c) => c.id !== 'thread-official');
  const combined = [official, ...rest];
  const deduped = pruneDisappearingMessages(dedupeChatThreads(combined, getCurrentUserId() ?? undefined));
  if (
    deduped.length !== list.length ||
    deduped.some((c, idx) => c.messages.length !== list[idx]?.messages?.length)
  ) {
    writeJson(STORAGE_KEYS.CHATS, deduped);
  }
  return deduped;
}

export function getChatNotes(): ChatNote[] {
  const cutoff = Date.now() - EPHEMERAL_TTL_24H_MS;
  const raw = readJson<ChatNote[]>(STORAGE_KEYS.CHAT_NOTES, []);
  const active = raw.filter((n) => Number(n.updatedAt || 0) > cutoff);
  if (active.length !== raw.length) {
    writeJson(STORAGE_KEYS.CHAT_NOTES, active);
  }
  return active;
}

export function upsertChatNote(input: ChatNote): ChatNote[] {
  const freshNote: ChatNote = {
    ...input,
    text: sanitizeSingleLineInput(input.text, 80),
    updatedAt: Date.now(),
  };
  const existing = getChatNotes().filter((n) => n.userId !== freshNote.userId);
  const next = [freshNote, ...existing];
  writeJson(STORAGE_KEYS.CHAT_NOTES, next);
  void cloudUpsertNote(freshNote);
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
  const targetHandle = normalizePeerHandle(input.peer.handle);
  const targetProfileKey = buildAvatarProfileKey(input.peer.name, input.peer.avatar);

  const existing = chats.find((c) => {
    if (c.isGroup || c.isOfficial) return false;
    if (c.id === dmId || c.mergedIds?.includes(dmId)) return true;
    if (c.peerId === input.peer.id || c.participantIds?.includes(input.peer.id)) return true;
    if (targetHandle && normalizePeerHandle(c.peerHandle) === targetHandle) return true;
    if (targetProfileKey && buildAvatarProfileKey(c.peerName, c.peerAvatar) === targetProfileKey) {
      return true;
    }
    return false;
  });

  if (existing) {
    clearChatDeletedOverride(existing.id, input.currentUserId);
    return existing;
  }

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
  const title = sanitizeSingleLineInput(input.title, 60) || 'Grupo SYNQ';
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

export function updateChatMessageStatus(
  chatId: string,
  msgId: string,
  status: 'sending' | 'sent' | 'error',
  patch?: { encrypted?: boolean; text?: string }
): void {
  const current = getChats();
  let changed = false;
  const next = current.map((c) => {
    if (c.id !== chatId) return c;
    const updatedMessages = c.messages.map((m) => {
      if (m.id !== msgId) return m;
      const nextEncrypted = patch?.encrypted !== undefined ? patch.encrypted : m.encrypted;
      const nextText = patch?.text !== undefined ? patch.text : m.text;
      if (m.status === status && m.encrypted === nextEncrypted && m.text === nextText) {
        return m;
      }
      changed = true;
      return {
        ...m,
        status,
        encrypted: nextEncrypted,
        text: nextText,
      };
    });
    return changed ? { ...c, messages: updatedMessages } : c;
  });
  if (changed) {
    writeJson(STORAGE_KEYS.CHATS, next);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('synq:chats-updated'));
    }
  }
}

export function sendChatMessage(
  chatId: string,
  senderId: string,
  senderName: string,
  text: string,
  media?: PreparedMedia
): ChatThread[] {
  clearChatDeletedOverride(chatId, senderId);
  const cleanText = sanitizeTextInput(text, 4000);
  if (!cleanText.trim() && !media) return getChats();
  const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const accounts = getAccounts();
  const chats = getChats().map((c) => {
    if (c.id !== chatId) return c;
    const isDm = !c.isGroup && !c.isOfficial && c.id !== 'thread-official';
    const peerAcct = isDm ? accounts.find((a) => a.id === c.peerId) : undefined;
    const msg: ChatMessage = {
      id: msgId,
      senderId,
      senderName,
      text: cleanText,
      media,
      encrypted: Boolean(isDm && peerAcct?.e2eePublicKey && cleanText.trim()),
      status: 'sending',
      createdAt: Date.now(),
    };
    return {
      ...c,
      unread: 0,
      messages: [...c.messages, msg],
    };
  });
  writeJson(STORAGE_KEYS.CHATS, chats);
  void cloudSendMessage(chatId, senderId, senderName, cleanText, media, msgId);
  return chats;
}

export function applyIncomingChatMessageDelta(input: {
  chatId: string;
  message: ChatMessage;
  threadMeta?: {
    isGroup?: boolean;
    isOfficial?: boolean;
    ownerId?: string;
    participantIds?: string[];
    title?: string;
    senderHandle?: string;
    senderAvatar?: string;
  };
  currentUserId?: string;
  activeOpenChatId?: string | null;
}): boolean {
  const { chatId, message, threadMeta, currentUserId, activeOpenChatId } = input;
  if (!chatId || !message?.id) return false;
  if (isChatLocallyDeleted(chatId, currentUserId, message.createdAt, threadMeta?.isOfficial)) {
    return false;
  }

  const participants = Array.isArray(threadMeta?.participantIds) ? threadMeta.participantIds : [];
  if (
    currentUserId &&
    !threadMeta?.isOfficial &&
    chatId !== 'thread-official' &&
    participants.length > 0 &&
    !participants.includes(currentUserId) &&
    threadMeta?.ownerId !== currentUserId
  ) {
    return false;
  }

  const normalizedMessage: ChatMessage = {
    ...message,
    encrypted: Boolean(message.encrypted),
    status: message.status ?? 'sent',
  };

  const accounts = getAccounts();
  const existing = getChats();
  const idx = existing.findIndex((c) => c.id === chatId);
  const fromPeer = Boolean(currentUserId && normalizedMessage.senderId !== currentUserId);
  const isCurrentlyViewing = Boolean(activeOpenChatId && activeOpenChatId === chatId);

  if (idx >= 0) {
    const target = existing[idx];
    const existingMsg = target.messages.find((m) => m.id === normalizedMessage.id);
    if (existingMsg) {
      if (existingMsg.status === 'sending') {
        const confirmed = target.messages.map((m) =>
          m.id === normalizedMessage.id
            ? { ...m, status: 'sent' as const, encrypted: existingMsg.encrypted || normalizedMessage.encrypted }
            : m
        );
        const nextChats = existing.map((c, i) => (i === idx ? { ...c, messages: confirmed } : c));
        writeJson(STORAGE_KEYS.CHATS, dedupeChatThreads(nextChats, currentUserId, accounts));
        return true;
      }
      return false;
    }
    const nextMessages = [...target.messages, normalizedMessage].sort((a, b) => a.createdAt - b.createdAt);
    const nextChats = existing.map((c, i) =>
      i === idx
        ? {
            ...c,
            unread: fromPeer && !isCurrentlyViewing ? (c.unread || 0) + 1 : c.unread,
            messages: nextMessages,
          }
        : c
    );
    writeJson(STORAGE_KEYS.CHATS, dedupeChatThreads(nextChats, currentUserId, accounts));
    return true;
  }

  // Create thread on the fly if recipient doesn't have it cached yet
  if (
    currentUserId &&
    !threadMeta?.isOfficial &&
    chatId !== 'thread-official' &&
    participants.length === 0 &&
    !chatId.includes(currentUserId)
  ) {
    return false;
  }

  const senderAcc = accounts.find((a) => a.id === message.senderId);
  const otherId = participants.find((pid) => pid !== currentUserId) || message.senderId;
  const peerAcc = !threadMeta?.isGroup ? accounts.find((a) => a.id === otherId) || senderAcc : undefined;
  const created: ChatThread = {
    id: chatId,
    isGroup: Boolean(threadMeta?.isGroup),
    isOfficial: Boolean(threadMeta?.isOfficial),
    ownerId: threadMeta?.ownerId || message.senderId,
    participantIds:
      participants.length > 0
        ? participants
        : currentUserId && currentUserId !== message.senderId
          ? [currentUserId, message.senderId].sort()
          : [message.senderId],
    peerId: threadMeta?.isGroup ? chatId : peerAcc?.id || otherId,
    peerName: threadMeta?.isGroup
      ? threadMeta?.title || 'Grupo SYNQ'
      : peerAcc?.name || message.senderName || 'Usuário SYNQ',
    peerHandle: threadMeta?.isGroup
      ? `${Math.max(1, participants.length)} membros`
      : peerAcc?.handle || threadMeta?.senderHandle || '@synq',
    peerAvatar: threadMeta?.isGroup ? undefined : peerAcc?.avatar || threadMeta?.senderAvatar,
    statusText: threadMeta?.isGroup ? 'Sala em Grupo' : 'Mensagem Direta',
    unread: fromPeer && !isCurrentlyViewing ? 1 : 0,
    messages: [normalizedMessage],
  };

  writeJson(STORAGE_KEYS.CHATS, dedupeChatThreads([...existing, created], currentUserId, accounts));
  return true;
}

export function updateChatDetails(
  chatId: string,
  patch: Partial<Pick<ChatThread, 'muted' | 'blocked' | 'customNickname' | 'disappearingMode'>>
): ChatThread[] {
  const current = getChats();
  const targetThread = current.find((c) => c.id === chatId);
  const chats = pruneDisappearingMessages(
    current.map((c) => (c.id === chatId ? { ...c, ...patch } : c))
  );
  writeJson(STORAGE_KEYS.CHATS, chats);

  const currentUserId = getCurrentUserId();
  if (currentUserId && targetThread && !targetThread.isGroup && !targetThread.isOfficial) {
    const peerId = targetThread.peerId;
    const owner = getAccounts().find((a) => a.id === currentUserId);
    if (owner && peerId) {
      if (typeof patch.blocked === 'boolean') {
        const prev = owner.settings?.blockedUserIds ?? [];
        const nextIds = patch.blocked
          ? Array.from(new Set([...prev, peerId]))
          : prev.filter((id) => id !== peerId);
        updateUserSettings(currentUserId, { blockedUserIds: nextIds });
      }
      if (typeof patch.muted === 'boolean') {
        const prev = owner.settings?.mutedUserIds ?? [];
        const nextIds = patch.muted
          ? Array.from(new Set([...prev, peerId]))
          : prev.filter((id) => id !== peerId);
        updateUserSettings(currentUserId, { mutedUserIds: nextIds });
      }
    }
  }

  void cloudPatchChat(chatId, patch);
  return chats;
}

export function deleteChatMessage(chatId: string, msgId: string, actorId: string): ChatThread[] {
  const accounts = getAccounts();
  const actor = accounts.find((a) => a.id === actorId);
  const canMod = canModerateUsers(actor);
  const current = getChats();
  let deleted = false;
  const chats = current.map((c) => {
    if (c.id !== chatId) return c;
    const target = c.messages.find((m) => m.id === msgId);
    if (!target) return c;
    const isSender = target.senderId === actorId;
    const isOwner = c.ownerId === actorId;
    if (!isSender && !isOwner && !canMod) return c;
    deleted = true;
    return {
      ...c,
      messages: c.messages.filter((m) => m.id !== msgId),
    };
  });
  if (deleted) {
    writeJson(STORAGE_KEYS.CHATS, chats);
    void cloudDeleteChatMessage(chatId, msgId);
  }
  return chats;
}

export function deleteChatThread(chatId: string): ChatThread[] {
  const userId = getCurrentUserId() ?? undefined;
  const current = getChats();
  const target = current.find((c) => c.id === chatId);
  const idsToDelete = Array.from(
    new Set([chatId, ...(Array.isArray(target?.mergedIds) ? target.mergedIds : [])])
  ).filter((id) => id && id !== 'thread-official');
  const deleteSet = new Set(idsToDelete);
  const chats = current.filter((c) => !deleteSet.has(c.id) || c.isOfficial);
  writeJson(STORAGE_KEYS.CHATS, chats);
  for (const id of idsToDelete) {
    void cloudDeleteChat(id, userId);
  }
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
    reason: sanitizeSingleLineInput(input.reason, 120) || 'Violação das diretrizes',
    contentPreview: sanitizeTextInput(input.contentPreview, 600),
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
  action: 'delete_content' | 'suspend_user' | 'dismiss',
  callerUserId?: string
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
      setAccountSuspended(target.targetUserId, true, `Denúncia: ${target.reason}`, {
        callerUserId: callerUserId || getCurrentUserId() || undefined,
      });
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
  tag: 'Announcement' | 'Update' | 'Security';
}): OfficialAnnouncement[] {
  const list = getOfficialAnnouncements();
  const created: OfficialAnnouncement = {
    id: `ann-${Date.now()}`,
    title: sanitizeSingleLineInput(input.title, 120),
    body: sanitizeTextInput(input.body, 2000),
    tag: input.tag,
    createdAt: Date.now(),
  };
  const next = [created, ...list];
  writeJson(STORAGE_KEYS.OFFICIAL_ANNOUNCEMENTS, next);
  void cloudPublishAnnouncement({
    id: created.id,
    title: created.title,
    body: created.body,
    tag: created.tag,
  });
  return next;
}

export function getCommunityRequests(): CommunityRequest[] {
  return readJson<CommunityRequest[]>(STORAGE_KEYS.REQUESTS, []);
}

export function createCommunityRequest(input: {
  title: string;
  category: 'Recurso' | 'Comunidade' | 'Design';
  note: string;
  user: AuthUser;
}): CommunityRequest[] {
  const list = getCommunityRequests();
  const created: CommunityRequest = {
    id: `req-${Date.now()}`,
    title: sanitizeSingleLineInput(input.title, 120),
    category: input.category,
    note: sanitizeTextInput(input.note, 400),
    authorId: input.user.id,
    authorHandle: input.user.handle,
    upvoterIds: [input.user.id],
    status: 'Pending',
    createdAt: Date.now(),
  };
  const next = [created, ...list];
  writeJson(STORAGE_KEYS.REQUESTS, next);
  void cloudCreateRequest({
    id: created.id,
    title: created.title,
    category: created.category,
    note: created.note,
    authorId: created.authorId,
    authorHandle: created.authorHandle,
    upvoterIds: created.upvoterIds,
  });
  return next;
}

export function toggleUpvoteRequest(requestId: string, userId: string): CommunityRequest[] {
  let updatedUpvoters: string[] | undefined;
  const next = getCommunityRequests().map((r) => {
    if (r.id !== requestId) return r;
    const voted = r.upvoterIds.includes(userId);
    const upvoterIds = voted
      ? r.upvoterIds.filter((id) => id !== userId)
      : [...r.upvoterIds, userId];
    updatedUpvoters = upvoterIds;
    return {
      ...r,
      upvoterIds,
    };
  });
  writeJson(STORAGE_KEYS.REQUESTS, next);
  void cloudUpvoteRequest(requestId, updatedUpvoters);
  return next;
}

export function updateCommunityRequestStatus(
  requestId: string,
  status: CommunityRequest['status']
): CommunityRequest[] {
  const prevRequests = getCommunityRequests();
  const targetReq = prevRequests.find((r) => r.id === requestId);
  const next = prevRequests.map((r) =>
    r.id === requestId ? { ...r, status } : r
  );
  writeJson(STORAGE_KEYS.REQUESTS, next);
  void cloudAdminAction('update_request_status', { requestId, status });
  if (targetReq?.authorId) {
    addNotification({
      recipientId: targetReq.authorId,
      actorId: OFFICIAL_CHANNEL_ID,
      category: 'system',
      actorHandle: OFFICIAL_HANDLE,
      actorName: `${getBrandName()} Official`,
      text: `marcou seu pedido ("${targetReq.title}") como ${status}`,
    });
  }
  return next;
}

// Notifications (strictly scoped to intended recipient)
export function getNotifications(userId?: string): NotificationItem[] {
  const all = readJson<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, []);
  if (!userId) return [];
  return all.filter((n) => n.recipientId === userId && n.actorId !== userId);
}

export function addNotification(
  input: Omit<NotificationItem, 'id' | 'createdAt' | 'read'>
): void {
  if (!input.recipientId) return;
  if (input.actorId && input.actorId === input.recipientId) return;
  const list = readJson<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, []);
  const created: NotificationItem = {
    ...input,
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    createdAt: Date.now(),
    read: false,
  };
  writeJson(STORAGE_KEYS.NOTIFICATIONS, [created, ...list].slice(0, 60));
  void cloudAddNotification(created);
}

export function markAllNotificationsRead(userId?: string): NotificationItem[] {
  const all = readJson<NotificationItem[]>(STORAGE_KEYS.NOTIFICATIONS, []);
  const next = all.map((n) => (!userId || n.recipientId === userId ? { ...n, read: true } : n));
  writeJson(STORAGE_KEYS.NOTIFICATIONS, next);
  void cloudMarkNotificationsRead();
  return userId ? next.filter((n) => n.recipientId === userId && n.actorId !== userId) : next;
}

// Login Activity
export function getLoginActivity(): LoginActivityEntry[] {
  return readJson<LoginActivityEntry[]>(STORAGE_KEYS.LOGIN_ACTIVITY, []);
}

export function recordLoginActivity(input: {
  userId: string;
  handle: string;
  method: 'Account' | 'Official Switch';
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

  // Freeze offending uploader account immediately (never founder)
  const uploaderAcct = getAccounts().find((a) => a.id === input.uploader.uid);
  if (input.freezeUploader !== false && !isFounderUser(uploaderAcct)) {
    setAccountSuspended(
      input.uploader.uid,
      true,
      `CRITICAL_CSAM — Bloqueio de emergência IA Sentinela (Dossiê ${alert.id})`
    );
  }
  void cloudSentinelaShutdown(alert as unknown as Record<string, unknown>);

  return alert;
}

export function banSentinelaActors(callerUserId: string, alertId: string): SentinelaAlert[] {
  const accounts = getAccounts();
  const caller = accounts.find((a) => a.id === callerUserId);
  if (!canModerateUsers(caller)) return getSentinelaAlerts();

  const alerts = getSentinelaAlerts();
  const target = alerts.find((a) => a.id === alertId);
  if (target) {
    const uploaderAcct = accounts.find((a) => a.id === target.uploader.uid);
    if (!isFounderUser(uploaderAcct)) {
      setAccountSuspended(
        target.uploader.uid,
        true,
        `Banimento Permanente — IA Sentinela (${target.code} · ${target.id})`,
        { callerUserId }
      );
    }
    const ownerAcct = accounts.find((a) => a.id === target.roomOwner.uid);
    if (!isFounderUser(ownerAcct)) {
      setAccountSuspended(
        target.roomOwner.uid,
        true,
        `Banimento por Responsabilidade da Sala — IA Sentinela (${target.code} · ${target.id})`,
        { callerUserId }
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
  options?: { stripExif?: boolean; dataSaver?: boolean; maxWidth?: number; quality?: number }
): Promise<PreparedMedia> {
  const activeSettings = getCurrentUser()?.settings;
  const stripExif = options?.stripExif ?? activeSettings?.stripExifOnUpload !== false;
  const dataSaver = options?.dataSaver ?? Boolean(activeSettings?.dataSaverMode);

  return new Promise((resolve, reject) => {
    const isVideo = file.type.startsWith('video/');
    const isGif = file.type === 'image/gif' || file.name.toLowerCase().endsWith('.gif');
    const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

    if (!isVideo && (isGif || isSvg) && file.size > 2.5 * 1024 * 1024) {
      reject(new Error('O GIF/SVG excede 2,5 MB. Escolha um arquivo menor para salvar no perfil.'));
      return;
    }
    if (!isVideo && !isGif && !isSvg && file.size > 15 * 1024 * 1024) {
      reject(new Error('A imagem excede o limite de 15 MB.'));
      return;
    }

    if (isVideo) {
      if (file.size > 48 * 1024 * 1024) {
        reject(new Error('O vídeo excede 48 MB. Escolha um vídeo menor ou recorte até 30 segundos.'));
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const vidEl = document.createElement('video');
      vidEl.muted = true;
      vidEl.playsInline = true;
      vidEl.preload = 'auto';
      vidEl.src = objectUrl;

      const readRawVideoDataUrl = (onDone: (res: PreparedMedia) => void, posterUrl?: string) => {
        const reader = new FileReader();
        reader.onload = () => {
          URL.revokeObjectURL(objectUrl);
          onDone({
            kind: 'video',
            dataUrl: String(reader.result),
            posterUrl,
            mimeType: file.type || 'video/mp4',
            name: file.name,
          });
        };
        reader.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Falha ao ler o arquivo de vídeo.'));
        };
        reader.readAsDataURL(file);
      };

      const finishWithPoster = async () => {
        let posterUrl: string | undefined;
        try {
          if (vidEl.videoWidth > 0 && vidEl.videoHeight > 0) {
            const pW = Math.min(480, vidEl.videoWidth);
            const pH = Math.max(1, Math.round((vidEl.videoHeight / vidEl.videoWidth) * pW));
            const pCanvas = document.createElement('canvas');
            pCanvas.width = pW;
            pCanvas.height = pH;
            const pCtx = pCanvas.getContext('2d');
            if (pCtx) {
              pCtx.drawImage(vidEl, 0, 0, pW, pH);
              posterUrl = pCanvas.toDataURL('image/jpeg', 0.72);
            }
          }
        } catch {
          posterUrl = undefined;
        }

        // Small videos (<= 2.5MB) fit cleanly inside localStorage + cloud payload as-is
        if (file.size <= 2.5 * 1024 * 1024) {
          readRawVideoDataUrl(resolve, posterUrl);
          return;
        }

        // Larger smartphone videos: transcode cleanly to compact portable WebM/MP4 (~750kbps)
        const canCapture =
          typeof MediaRecorder !== 'undefined' &&
          (typeof (vidEl as unknown as { captureStream?: () => MediaStream }).captureStream === 'function' ||
            typeof HTMLCanvasElement.prototype.captureStream === 'function');

        if (canCapture && vidEl.videoWidth > 0 && vidEl.duration > 0) {
          try {
            const maxDim = 720;
            const scale = Math.min(1, maxDim / Math.max(vidEl.videoWidth, vidEl.videoHeight));
            const outW = Math.max(2, Math.round((vidEl.videoWidth * scale) / 2) * 2);
            const outH = Math.max(2, Math.round((vidEl.videoHeight * scale) / 2) * 2);
            const c = document.createElement('canvas');
            c.width = outW;
            c.height = outH;
            const ctx = c.getContext('2d');
            if (ctx) {
              const canvasStream = c.captureStream(24);
              const vidCapture = (vidEl as unknown as { captureStream?: () => MediaStream }).captureStream?.();
              const audioTrack = vidCapture?.getAudioTracks?.()[0];
              if (audioTrack) canvasStream.addTrack(audioTrack);

              const recMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
                ? 'video/webm;codecs=vp8,opus'
                : MediaRecorder.isTypeSupported('video/webm')
                  ? 'video/webm'
                  : '';
              const rec = new MediaRecorder(canvasStream, {
                ...(recMime ? { mimeType: recMime } : {}),
                videoBitsPerSecond: 720_000,
              });
              const chunks: Blob[] = [];
              rec.ondataavailable = (ev) => {
                if (ev.data.size > 0) chunks.push(ev.data);
              };
              const compressedUrl = await new Promise<string>((resCompress, rejCompress) => {
                let raf = 0;
                const drawLoop = () => {
                  if (vidEl.ended || vidEl.paused) return;
                  ctx.drawImage(vidEl, 0, 0, outW, outH);
                  raf = requestAnimationFrame(drawLoop);
                };
                rec.onstop = () => {
                  cancelAnimationFrame(raf);
                  const outBlob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
                  if (outBlob.size === 0 || outBlob.size > 3.6 * 1024 * 1024) {
                    rejCompress(new Error('compressed_too_large'));
                    return;
                  }
                  const fr = new FileReader();
                  fr.onload = () => resCompress(String(fr.result));
                  fr.onerror = () => rejCompress(new Error('read_failed'));
                  fr.readAsDataURL(outBlob);
                };
                vidEl.currentTime = 0;
                vidEl.muted = true;
                rec.start(250);
                void vidEl.play().then(() => {
                  drawLoop();
                  const maxMs = Math.min(26_000, Math.max(1500, vidEl.duration * 1000 + 250));
                  window.setTimeout(() => {
                    try {
                      vidEl.pause();
                      if (rec.state !== 'inactive') rec.stop();
                    } catch {
                      // ignore
                    }
                  }, maxMs);
                }).catch(() => rejCompress(new Error('play_failed')));
                vidEl.onended = () => {
                  if (rec.state !== 'inactive') rec.stop();
                };
              });

              URL.revokeObjectURL(objectUrl);
              resolve({
                kind: 'video',
                dataUrl: compressedUrl,
                posterUrl,
                mimeType: 'video/webm',
                name: file.name.replace(/\.[^.]+$/, '.webm'),
              });
              return;
            }
          } catch {
            // Fall through safely to direct read up to 4.5MB
          }
        }

        if (file.size <= 4.5 * 1024 * 1024) {
          readRawVideoDataUrl(resolve, posterUrl);
          return;
        }
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Não foi possível comprimir este vídeo abaixo de 4 MB neste navegador. Tente um vídeo mais curto (até 25s).'));
      };

      vidEl.onloadeddata = () => {
        void finishWithPoster();
      };
      vidEl.onerror = () => {
        if (file.size <= 4.2 * 1024 * 1024) {
          readRawVideoDataUrl(resolve);
        } else {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Formato de vídeo não suportado para compressão neste navegador. Tente MP4/WebM menor que 4 MB.'));
        }
      };
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo.'));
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
        const maxDim = options?.maxWidth ?? (dataSaver ? 800 : 1280);
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ kind: 'image', dataUrl: rawUrl, mimeType: file.type, name: file.name, exifStripped: false });
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let keepPng = false;
        if (file.type === 'image/png') {
          try {
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            for (let i = 3; i < pixels.length; i += 16) {
              if (pixels[i] < 250) {
                keepPng = true;
                break;
              }
            }
          } catch {
            keepPng = false;
          }
        }

        const outMime = keepPng ? 'image/png' : 'image/jpeg';
        const jpegQuality = options?.quality ?? (dataSaver ? 0.72 : 0.85);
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
