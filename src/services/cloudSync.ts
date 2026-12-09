import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  buildNewUser,
  DEFAULT_CONNECTIONS,
  EMPTY_SPOTIFY_ACTIVITY,
  hydrateFromCloudPayload,
  isFounderEmail,
  isFounderUser,
  reconcileFollowSymmetry,
  resolveBadgeTier,
  updateChatMessageStatus,
  type AuthUser,
  type ChatMessage,
  type ChatNote,
  type ChatThread,
  type CommunityRequest,
  type MusicTrack,
  type NotificationItem,
  type OfficialAnnouncement,
  type Post,
  type PostComment,
  type PreparedMedia,
  type ProfileHighlight,
  type ReportEntry,
  type SentinelaAlert,
  type SpotifyActivity,
  type StatusBubble,
  type StoryItem,
  type UserConnection,
  type UserSettings,
  type VerificationTier,
  type WatchPartyState,
} from '@/store';
import {
  decryptMessageText,
  encryptMessageText,
  ensureUserE2eeKeyPair,
  isE2eeCiphertext,
} from '@/utils/e2ee';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let inMemoryToken: string | null = null;
let inMemorySupabaseToken: string | null = null;
let socketInstance: WebSocket | null = null;
let reconnectTimer: number | null = null;
let supabaseSchemaReady: boolean | null = null;
let lastSchemaProbeAt = 0;
let schemaProbePromise: Promise<boolean> | null = null;
const removingCloudChannels = new WeakSet<RealtimeChannel>();

function safeRemoveCloudChannel(ch: RealtimeChannel | null | undefined): Promise<void> {
  const client = supabase;
  if (!client || !ch || removingCloudChannels.has(ch)) return Promise.resolve();
  removingCloudChannels.add(ch);
  return Promise.resolve()
    .then(async () => {
      await client.removeChannel(ch).catch(() => undefined);
      try {
        (ch as unknown as { teardown?: () => void }).teardown?.();
      } catch {
        // ignore
      }
    })
    .then(() => undefined)
    .catch(() => undefined);
}
export type CloudDeltaEvent =
  | {
      type: 'chat_message_delta';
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
    }
  | {
      type: 'profile_badge_delta';
      userId: string;
      badgeTier: VerificationTier;
    };
const syncListeners = new Set<(scope: string) => void>();
const deltaListeners = new Set<(delta: CloudDeltaEvent) => void>();
const watchPartyListeners = new Map<string, Set<(state: WatchPartyState) => void>>();

let activeBootstrapPromise: Promise<CloudBootstrapPayload | null> | null = null;
let bootstrapNeedsRerun = false;
let activeChatSyncPromise: Promise<boolean> | null = null;
let activeProfileSyncPromise: Promise<boolean> | null = null;

const postCreationPromises = new Map<string, Promise<void>>();
const pendingPosts = new Map<string, Post>();
const pendingDeletedPostIds = new Set<string>();
const pendingLikes = new Map<string, Map<string, boolean>>();
const pendingComments = new Map<string, PostComment[]>();
const pendingDeletedCommentIds = new Set<string>();
const pendingCommentLikes = new Map<
  string,
  { postId: string; commentId: string; userId: string; liked: boolean; likes: number; likedByIds: string[] }
>();
const pendingFollows = new Map<string, { actorId: string; targetId: string; following: boolean }>();
const chatCreationPromises = new Map<string, Promise<void>>();
const pendingChats = new Map<string, ChatThread>();
const pendingMessages = new Map<string, ChatMessage[]>();
const pendingDeletedChatIds = new Set<string>();
const pendingDeletedMessageIds = new Set<string>();
const pendingHighlights = new Map<string, ProfileHighlight>();
const pendingDeletedHighlightIds = new Set<string>();
const DELETED_MESSAGES_KEY = 'synq_v4_deleted_messages';
const DELETED_HIGHLIGHTS_KEY = 'synq_v4_deleted_highlights';
const badgeMutationKey = 'synq_v4_badge_overrides';
const modMutationKey = 'synq_v4_mod_overrides';
const deletedAccountsKey = 'synq_v4_deleted_accounts';
const deviceVaultKey = 'synq_v4_device_vault';
const MAX_OVERRIDE_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface DeviceVaultEntry {
  userId: string;
  name: string;
  handle: string;
  email: string;
  avatar?: string;
  badgeTier: VerificationTier;
  verified: boolean;
  isFounder?: boolean;
  role: AuthUser['role'];
  accessToken?: string;
  refreshToken?: string;
  expressToken?: string;
  updatedAt: number;
}

type StoredBadgeOverride = {
  badgeTier?: VerificationTier;
  role?: AuthUser['role'];
  savedAt: number;
};

type StoredModOverride = {
  suspended?: boolean;
  banned?: boolean;
  suspendedReason?: string;
  warningMessage?: string;
  warningAt?: number;
  savedAt: number;
};

function isLegacyGhostProfileRecord(acc: Partial<AuthUser> | null | undefined): boolean {
  if (!acc || acc.isOfficial || acc.isFounder) return false;
  const email = String(acc.email || '').trim().toLowerCase();
  const handle = String(acc.handle || '').trim().toLowerCase();
  const name = String(acc.name || '').trim();
  if (handle.startsWith('@ghost_')) return true;
  if (typeof acc.id === 'string' && acc.id.startsWith('ghost-')) return true;
  if (!email.includes('@') && /^fantasma\s/i.test(name)) return true;
  if (email.includes('@')) return false;
  return Boolean(acc.isGhost);
}

function readBadgeOverrides(): Record<string, StoredBadgeOverride> {
  try {
    const raw = localStorage.getItem(badgeMutationKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredBadgeOverride>) : {};
  } catch {
    return {};
  }
}

function writeBadgeOverrides(map: Record<string, StoredBadgeOverride>): void {
  try {
    localStorage.setItem(badgeMutationKey, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function setBadgeOverride(userId: string, patch: { badgeTier?: VerificationTier; role?: AuthUser['role'] }): void {
  const map = readBadgeOverrides();
  map[userId] = {
    ...map[userId],
    ...patch,
    savedAt: Date.now(),
  };
  writeBadgeOverrides(map);
}

function readModOverrides(): Record<string, StoredModOverride> {
  try {
    const raw = localStorage.getItem(modMutationKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredModOverride>) : {};
  } catch {
    return {};
  }
}

function writeModOverrides(map: Record<string, StoredModOverride>): void {
  try {
    localStorage.setItem(modMutationKey, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function setModOverride(userId: string, patch: Omit<StoredModOverride, 'savedAt'>): void {
  const map = readModOverrides();
  map[userId] = {
    ...map[userId],
    ...patch,
    savedAt: Date.now(),
  };
  writeModOverrides(map);
}

function readDeletedAccountIds(): Set<string> {
  try {
    const raw = localStorage.getItem(deletedAccountsKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((x): x is string => typeof x === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function addDeletedAccountId(userId: string): void {
  try {
    const set = readDeletedAccountIds();
    set.add(userId);
    localStorage.setItem(deletedAccountsKey, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // ignore
  }
}

export function getDeviceVaultAccounts(): DeviceVaultEntry[] {
  try {
    const raw = localStorage.getItem(deviceVaultKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deleted = readDeletedAccountIds();
    return parsed
      .filter(
        (e): e is DeviceVaultEntry =>
          Boolean(
            e &&
              typeof e.userId === 'string' &&
              !deleted.has(e.userId) &&
              !e.userId.startsWith('ghost-') &&
              !String(e.handle || '').toLowerCase().startsWith('@ghost_')
          )
      )
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

function writeDeviceVault(entries: DeviceVaultEntry[]): void {
  try {
    localStorage.setItem(deviceVaultKey, JSON.stringify(entries.slice(0, 10)));
  } catch {
    // ignore
  }
}

export function upsertDeviceVaultEntry(
  user: AuthUser,
  tokens?: { accessToken?: string; refreshToken?: string; expressToken?: string }
): void {
  if (!user || user.isOfficial || isLegacyGhostProfileRecord(user)) return;
  const list = getDeviceVaultAccounts();
  const prev = list.find((e) => e.userId === user.id);
  const entry: DeviceVaultEntry = {
    userId: user.id,
    name: user.name,
    handle: user.handle,
    email: user.email || prev?.email || '',
    avatar: user.avatar || prev?.avatar,
    badgeTier: resolveBadgeTier(user),
    verified: Boolean(user.verified || resolveBadgeTier(user) !== 'none'),
    isFounder: Boolean(user.isFounder),
    role: user.role,
    accessToken: tokens?.accessToken ?? prev?.accessToken,
    refreshToken: tokens?.refreshToken ?? prev?.refreshToken,
    expressToken: tokens?.expressToken ?? prev?.expressToken,
    updatedAt: Date.now(),
  };
  writeDeviceVault([entry, ...list.filter((e) => e.userId !== user.id)]);
}

export function removeDeviceVaultAccount(userId: string): void {
  writeDeviceVault(getDeviceVaultAccounts().filter((e) => e.userId !== userId));
}

function clearDeviceVaultTokens(userId: string): void {
  const next = getDeviceVaultAccounts().map((e) =>
    e.userId === userId
      ? { ...e, accessToken: undefined, refreshToken: undefined, expressToken: undefined }
      : e
  );
  writeDeviceVault(next);
}

const accountDeletedListeners = new Set<(reason?: string) => void>();

export function onAccountDeletedByAdmin(cb: (reason?: string) => void): () => void {
  accountDeletedListeners.add(cb);
  return () => {
    accountDeletedListeners.delete(cb);
  };
}

const WATCH_PARTY_CLIENT_ID = `wp-client-${Math.random().toString(36).slice(2, 10)}`;
const activeWatchPartyChannels = new Map<string, ReturnType<NonNullable<typeof supabase>['channel']>>();
const pendingWatchPartyBroadcasts = new Map<string, WatchPartyState>();
let activeChatLiveChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
let activeGlobalSyncChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
const peerPublicKeyMemoryCache = new Map<string, string>();

function getActiveLocalUserId(): string {
  try {
    return localStorage.getItem('synq_v4_current_user_id') || '';
  } catch {
    return '';
  }
}

async function resolveActiveUserId(): Promise<string> {
  const localId = getActiveLocalUserId();
  if (localId) return localId;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      return data?.session?.user?.id || '';
    } catch {
      return '';
    }
  }
  return '';
}

function resolvePeerIdForDmChat(
  chatId: string,
  myUserId: string,
  senderId: string,
  participantIds?: string[]
): string | undefined {
  if (senderId && myUserId && senderId !== myUserId) {
    return senderId;
  }
  if (Array.isArray(participantIds) && participantIds.length > 0) {
    const other = participantIds.find((id) => id && id !== myUserId);
    if (other) return other;
  }
  const localChat = readLocalChatsCache().find((c) => c.id === chatId);
  if (localChat && !localChat.isGroup && !localChat.isOfficial && localChat.peerId) {
    return localChat.peerId;
  }
  if (chatId.startsWith('dm-') && chatId.length === 76) {
    const u1 = chatId.slice(3, 39);
    const u2 = chatId.slice(40, 76);
    if (UUID_RE.test(u1) && UUID_RE.test(u2)) {
      return u1 === myUserId ? u2 : u1;
    }
  }
  return undefined;
}

async function resolvePeerE2eePublicKey(
  peerId: string | undefined,
  accountsMap?: Map<string, AuthUser>
): Promise<string | undefined> {
  if (!peerId) return undefined;
  const fromMap = accountsMap?.get(peerId)?.e2eePublicKey;
  if (fromMap) {
    peerPublicKeyMemoryCache.set(peerId, fromMap);
    return fromMap;
  }
  const fromMem = peerPublicKeyMemoryCache.get(peerId);
  if (fromMem) return fromMem;

  const fromLocal = readLocalAccountsCache().find((a) => a.id === peerId)?.e2eePublicKey;
  if (fromLocal) {
    peerPublicKeyMemoryCache.set(peerId, fromLocal);
    return fromLocal;
  }

  if (isSupabaseConfigured && supabase && UUID_RE.test(peerId) && (await isSupabaseSchemaReady())) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('e2ee_public_key')
        .eq('id', peerId)
        .maybeSingle();
      if (!error && data && typeof (data as { e2ee_public_key?: unknown }).e2ee_public_key === 'string') {
        const pub = (data as { e2ee_public_key: string }).e2ee_public_key;
        if (pub) {
          peerPublicKeyMemoryCache.set(peerId, pub);
          return pub;
        }
      }
    } catch {
      // ignore if column does not exist yet
    }
  }
  return undefined;
}

async function decryptCloudChatMessage(
  myUserId: string,
  chatId: string,
  senderId: string,
  rawText: string,
  participantIds?: string[],
  accountsMap?: Map<string, AuthUser>,
  isGroupOrOfficial?: boolean
): Promise<{ text: string; encrypted: boolean }> {
  if (!isE2eeCiphertext(rawText)) {
    return { text: rawText, encrypted: false };
  }
  if (isGroupOrOfficial || !myUserId) {
    return { text: '🔒 Mensagem protegida por criptografia E2EE', encrypted: true };
  }
  await ensureUserE2eeKeyPair(myUserId);
  const peerId = resolvePeerIdForDmChat(chatId, myUserId, senderId, participantIds);
  const peerPub = await resolvePeerE2eePublicKey(peerId, accountsMap);
  const dec = await decryptMessageText(myUserId, peerPub, rawText);
  return { text: dec.text, encrypted: dec.encrypted };
}

export async function syncOwnE2eePublicKey(userId: string): Promise<string | null> {
  if (!userId) return null;
  const kp = await ensureUserE2eeKeyPair(userId);
  if (!kp?.publicKey) return null;

  peerPublicKeyMemoryCache.set(userId, kp.publicKey);
  try {
    const accounts = readLocalAccountsCache();
    const existing = accounts.find((a) => a.id === userId);
    if (existing && existing.e2eePublicKey !== kp.publicKey) {
      const next = accounts.map((a) =>
        a.id === userId ? { ...a, e2eePublicKey: kp.publicKey } : a
      );
      localStorage.setItem('synq_v4_accounts', JSON.stringify(next));
    }
  } catch {
    // ignore
  }

  if (isSupabaseConfigured && supabase && UUID_RE.test(userId) && (await isSupabaseSchemaReady())) {
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ e2ee_public_key: kp.publicKey })
        .eq('id', userId);
      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        return kp.publicKey;
      }
    } catch {
      // ignore if column not yet created
    }
  }
  return kp.publicKey;
}

export function makeDmChatId(userA: string, userB: string): string {
  const sorted = [userA, userB].sort();
  return `dm-${sorted[0]}-${sorted[1]}`;
}

const LIKE_OVERRIDES_KEY = 'synq_v4_local_like_overrides';
const COMMENT_OVERRIDES_KEY = 'synq_v4_local_comment_overrides';
const DELETED_COMMENTS_KEY = 'synq_v4_deleted_comments';
const COMMENT_LIKE_OVERRIDES_KEY = 'synq_v4_local_comment_like_overrides';
const DELETED_CHATS_KEY = 'synq_v4_deleted_chats';

function readLikeOverrides(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(LIKE_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function writeLikeOverrides(map: Record<string, boolean>): void {
  try {
    localStorage.setItem(LIKE_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function setLikeOverride(postId: string, userId: string, liked: boolean): void {
  const map = readLikeOverrides();
  map[`${postId}::${userId}`] = liked;
  writeLikeOverrides(map);
}

function clearLikeOverride(postId: string, userId: string, expectedLiked?: boolean): void {
  const map = readLikeOverrides();
  const key = `${postId}::${userId}`;
  if (!(key in map)) return;
  if (expectedLiked !== undefined && map[key] !== expectedLiked) return;
  delete map[key];
  writeLikeOverrides(map);
}

type StoredCommentOverride = { postId: string; comment: PostComment };

function readCommentOverrides(): Record<string, StoredCommentOverride> {
  try {
    const raw = localStorage.getItem(COMMENT_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, StoredCommentOverride>)
      : {};
  } catch {
    return {};
  }
}

function writeCommentOverrides(map: Record<string, StoredCommentOverride>): void {
  try {
    localStorage.setItem(COMMENT_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function setCommentOverride(postId: string, comment: PostComment): void {
  const map = readCommentOverrides();
  map[comment.id] = { postId, comment };
  writeCommentOverrides(map);
}

function clearCommentOverride(commentId: string): void {
  const map = readCommentOverrides();
  if (!(commentId in map)) return;
  delete map[commentId];
  writeCommentOverrides(map);
}

function readDeletedCommentIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_COMMENTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function addDeletedCommentId(commentId: string): void {
  try {
    const set = readDeletedCommentIds();
    set.add(commentId);
    localStorage.setItem(DELETED_COMMENTS_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // ignore
  }
}

function readDeletedMessageIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_MESSAGES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function addDeletedMessageId(msgId: string): void {
  pendingDeletedMessageIds.add(msgId);
  try {
    const set = readDeletedMessageIds();
    set.add(msgId);
    localStorage.setItem(DELETED_MESSAGES_KEY, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // ignore
  }
}

type StoredCommentLikeOverride = {
  postId: string;
  commentId: string;
  userId: string;
  liked: boolean;
};

function readCommentLikeOverrides(): Record<string, StoredCommentLikeOverride> {
  try {
    const raw = localStorage.getItem(COMMENT_LIKE_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, StoredCommentLikeOverride>)
      : {};
  } catch {
    return {};
  }
}

function writeCommentLikeOverrides(map: Record<string, StoredCommentLikeOverride>): void {
  try {
    localStorage.setItem(COMMENT_LIKE_OVERRIDES_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function setCommentLikeOverride(entry: StoredCommentLikeOverride): void {
  const map = readCommentLikeOverrides();
  map[`${entry.postId}::${entry.commentId}::${entry.userId}`] = entry;
  writeCommentLikeOverrides(map);
}

function clearCommentLikeOverride(postId: string, commentId: string, userId: string, expectedLiked?: boolean): void {
  const map = readCommentLikeOverrides();
  const key = `${postId}::${commentId}::${userId}`;
  if (!(key in map)) return;
  if (expectedLiked !== undefined && map[key].liked !== expectedLiked) return;
  delete map[key];
  writeCommentLikeOverrides(map);
}

function readDeletedChatsMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DELETED_CHATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeDeletedChatsMap(map: Record<string, number>): void {
  try {
    const entries = Object.entries(map).slice(-200);
    localStorage.setItem(DELETED_CHATS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore
  }
}

function setChatDeletedOverride(chatId: string, userId?: string, deletedAt = Date.now()): void {
  const map = readDeletedChatsMap();
  if (userId) {
    map[`${userId}::${chatId}`] = deletedAt;
  } else {
    map[`_::${chatId}`] = deletedAt;
  }
  writeDeletedChatsMap(map);
}

export function clearChatDeletedOverride(chatId: string, userId?: string): void {
  pendingDeletedChatIds.delete(chatId);
  const map = readDeletedChatsMap();
  let changed = false;
  if (userId && `${userId}::${chatId}` in map) {
    delete map[`${userId}::${chatId}`];
    changed = true;
  }
  if (`_::${chatId}` in map) {
    delete map[`_::${chatId}`];
    changed = true;
  }
  if (changed) writeDeletedChatsMap(map);
}

function getChatDeletedTimestamp(chatId: string, userId?: string): number | null {
  const map = readDeletedChatsMap();
  const userTs = userId ? map[`${userId}::${chatId}`] : undefined;
  const globalTs = map[`_::${chatId}`];
  if (typeof userTs === 'number' && typeof globalTs === 'number') {
    return Math.max(userTs, globalTs);
  }
  if (typeof userTs === 'number') return userTs;
  if (typeof globalTs === 'number') return globalTs;
  return null;
}

export function isChatLocallyDeleted(
  chatId: string,
  userId: string | undefined,
  latestMessageAt: number,
  isOfficial?: boolean
): boolean {
  if (isOfficial || chatId === 'thread-official') return false;
  if (pendingDeletedChatIds.has(chatId)) return true;
  const deletedAt = getChatDeletedTimestamp(chatId, userId);
  if (!deletedAt) return false;
  if (latestMessageAt > deletedAt) {
    clearChatDeletedOverride(chatId, userId);
    return false;
  }
  return true;
}

function readLocalPostsCache(): Post[] {
  try {
    const raw = localStorage.getItem('synq_v4_posts');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Post[]) : [];
  } catch {
    return [];
  }
}

function readLocalAccountsCache(): AuthUser[] {
  try {
    const raw = localStorage.getItem('synq_v4_accounts');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuthUser[]) : [];
  } catch {
    return [];
  }
}

function readLocalChatsCache(): ChatThread[] {
  try {
    const raw = localStorage.getItem('synq_v4_chats');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatThread[]) : [];
  } catch {
    return [];
  }
}

function readDeletedHighlightIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_HIGHLIGHTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function addDeletedHighlightId(highlightId: string): void {
  pendingDeletedHighlightIds.add(highlightId);
  try {
    const set = readDeletedHighlightIds();
    set.add(highlightId);
    localStorage.setItem(DELETED_HIGHLIGHTS_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // ignore
  }
}

function readLocalHighlightsCache(): ProfileHighlight[] {
  try {
    const raw = localStorage.getItem('synq_v4_highlights');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProfileHighlight[]) : [];
  } catch {
    return [];
  }
}

function mergeSupabaseAndBridgedUser(profileUser: AuthUser, bridged: AuthUser | null): AuthUser {
  if (!bridged) return profileUser;
  const followersList = Array.from(
    new Set([...(profileUser.followersList || []), ...(bridged.followersList || [])])
  );
  const followingList =
    profileUser.followingList.length > 0
      ? Array.from(new Set(profileUser.followingList))
      : Array.from(new Set(bridged.followingList || []));
  const resolvedId = UUID_RE.test(profileUser.id) ? profileUser.id : bridged.id;
  return {
    ...bridged,
    ...profileUser,
    id: resolvedId,
    avatar: profileUser.avatar || bridged.avatar,
    banner:
      profileUser.banner && profileUser.banner.length > 0
        ? profileUser.banner
        : (bridged.banner || ''),
    bio: profileUser.bio || bridged.bio || '',
    link: profileUser.link || bridged.link || '',
    followersList,
    followingList,
    connections:
      profileUser.connections?.some((c) => c.connected)
        ? profileUser.connections
        : bridged.connections?.some((c) => c.connected)
          ? bridged.connections
          : profileUser.connections,
    badges: profileUser.badges?.length ? profileUser.badges : bridged.badges,
    isGhost: false,
    role: profileUser.role,
    badgeTier: profileUser.badgeTier,
    verified: profileUser.verified,
  };
}

export class CloudAuthError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'CloudAuthError';
    this.code = code;
  }
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setSupabaseAuthToken(token: string | null): void {
  inMemorySupabaseToken = token;
}

export function getSupabaseAuthToken(): string | null {
  return inMemorySupabaseToken;
}

export function resetSupabaseSchemaProbe(): void {
  supabaseSchemaReady = null;
  lastSchemaProbeAt = 0;
}

async function isSupabaseSchemaReady(): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  if (supabaseSchemaReady === true) return true;
  if (supabaseSchemaReady === false && Date.now() - lastSchemaProbeAt < 60_000) {
    return false;
  }
  if (schemaProbePromise) return schemaProbePromise;

  schemaProbePromise = (async () => {
    try {
      const { error, status } = await supabase
        .from('profiles')
        .select('id', { head: true, count: 'exact' })
        .limit(1);
      lastSchemaProbeAt = Date.now();
      if (error) {
        const code = String(error.code || '');
        if (code === 'PGRST205' || code === '42P01' || status === 404) {
          supabaseSchemaReady = false;
          return false;
        }
      }
      supabaseSchemaReady = true;
      return true;
    } catch {
      lastSchemaProbeAt = Date.now();
      supabaseSchemaReady = false;
      return false;
    } finally {
      schemaProbePromise = null;
    }
  })();

  return schemaProbePromise;
}

function translateSupabaseAuthError(message: string): { text: string; code?: string } {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return {
      text: 'E-mail ou senha incorretos. Se ainda não criou sua conta na nuvem, use a aba Criar Conta ou clique em "Esqueceu a senha?".',
      code: 'INVALID_CREDENTIALS',
    };
  }
  if (lower.includes('email not confirmed')) {
    return {
      text: 'Confirme seu e-mail para entrar (ou desative "Confirm email" no painel Auth do Supabase).',
      code: 'EMAIL_NOT_CONFIRMED',
    };
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return {
      text: 'Este e-mail já está cadastrado. Use "Entrar" ou clique em "Esqueceu a senha?" para recuperar sua senha.',
      code: 'EMAIL_EXISTS',
    };
  }
  if (lower.includes('password should be at least')) {
    return { text: 'A senha deve ter pelo menos 6 caracteres.', code: 'WEAK_PASSWORD' };
  }
  if (lower.includes('new password should be different')) {
    return { text: 'A nova senha precisa ser diferente da senha atual.', code: 'SAME_PASSWORD' };
  }
  if (lower.includes('rate limit') || lower.includes('security purposes')) {
    return {
      text: 'Muitas tentativas em sequência. Aguarde alguns segundos e tente novamente.',
      code: 'RATE_LIMIT',
    };
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return { text: 'Informe um endereço de e-mail válido.', code: 'INVALID_EMAIL' };
  }
  return { text: message };
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'SYNQ-App');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (inMemorySupabaseToken && !headers.has('X-Supabase-Token')) {
    headers.set('X-Supabase-Token', inMemorySupabaseToken);
  }
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    throw new CloudAuthError(data.error || `Erro na requisição (${res.status})`, data.code);
  }
  return data;
}

interface SupabaseProfileRow {
  id: string;
  email: string | null;
  username: string;
  display_name: string;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string | null;
  link: string | null;
  is_verified: boolean;
  is_founder: boolean;
  badge_tier: VerificationTier;
  role: 'owner' | 'moderator' | 'user';
  suspended?: boolean | null;
  suspended_reason?: string | null;
  banned?: boolean | null;
  warning_message?: string | null;
  warning_at?: string | null;
  followers_list: string[] | null;
  following_list: string[] | null;
  connections?: UserConnection[] | null;
  spotify_activity?: SpotifyActivity | null;
  status_bubble?: StatusBubble | null;
  bio_song?: MusicTrack | null;
  e2ee_public_key?: string | null;
  settings: Record<string, unknown> | null;
  created_at: string;
}

const CORE_PUBLIC_PROFILE_COLUMNS =
  'id,username,display_name,avatar_url,banner_url,bio,link,is_verified,is_founder,badge_tier,role,followers_list,following_list,connections,spotify_activity,status_bubble,bio_song,settings,created_at';
const PUBLIC_PROFILE_COLUMNS =
  `${CORE_PUBLIC_PROFILE_COLUMNS},suspended,suspended_reason,banned,warning_message,warning_at,e2ee_public_key`;

function mapSupabaseProfileToUser(
  row: SupabaseProfileRow,
  options?: { includeEmail?: boolean }
): AuthUser {
  const cleanEmail = (row.email || '').trim().toLowerCase();
  const isFounder = Boolean(row.is_founder) || isFounderEmail(cleanEmail);
  const exposedEmail = options?.includeEmail ? cleanEmail : '';
  const base = buildNewUser({
    id: row.id,
    name: row.display_name || row.username.replace(/^@/, ''),
    handle: row.username.startsWith('@') ? row.username : `@${row.username}`,
    email: exposedEmail,
    bio: row.bio || '',
  });
  const mergedConnections = Array.isArray(row.connections) && row.connections.length > 0
    ? DEFAULT_CONNECTIONS.map((def) => {
        const remote = row.connections?.find((c) => c.platform === def.platform);
        return remote ? { ...def, ...remote } : { ...def };
      })
    : base.connections;

  const isBanned = isFounder ? false : Boolean(row.banned);
  const isSuspended = isFounder ? false : Boolean(row.suspended || row.banned);
  if (row.e2ee_public_key) {
    peerPublicKeyMemoryCache.set(row.id, row.e2ee_public_key);
  }

  return {
    ...base,
    id: row.id,
    email: exposedEmail,
    avatar: row.avatar_url || base.avatar,
    banner: row.banner_url || base.banner,
    link: row.link || '',
    followersList: Array.isArray(row.followers_list) ? row.followers_list : [],
    followingList: Array.isArray(row.following_list) ? row.following_list : [],
    connections: mergedConnections,
    spotifyActivity: row.spotify_activity
      ? { ...EMPTY_SPOTIFY_ACTIVITY, ...row.spotify_activity }
      : { ...EMPTY_SPOTIFY_ACTIVITY },
    statusBubble: row.status_bubble || base.statusBubble,
    bioSong: row.bio_song || undefined,
    e2eePublicKey: row.e2ee_public_key || undefined,
    isGhost: false,
    settings: options?.includeEmail
      ? row.settings
        ? ({ ...base.settings, ...row.settings } as UserSettings)
        : base.settings
      : ({
          ...base.settings,
          privateAccount: Boolean((row.settings as Record<string, unknown> | null)?.privateAccount),
        } as UserSettings),
    role: isFounder
      ? 'owner'
      : row.role === 'moderator'
        ? 'moderator'
        : row.role === 'owner'
          ? 'owner'
          : 'user',
    isFounder,
    badgeTier: isFounder ? 'platinum' : (row.badge_tier || (row.is_verified ? 'blue' : 'none')),
    verified: isFounder ? true : Boolean(row.is_verified),
    suspended: isSuspended,
    banned: isBanned,
    suspendedReason: isSuspended ? (row.suspended_reason || undefined) : undefined,
    warningMessage: isFounder ? undefined : (row.warning_message || undefined),
    warningAt: !isFounder && row.warning_at ? new Date(row.warning_at).getTime() : undefined,
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

function buildFallbackAuthUserFromSupabase(sbUser: {
  id: string;
  email?: string;
  is_anonymous?: boolean;
  user_metadata?: Record<string, unknown>;
}): AuthUser {
  const cleanEmail = (sbUser.email || '').trim().toLowerCase();
  const isFounder = isFounderEmail(cleanEmail);
  const metaUsername = String(sbUser.user_metadata?.username || '').trim();
  const rawHandle =
    metaUsername ||
    `@${(cleanEmail.split('@')[0] || 'usuario').replace(/[^a-z0-9._]/gi, '').toLowerCase()}`;
  const cleanHandle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const displayName =
    String(sbUser.user_metadata?.display_name || '').trim() ||
    (isFounder ? 'Fundador SYNQ' : cleanHandle.slice(1));

  const user = buildNewUser({
    id: sbUser.id,
    name: displayName,
    handle: cleanHandle,
    email: cleanEmail,
  });
  if (isFounder) {
    return {
      ...user,
      role: 'owner',
      isFounder: true,
      verified: true,
      badgeTier: 'platinum',
    };
  }
  return user;
}

async function ensureSupabaseProfileRow(
  sbUser: { id: string; email?: string; is_anonymous?: boolean; user_metadata?: Record<string, unknown> },
  override?: { name?: string; handle?: string }
): Promise<AuthUser> {
  if (sbUser.is_anonymous && !(sbUser.email || '').trim()) {
    throw new CloudAuthError('Modo ID Fantasma foi desativado permanentemente.', 'GHOST_DISABLED');
  }
  const fallback = buildFallbackAuthUserFromSupabase(sbUser);
  if (!supabase || !(await isSupabaseSchemaReady())) {
    if (override?.name || override?.handle) {
      return {
        ...fallback,
        name: override.name?.trim() || fallback.name,
        handle: override.handle?.trim() || fallback.handle,
      };
    }
    return fallback;
  }

  const cleanEmail = (sbUser.email || '').trim().toLowerCase();
  const isFounder = isFounderEmail(cleanEmail);

  // Check if user was permanently deleted or banned before attempting profile sync/creation
  if (!isFounder) {
    try {
      const { data: banRow } = await supabase
        .from('account_bans')
        .select('action_type,reason')
        .eq('id', sbUser.id)
        .maybeSingle();
      if (banRow?.action_type === 'deleted') {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
        throw new CloudAuthError(
          String(banRow.reason || 'Esta conta foi excluída permanentemente pela administração.'),
          'ACCOUNT_DELETED'
        );
      }
    } catch (err) {
      if (err instanceof CloudAuthError && err.code === 'ACCOUNT_DELETED') throw err;
    }
  }

  const existing = await supabase
    .from('profiles')
    .select('*')
    .eq('id', sbUser.id)
    .maybeSingle();

  if (existing.error) {
    return fallback;
  }

  if (existing.data) {
    const row = existing.data as SupabaseProfileRow;
    if (isFounder && (!row.is_founder || !row.is_verified || row.badge_tier !== 'platinum')) {
      const updated = await supabase
        .from('profiles')
        .update({
          ...(cleanEmail ? { email: cleanEmail } : {}),
          is_founder: true,
          is_verified: true,
          badge_tier: 'platinum',
          role: 'owner',
          suspended: false,
          banned: false,
        })
        .eq('id', sbUser.id)
        .select('*')
        .maybeSingle();
      if (updated.data) {
        return mapSupabaseProfileToUser(updated.data as SupabaseProfileRow, { includeEmail: true });
      }
    }
    return mapSupabaseProfileToUser(row, { includeEmail: true });
  }

  const handle = override?.handle || fallback.handle;
  const displayName = override?.name || fallback.name;
  let inserted = await supabase
    .from('profiles')
    .upsert({
      id: sbUser.id,
      email: cleanEmail ? cleanEmail : null,
      username: handle,
      display_name: displayName,
      bio: fallback.bio,
      is_founder: isFounder,
      is_verified: isFounder,
      badge_tier: isFounder ? 'platinum' : 'none',
      role: isFounder ? 'owner' : 'user',
    })
    .select('*')
    .maybeSingle();

  if (inserted.error && inserted.error.code === '23505') {
    inserted = await supabase
      .from('profiles')
      .upsert({
        id: sbUser.id,
        email: cleanEmail ? cleanEmail : null,
        username: `${handle}_${sbUser.id.slice(0, 4)}`,
        display_name: displayName,
        bio: fallback.bio,
        is_founder: isFounder,
        is_verified: isFounder,
        badge_tier: isFounder ? 'platinum' : 'none',
        role: isFounder ? 'owner' : 'user',
      })
      .select('*')
      .maybeSingle();
  }

  if (inserted.data) {
    return mapSupabaseProfileToUser(inserted.data as SupabaseProfileRow);
  }
  return fallback;
}

export interface CloudBootstrapPayload {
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
}

function applyPendingMutationsToState(
  rawAccounts: AuthUser[],
  rawPosts: Post[]
): { accounts: AuthUser[]; posts: Post[] } {
  const localAccounts = readLocalAccountsCache();
  const localAccMap = new Map(localAccounts.map((a) => [a.id, a]));
  const localPosts = readLocalPostsCache();
  const localPostMap = new Map(localPosts.map((p) => [p.id, p]));

  const deletedAccountIds = readDeletedAccountIds();
  const ghostIds = new Set<string>();
  for (const acc of [...rawAccounts, ...localAccounts]) {
    if (isLegacyGhostProfileRecord(acc)) ghostIds.add(acc.id);
  }

  // 1. Filter out recently deleted & ghost accounts & preserve official/local accounts before pendingFollows
  const filteredRemote = rawAccounts.filter(
    (a) => !deletedAccountIds.has(a.id) && !ghostIds.has(a.id)
  );
  const remoteIds = new Set(filteredRemote.map((a) => a.id));
  const combinedAccounts: AuthUser[] = [
    ...filteredRemote,
    ...localAccounts.filter(
      (a) =>
        !remoteIds.has(a.id) &&
        !deletedAccountIds.has(a.id) &&
        !ghostIds.has(a.id) &&
        (a.isOfficial || a.id.startsWith('synq-') || a.id.startsWith('usr-'))
    ),
  ];

  let nextAccounts = combinedAccounts.map((acc) => {
    const localAcc = localAccMap.get(acc.id);
    if (!localAcc) return acc;
    // Preserve follows targeting non-UUID accounts if remote doesn't have them
    const nonUuidFollowing = (localAcc.followingList || []).filter((id) => !UUID_RE.test(id));
    const nonUuidFollowers = (localAcc.followersList || []).filter((id) => !UUID_RE.test(id));
    return {
      ...acc,
      followingList: Array.from(new Set([...(acc.followingList || []), ...nonUuidFollowing])),
      followersList: Array.from(new Set([...(acc.followersList || []), ...nonUuidFollowers])),
    };
  });

  // Apply pending follow/unfollow mutations
  if (pendingFollows.size > 0) {
    for (const { actorId, targetId, following } of pendingFollows.values()) {
      nextAccounts = nextAccounts.map((a) => {
        if (a.id === actorId) {
          const base = Array.isArray(a.followingList) ? a.followingList : [];
          return {
            ...a,
            followingList: following
              ? Array.from(new Set([...base, targetId]))
              : base.filter((id) => id !== targetId),
          };
        }
        if (a.id === targetId) {
          const base = Array.isArray(a.followersList) ? a.followersList : [];
          return {
            ...a,
            followersList: following
              ? Array.from(new Set([...base, actorId]))
              : base.filter((id) => id !== actorId),
          };
        }
        return a;
      });
    }
  }

  // Apply persisted badge/role/moderation overrides across reloads until cloud confirms or TTL expires
  const nowTs = Date.now();
  const badgeOverrides = readBadgeOverrides();
  let badgeOverridesChanged = false;
  if (Object.keys(badgeOverrides).length > 0) {
    nextAccounts = nextAccounts.map((acc) => {
      const mut = badgeOverrides[acc.id];
      if (!mut) return acc;
      if (nowTs - mut.savedAt > MAX_OVERRIDE_AGE_MS) {
        delete badgeOverrides[acc.id];
        badgeOverridesChanged = true;
        return acc;
      }
      const badgeSynced = mut.badgeTier === undefined || acc.badgeTier === mut.badgeTier;
      const roleSynced = mut.role === undefined || acc.role === mut.role;
      if (badgeSynced && roleSynced) {
        delete badgeOverrides[acc.id];
        badgeOverridesChanged = true;
        return acc;
      }
      const nextTier = mut.badgeTier ?? acc.badgeTier;
      return {
        ...acc,
        badgeTier: nextTier,
        verified: nextTier !== 'none',
        role: mut.role ?? acc.role,
      };
    });
    if (badgeOverridesChanged) writeBadgeOverrides(badgeOverrides);
  }

  const modOverrides = readModOverrides();
  let modOverridesChanged = false;
  if (Object.keys(modOverrides).length > 0) {
    nextAccounts = nextAccounts.map((acc) => {
      const mut = modOverrides[acc.id];
      if (!mut) return acc;
      if (nowTs - mut.savedAt > MAX_OVERRIDE_AGE_MS) {
        delete modOverrides[acc.id];
        modOverridesChanged = true;
        return acc;
      }
      return {
        ...acc,
        ...(mut.suspended !== undefined ? { suspended: mut.suspended } : {}),
        ...(mut.banned !== undefined ? { banned: mut.banned } : {}),
        ...(mut.suspendedReason !== undefined ? { suspendedReason: mut.suspendedReason || undefined } : {}),
        ...(mut.warningMessage !== undefined ? { warningMessage: mut.warningMessage || undefined } : {}),
        ...(mut.warningAt !== undefined ? { warningAt: mut.warningAt } : {}),
      };
    });
    if (modOverridesChanged) writeModOverrides(modOverrides);
  }

  nextAccounts = reconcileFollowSymmetry(nextAccounts);
  const accMap = new Map(nextAccounts.map((a) => [a.id, a]));
  const accByHandle = new Map(nextAccounts.map((a) => [a.handle.toLowerCase(), a]));

  // 2. Merge posts with pendingPosts + local non-UUID posts (excluding deleted/ghost authors)
  const postMap = new Map<string, Post>();
  for (const p of rawPosts) {
    if (
      !pendingDeletedPostIds.has(p.id) &&
      !deletedAccountIds.has(p.authorId) &&
      !ghostIds.has(p.authorId)
    ) {
      postMap.set(p.id, p);
    }
  }
  for (const [id, p] of pendingPosts.entries()) {
    if (!pendingDeletedPostIds.has(id) && !postMap.has(id)) {
      postMap.set(id, p);
    }
  }
  for (const lp of localPosts) {
    const isFreshRecentPost = nowTs - lp.createdAt < 10 * 60 * 1000;
    if (
      !pendingDeletedPostIds.has(lp.id) &&
      !postMap.has(lp.id) &&
      (!UUID_RE.test(lp.authorId) || isFreshRecentPost)
    ) {
      postMap.set(lp.id, lp);
    }
  }

  const storedLikeOverrides = readLikeOverrides();
  const storedCommentOverrides = readCommentOverrides();
  const storedCommentLikeOverrides = readCommentLikeOverrides();
  let likeOverridesChanged = false;
  let commentOverridesChanged = false;
  let commentLikeOverridesChanged = false;

  const nextPosts = Array.from(postMap.values())
    .map((post) => {
      const localPost = localPostMap.get(post.id);
      // Merge likes + preserve non-UUID likes + apply persistent overrides + pendingLikes
      const nonUuidLikes = (localPost?.likedByIds || []).filter((uid) => !UUID_RE.test(uid));
      const likeSet = new Set<string>([...(post.likedByIds || []), ...nonUuidLikes]);
      const prefix = `${post.id}::`;
      for (const [key, liked] of Object.entries(storedLikeOverrides)) {
        if (!key.startsWith(prefix)) continue;
        const uid = key.slice(prefix.length);
        const alreadyRemote = (post.likedByIds || []).includes(uid);
        if (UUID_RE.test(uid) && alreadyRemote === liked) {
          delete storedLikeOverrides[key];
          likeOverridesChanged = true;
          continue;
        }
        if (liked) likeSet.add(uid);
        else likeSet.delete(uid);
      }
      const pLikeMap = pendingLikes.get(post.id);
      if (pLikeMap) {
        for (const [uid, liked] of pLikeMap.entries()) {
          if (liked) likeSet.add(uid);
          else likeSet.delete(uid);
        }
      }
      const likedByIds = Array.from(likeSet);

      // Merge comments + preserve local/unsynced comments + pendingComments + comment likes (excluding deleted)
      const commentMap = new Map<string, PostComment>();
      const localCommentMap = new Map((localPost?.comments || []).map((c) => [c.id, c]));
      const deletedCommentSet = new Set([
        ...Array.from(pendingDeletedCommentIds),
        ...Array.from(readDeletedCommentIds()),
      ]);

      for (const c of post.comments || []) {
        if (deletedCommentSet.has(c.id)) continue;
        if (c.id in storedCommentOverrides) {
          delete storedCommentOverrides[c.id];
          commentOverridesChanged = true;
        }
        const lc = localCommentMap.get(c.id);
        const cHandle = (c.handle || '').toLowerCase();
        const handleMatched = cHandle ? accByHandle.get(cHandle) : undefined;
        const cAuthor = handleMatched?.isOfficial
          ? handleMatched
          : accMap.get(c.authorId) ?? handleMatched;
        const tier = cAuthor
          ? resolveBadgeTier(cAuthor)
          : c.authorBadgeTier ?? lc?.authorBadgeTier ?? (c.authorVerified ? 'blue' : 'none');
        const mergedLikedByIds = Array.from(
          new Set([...(c.likedByIds || []), ...(lc?.likedByIds || [])])
        );
        commentMap.set(c.id, {
          ...c,
          author: cAuthor?.name || c.author || 'Usuário SYNQ',
          handle: cAuthor?.handle || c.handle || '@synq',
          authorAvatar: cAuthor?.avatar ?? c.authorAvatar ?? lc?.authorAvatar,
          authorBadgeTier: tier,
          authorVerified: tier !== 'none',
          isOfficial: Boolean(cAuthor?.isOfficial ?? c.isOfficial ?? lc?.isOfficial),
          likedByIds: mergedLikedByIds,
          likes: Math.max(Number(c.likes || 0), mergedLikedByIds.length),
        });
      }

      for (const lc of localPost?.comments || []) {
        if (!deletedCommentSet.has(lc.id) && !commentMap.has(lc.id) && !UUID_RE.test(lc.authorId)) {
          commentMap.set(lc.id, lc);
        }
      }

      for (const entry of Object.values(storedCommentOverrides)) {
        if (entry.postId === post.id && !deletedCommentSet.has(entry.comment.id) && !commentMap.has(entry.comment.id)) {
          commentMap.set(entry.comment.id, entry.comment);
        }
      }

      for (const pc of pendingComments.get(post.id) || []) {
        if (!deletedCommentSet.has(pc.id) && !commentMap.has(pc.id)) {
          commentMap.set(pc.id, pc);
        }
      }

      // Apply persistent comment-like overrides
      for (const [key, entry] of Object.entries(storedCommentLikeOverrides)) {
        if (entry.postId !== post.id) continue;
        const existingC = commentMap.get(entry.commentId);
        if (existingC) {
          const baseSet = new Set(existingC.likedByIds || []);
          const already = baseSet.has(entry.userId);
          if (already === entry.liked && UUID_RE.test(entry.userId)) {
            delete storedCommentLikeOverrides[key];
            commentLikeOverridesChanged = true;
            continue;
          }
          if (entry.liked) baseSet.add(entry.userId);
          else baseSet.delete(entry.userId);
          const nextIds = Array.from(baseSet);
          commentMap.set(existingC.id, {
            ...existingC,
            likedByIds: nextIds,
            likes: nextIds.length,
          });
        }
      }

      // Apply pendingCommentLikes
      for (const pendingCL of pendingCommentLikes.values()) {
        if (pendingCL.postId !== post.id) continue;
        const existingC = commentMap.get(pendingCL.commentId);
        if (existingC) {
          const set = new Set(existingC.likedByIds || []);
          if (pendingCL.liked) set.add(pendingCL.userId);
          else set.delete(pendingCL.userId);
          const nextIds = Array.from(set);
          commentMap.set(existingC.id, {
            ...existingC,
            likedByIds: nextIds,
            likes: Math.max(pendingCL.likes, nextIds.length),
          });
        }
      }

      const comments = Array.from(commentMap.values()).sort((a, b) => a.createdAt - b.createdAt);

      return {
        ...post,
        likedByIds,
        likes: likedByIds.length,
        comments,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);

  if (likeOverridesChanged) writeLikeOverrides(storedLikeOverrides);
  if (commentOverridesChanged) writeCommentOverrides(storedCommentOverrides);
  if (commentLikeOverridesChanged) writeCommentLikeOverrides(storedCommentLikeOverrides);

  return { accounts: nextAccounts, posts: nextPosts };
}

async function runBootstrapFromCloud(): Promise<CloudBootstrapPayload | null> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data: authSess } = await supabase.auth.getSession();
      const currentAuthUser = authSess?.session?.user;

      const [
        initialProfilesRes,
        postsRes,
        likesRes,
        commentsRes,
        chatsRes,
        msgsRes,
        storiesRes,
        notesRes,
        highlightsRes,
        reportsRes,
        requestsRes,
        announcementsRes,
        notificationsRes,
        sentinelaRes,
      ] = await Promise.all([
        supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS).order('created_at', { ascending: true }),
        supabase.from('posts').select('*').order('created_at', { ascending: false }),
        supabase.from('likes').select('*'),
        supabase.from('comments').select('*').order('created_at', { ascending: true }),
        supabase.from('chats').select('*').order('created_at', { ascending: true }),
        supabase.from('chat_messages').select('*').order('created_at', { ascending: true }),
        supabase.from('stories').select('*').order('created_at', { ascending: false }),
        supabase.from('chat_notes').select('*').order('updated_at', { ascending: false }),
        supabase.from('highlights').select('*').order('created_at', { ascending: false }),
        supabase.from('reports').select('*').order('created_at', { ascending: false }),
        supabase.from('community_requests').select('*').order('created_at', { ascending: false }),
        supabase.from('official_announcements').select('*').order('created_at', { ascending: false }),
        currentAuthUser
          ? supabase
              .from('notifications')
              .select('*')
              .eq('recipient_id', currentAuthUser.id)
              .order('created_at', { ascending: false })
              .limit(60)
          : Promise.resolve({ data: null, error: null }),
        supabase.from('sentinela_alerts').select('*').order('created_at', { ascending: false }),
      ]);

      let profilesData = initialProfilesRes.data as SupabaseProfileRow[] | null;
      let profilesError = initialProfilesRes.error;

      if (profilesError && (profilesError.code === '42703' || profilesError.code === 'PGRST204')) {
        const coreRes = await supabase
          .from('profiles')
          .select(CORE_PUBLIC_PROFILE_COLUMNS)
          .order('created_at', { ascending: true });
        profilesData = coreRes.data as SupabaseProfileRow[] | null;
        profilesError = coreRes.error;
      }
      const profilesRes = { data: profilesData, error: profilesError };

      // Só assume dados do Supabase se as tabelas principais existirem sem erro (ex: PGRST205)
      if (!profilesRes.error && !postsRes.error && !chatsRes.error) {
        if (currentAuthUser && !isFounderEmail(currentAuthUser.email || '')) {
          const selfExists = (profilesRes.data || []).some(
            (r) => (r as SupabaseProfileRow).id === currentAuthUser.id
          );
          if (!selfExists) {
            try {
              const { data: banRow } = await supabase
                .from('account_bans')
                .select('action_type,reason')
                .eq('id', currentAuthUser.id)
                .maybeSingle();
              if (banRow?.action_type === 'deleted') {
                await supabase.auth.signOut().catch(() => undefined);
                setAuthToken(null);
                accountDeletedListeners.forEach((cb) =>
                  cb(String(banRow.reason || 'Sua conta foi excluída permanentemente pela administração.'))
                );
              }
            } catch {
              // ignore if account_bans table not yet created
            }
          }
        }

        const rawAccounts = (profilesRes.data || []).map((r) => {
          const row = r as SupabaseProfileRow;
          const isSelf = Boolean(currentAuthUser && row.id === currentAuthUser.id);
          return mapSupabaseProfileToUser(
            isSelf && currentAuthUser?.email ? { ...row, email: currentAuthUser.email } : row,
            { includeEmail: isSelf }
          );
        });
        const rawAccMap = new Map(rawAccounts.map((a) => [a.id, a]));
        const rawAccByHandle = new Map(rawAccounts.map((a) => [a.handle.toLowerCase(), a]));
        for (const la of readLocalAccountsCache()) {
          if (!rawAccMap.has(la.id)) rawAccMap.set(la.id, la);
          const lh = la.handle.toLowerCase();
          if (!rawAccByHandle.has(lh)) rawAccByHandle.set(lh, la);
        }
        const localPostsMap = new Map(readLocalPostsCache().map((p) => [p.id, p]));
        const likeRows = likesRes.error ? null : likesRes.data || [];
        const commentRows = commentsRes.error ? null : commentsRes.data || [];
        const msgRows = msgsRes.error ? [] : msgsRes.data || [];

        const rawPosts: Post[] = (postsRes.data || []).map((p: Record<string, unknown>) => {
          const postId = String(p.id);
          const localMatch = localPostsMap.get(postId);
          const author = rawAccMap.get(String(p.author_id));
          const likes = likeRows
            ? likeRows
                .filter((l: Record<string, unknown>) => l.post_id === p.id)
                .map((l: Record<string, unknown>) => String(l.user_id))
            : localMatch?.likedByIds || [];
          const comments: PostComment[] = commentRows
            ? commentRows
                .filter((c: Record<string, unknown>) => c.post_id === p.id)
                .map((c: Record<string, unknown>) => {
                  const rawCHandle = String(c.author_handle || '').toLowerCase();
                  const handleMatched = rawCHandle ? rawAccByHandle.get(rawCHandle) : undefined;
                  const cAuthor = handleMatched?.isOfficial
                    ? handleMatched
                    : rawAccMap.get(String(c.author_id)) ?? handleMatched;
                  const lc = localMatch?.comments?.find((item) => item.id === String(c.id));
                  const tier = cAuthor
                    ? resolveBadgeTier(cAuthor)
                    : lc?.authorBadgeTier ?? (lc?.authorVerified ? 'blue' : 'none');
                  const likedByIds = Array.isArray(c.liked_by_ids)
                    ? (c.liked_by_ids as string[])
                    : [];
                  return {
                    id: String(c.id),
                    authorId: cAuthor?.id || String(c.author_id),
                    author: cAuthor?.name || String(c.author_name || 'Usuário SYNQ'),
                    handle: cAuthor?.handle || String(c.author_handle || '@synq'),
                    authorAvatar: cAuthor?.avatar ?? lc?.authorAvatar,
                    authorBadgeTier: tier,
                    authorVerified: tier !== 'none',
                    isOfficial: Boolean(cAuthor?.isOfficial ?? lc?.isOfficial),
                    text: String(c.text || ''),
                    createdAt: new Date(String(c.created_at || Date.now())).getTime(),
                    likes: Math.max(Number(c.likes || 0), likedByIds.length),
                    likedByIds,
                  };
                })
            : localMatch?.comments || [];

          const postTier = author ? resolveBadgeTier(author) : 'none';
          return {
            id: postId,
            authorId: String(p.author_id),
            authorName: author?.name || 'Usuário SYNQ',
            authorHandle: author?.handle || '@synq',
            authorAvatar: author?.avatar,
            authorVerified: postTier !== 'none',
            authorBadgeTier: postTier,
            isOfficial: author?.isOfficial,
            caption: String(p.caption || ''),
            media: (p.media as PreparedMedia | undefined) || undefined,
            music: (p.music as Post['music']) || undefined,
            kind: p.kind === 'reel' ? 'reel' : 'post',
            niche: p.niche ? String(p.niche) : undefined,
            tags: Array.isArray(p.tags) ? (p.tags as string[]) : [],
            audioTrack: p.audio_track ? String(p.audio_track) : undefined,
            likes: likes.length,
            likedByIds: likes,
            savedByIds: Array.isArray(p.saved_by_ids) ? (p.saved_by_ids as string[]) : [],
            comments,
            createdAt: new Date(String(p.created_at || Date.now())).getTime(),
          };
        });

        const { accounts, posts } = applyPendingMutationsToState(rawAccounts, rawPosts);
        const accMap = new Map(accounts.map((a) => [a.id, a]));

        const localChatsMap = new Map(readLocalChatsCache().map((c) => [c.id, c]));
        const remoteChatMap = new Map<string, ChatThread>();
        const activeUserId = currentAuthUser?.id || '';

        for (const rawChat of chatsRes.data || []) {
          const c = rawChat as Record<string, unknown>;
          const chatId = String(c.id);
          const participantIds = Array.isArray(c.participant_ids)
            ? (c.participant_ids as string[])
            : [];
          const isGroup = Boolean(c.is_group);
          const isOfficial = Boolean(c.is_official);
          const ownerId = c.owner_id ? String(c.owner_id) : undefined;

          if (
            activeUserId &&
            !isOfficial &&
            !participantIds.includes(activeUserId) &&
            ownerId !== activeUserId
          ) {
            continue;
          }

          const localMatch = localChatsMap.get(chatId);
          const deletedMsgSet = new Set([
            ...Array.from(pendingDeletedMessageIds),
            ...Array.from(readDeletedMessageIds()),
          ]);
          const msgMap = new Map<string, ChatMessage>();
          const chatMsgRows = msgRows.filter((m) => m.chat_id === c.id);
          const resolvedMsgs = await Promise.all(
            chatMsgRows.map(async (m) => {
              const rec = m as Record<string, unknown>;
              const msgId = String(rec.id);
              if (deletedMsgSet.has(msgId)) return null;
              const rawText = String(rec.text || '');
              const senderId = String(rec.sender_id);
              const dec = isE2eeCiphertext(rawText)
                ? await decryptCloudChatMessage(
                    activeUserId,
                    chatId,
                    senderId,
                    rawText,
                    participantIds,
                    accMap,
                    isGroup || isOfficial
                  )
                : { text: rawText, encrypted: false };
              return {
                id: msgId,
                senderId,
                senderName: String(rec.sender_name || ''),
                text: dec.text,
                media: (rec.media as PreparedMedia | undefined) || undefined,
                encrypted: dec.encrypted,
                status: 'sent' as const,
                createdAt: new Date(String(rec.created_at || Date.now())).getTime(),
              } satisfies ChatMessage;
            })
          );
          for (const item of resolvedMsgs) {
            if (item) msgMap.set(item.id, item);
          }
          for (const pm of pendingMessages.get(chatId) || []) {
            if (!deletedMsgSet.has(pm.id) && !msgMap.has(pm.id)) msgMap.set(pm.id, pm);
          }

          const messages = Array.from(msgMap.values()).sort((a, b) => a.createdAt - b.createdAt);
          const latestMsgAt = messages.length > 0 ? messages[messages.length - 1].createdAt : 0;
          if (isChatLocallyDeleted(chatId, activeUserId || undefined, latestMsgAt, isOfficial)) {
            continue;
          }

          const otherParticipantId = participantIds.find((id) => id !== activeUserId);
          const peer = !isGroup
            ? accounts.find((a) => a.id === otherParticipantId) ||
              accounts.find((a) => participantIds.includes(a.id))
            : undefined;

          remoteChatMap.set(chatId, {
            id: chatId,
            isGroup,
            isOfficial,
            ownerId,
            participantIds,
            peerId: isGroup ? chatId : peer?.id || otherParticipantId || chatId,
            peerName: isGroup
              ? String(c.title || 'Grupo Watch Party')
              : peer?.name || String(c.title || 'Mensagem Direta'),
            peerHandle: isGroup
              ? `${Math.max(1, participantIds.length)} membros`
              : peer?.handle || '@synq',
            peerAvatar: isGroup ? undefined : peer?.avatar,
            customNickname: localMatch?.customNickname,
            muted: localMatch?.muted,
            blocked: localMatch?.blocked,
            statusText: isGroup ? 'Sala em Grupo' : 'Mensagem Direta',
            unread: localMatch?.unread || 0,
            messages,
          });
        }

        for (const [pendingId, pendingThread] of pendingChats.entries()) {
          if (pendingDeletedChatIds.has(pendingId)) continue;
          if (!remoteChatMap.has(pendingId)) {
            const pMsgs = pendingMessages.get(pendingId) || [];
            const mergedMsgs = [...pendingThread.messages];
            for (const pm of pMsgs) {
              if (!mergedMsgs.some((m) => m.id === pm.id)) mergedMsgs.push(pm);
            }
            remoteChatMap.set(pendingId, {
              ...pendingThread,
              messages: mergedMsgs.sort((a, b) => a.createdAt - b.createdAt),
            });
          }
        }

        const chats: ChatThread[] = Array.from(remoteChatMap.values());

        const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
        const stories: StoryItem[] | undefined = storiesRes.error
          ? undefined
          : (storiesRes.data || [])
              .map((s: Record<string, unknown>) => {
                const author = accMap.get(String(s.author_id));
                return {
                  id: String(s.id),
                  authorId: String(s.author_id),
                  authorName: author?.name || 'Usuário SYNQ',
                  authorHandle: author?.handle || '@synq',
                  authorAvatar: author?.avatar,
                  authorVerified: author?.verified,
                  authorBadgeTier: author?.badgeTier,
                  caption: String(s.caption || ''),
                  media: s.media as PreparedMedia,
                  music: (s.music as StoryItem['music']) || undefined,
                  viewedByIds: Array.isArray(s.viewed_by_ids) ? (s.viewed_by_ids as string[]) : [],
                  createdAt: new Date(String(s.created_at || Date.now())).getTime(),
                };
              })
              .filter((s) => s.createdAt > cutoff24h);

        const chatNotes: ChatNote[] | undefined = notesRes.error
          ? undefined
          : (notesRes.data || [])
              .map((n: Record<string, unknown>) => {
                const author = accMap.get(String(n.user_id));
                return {
                  userId: String(n.user_id),
                  handle: author?.handle || '@synq',
                  name: author?.name || 'Usuário SYNQ',
                  avatar: author?.avatar,
                  text: String(n.text || ''),
                  music: (n.music as ChatNote['music']) || undefined,
                  updatedAt: new Date(String(n.updated_at || Date.now())).getTime(),
                };
              })
              .filter((n) => n.updatedAt > cutoff24h);

        let highlights: ProfileHighlight[] | undefined;
        if (!highlightsRes.error) {
          const deletedHlSet = new Set([
            ...Array.from(pendingDeletedHighlightIds),
            ...Array.from(readDeletedHighlightIds()),
          ]);
          const hlMap = new Map<string, ProfileHighlight>();
          for (const rawHl of highlightsRes.data || []) {
            const h = rawHl as Record<string, unknown>;
            const id = String(h.id || '');
            if (!id || deletedHlSet.has(id)) continue;
            const ownerId = String(h.owner_id || '');
            const owner = accMap.get(ownerId);
            const rawItems = Array.isArray(h.items) ? (h.items as StoryItem[]) : [];
            const items = rawItems.map((it) => ({
              ...it,
              authorName: owner?.name || it.authorName,
              authorHandle: owner?.handle || it.authorHandle,
              authorAvatar: owner?.avatar ?? it.authorAvatar,
            }));
            hlMap.set(id, {
              id,
              ownerId,
              title: String(h.title || 'Destaque'),
              coverUrl: String(h.cover_url || ''),
              music: (h.music as ProfileHighlight['music']) || undefined,
              items,
            });
          }
          for (const [pendingId, pendingHl] of pendingHighlights.entries()) {
            if (!deletedHlSet.has(pendingId) && !hlMap.has(pendingId)) {
              hlMap.set(pendingId, pendingHl);
            }
          }
          for (const localHl of readLocalHighlightsCache()) {
            if (!deletedHlSet.has(localHl.id) && !hlMap.has(localHl.id)) {
              hlMap.set(localHl.id, localHl);
            }
          }
          highlights = Array.from(hlMap.values());
        }

        const reports: ReportEntry[] | undefined = reportsRes.error
          ? undefined
          : (reportsRes.data || []).map((r: Record<string, unknown>) => ({
              id: String(r.id),
              reporterId: String(r.reporter_id || ''),
              reporterHandle: String(r.reporter_handle || ''),
              targetType: (r.target_type as ReportEntry['targetType']) || 'post',
              targetId: String(r.target_id || ''),
              targetUserId: String(r.target_user_id || ''),
              targetHandle: String(r.target_handle || ''),
              reason: String(r.reason || ''),
              contentPreview: String(r.content_preview || ''),
              status: (r.status as ReportEntry['status']) || 'open',
              createdAt: new Date(String(r.created_at || Date.now())).getTime(),
            }));

        const requests: CommunityRequest[] | undefined = requestsRes.error
          ? undefined
          : (requestsRes.data || []).map((reqRow: Record<string, unknown>) => ({
              id: String(reqRow.id),
              title: String(reqRow.title || ''),
              category: (reqRow.category as CommunityRequest['category']) || 'Movie',
              note: String(reqRow.note || ''),
              authorId: String(reqRow.author_id || ''),
              authorHandle: String(reqRow.author_handle || ''),
              upvoterIds: Array.isArray(reqRow.upvoter_ids) ? (reqRow.upvoter_ids as string[]) : [],
              status: (reqRow.status as CommunityRequest['status']) || 'Pending',
              createdAt: new Date(String(reqRow.created_at || Date.now())).getTime(),
            }));

        const officialAnnouncements: OfficialAnnouncement[] | undefined = announcementsRes.error
          ? undefined
          : (announcementsRes.data || []).map((ann: Record<string, unknown>) => ({
              id: String(ann.id),
              title: String(ann.title || ''),
              body: String(ann.body || ''),
              tag: (ann.tag as OfficialAnnouncement['tag']) || 'Announcement',
              videoUrl: ann.video_url ? String(ann.video_url) : undefined,
              createdAt: new Date(String(ann.created_at || Date.now())).getTime(),
            }));

        const notifications: NotificationItem[] | undefined =
          notificationsRes.error || !notificationsRes.data
            ? undefined
            : (notificationsRes.data || []).map((n: Record<string, unknown>) => ({
                id: String(n.id),
                recipientId: String(n.recipient_id || ''),
                actorId: String(n.actor_id || ''),
                actorHandle: String(n.actor_handle || ''),
                actorName: String(n.actor_name || ''),
                category: (n.category as NotificationItem['category']) || 'system',
                text: String(n.text || ''),
                targetId: n.target_id ? String(n.target_id) : undefined,
                read: Boolean(n.read),
                createdAt: new Date(String(n.created_at || Date.now())).getTime(),
              }));

        const sentinelaAlerts: SentinelaAlert[] | undefined = sentinelaRes.error
          ? undefined
          : (sentinelaRes.data || []).map((sa: Record<string, unknown>) => ({
              id: String(sa.id),
              code: 'CRITICAL_CSAM' as const,
              timestamp: String(sa.timestamp || ''),
              createdAt: new Date(String(sa.created_at || Date.now())).getTime(),
              roomId: String(sa.room_id || ''),
              roomTitle: String(sa.room_title || ''),
              offendingLink: String(sa.offending_link || ''),
              detectedTrigger: (sa.detected_trigger as SentinelaAlert['detectedTrigger']) || 'link',
              reason: String(sa.reason || ''),
              roomOwner: (sa.room_owner as SentinelaAlert['roomOwner']) || {
                uid: '',
                handle: '',
                name: '',
                sessionIp: '',
              },
              uploader: (sa.uploader as SentinelaAlert['uploader']) || {
                uid: '',
                handle: '',
                name: '',
                sessionIp: '',
              },
              participants: Array.isArray(sa.participants)
                ? (sa.participants as SentinelaAlert['participants'])
                : [],
              status: (sa.status as SentinelaAlert['status']) || 'active_freeze',
            }));

        const payload: CloudBootstrapPayload = {
          authoritative: true,
          accounts,
          posts,
          chats,
          ...(stories ? { stories } : {}),
          ...(chatNotes ? { chatNotes } : {}),
          ...(highlights ? { highlights } : {}),
          ...(reports ? { reports } : {}),
          ...(requests ? { requests } : {}),
          ...(officialAnnouncements ? { officialAnnouncements } : {}),
          ...(notifications ? { notifications } : {}),
          ...(sentinelaAlerts ? { sentinelaAlerts } : {}),
        };
        hydrateFromCloudPayload(payload);
        return payload;
      }
    } catch {
      // Fallback para servidor Express caso o schema do Supabase ainda não tenha sido aplicado
    }
  }

  try {
    const payload = await apiFetch<CloudBootstrapPayload>('/api/bootstrap');
    const applied = applyPendingMutationsToState(payload.accounts || [], payload.posts || []);
    const activeUserId = (() => {
      try {
        return localStorage.getItem('synq_v4_current_user_id') || undefined;
      } catch {
        return undefined;
      }
    })();
    const deletedMsgSet = new Set([
      ...Array.from(pendingDeletedMessageIds),
      ...Array.from(readDeletedMessageIds()),
    ]);
    const hasAuthoritativeChats = Array.isArray(payload.chats) && payload.chats.length > 0;
    const filteredChats = hasAuthoritativeChats
      ? payload.chats!
          .filter((c) => {
            const msgs = Array.isArray(c.messages) ? c.messages : [];
            const latestMsgAt = msgs.length > 0 ? msgs[msgs.length - 1].createdAt : 0;
            return !isChatLocallyDeleted(c.id, activeUserId, latestMsgAt, c.isOfficial);
          })
          .map((c) => ({
            ...c,
            messages: (c.messages || []).filter((m) => !deletedMsgSet.has(m.id)),
          }))
      : undefined;
    const nextPayload: CloudBootstrapPayload = {
      ...payload,
      authoritative: payload.authoritative ?? false,
      chats: filteredChats,
      ...(payload.accounts && payload.accounts.length > 0 ? { accounts: applied.accounts } : {}),
      ...(payload.posts ? { posts: applied.posts } : {}),
    };
    hydrateFromCloudPayload(nextPayload);
    return nextPayload;
  } catch {
    return null;
  }
}

export async function bootstrapFromCloud(): Promise<CloudBootstrapPayload | null> {
  if (activeBootstrapPromise) {
    bootstrapNeedsRerun = true;
    return activeBootstrapPromise;
  }

  activeBootstrapPromise = (async () => {
    try {
      let result = await runBootstrapFromCloud();
      while (bootstrapNeedsRerun) {
        bootstrapNeedsRerun = false;
        const rerunResult = await runBootstrapFromCloud();
        if (rerunResult) result = rerunResult;
      }
      return result;
    } finally {
      activeBootstrapPromise = null;
      bootstrapNeedsRerun = false;
    }
  })();

  return activeBootstrapPromise;
}

export async function syncProfilesFromCloud(): Promise<boolean> {
  if (activeProfileSyncPromise) return activeProfileSyncPromise;

  activeProfileSyncPromise = (async () => {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authSess } = await supabase.auth.getSession();
        const currentAuthUser = authSess?.session?.user;
        if (authSess?.session?.access_token) {
          setSupabaseAuthToken(authSess.session.access_token);
        }

        const initialProfRes = await supabase
          .from('profiles')
          .select(PUBLIC_PROFILE_COLUMNS)
          .order('created_at', { ascending: true });

        let profData = initialProfRes.data as SupabaseProfileRow[] | null;
        let profError = initialProfRes.error;

        if (profError && (profError.code === '42703' || profError.code === 'PGRST204')) {
          const coreRes = await supabase
            .from('profiles')
            .select(CORE_PUBLIC_PROFILE_COLUMNS)
            .order('created_at', { ascending: true });
          profData = coreRes.data as SupabaseProfileRow[] | null;
          profError = coreRes.error;
        }

        if (!profError && profData) {
          const rawAccounts = profData.map((row) => {
            const isSelf = Boolean(currentAuthUser && row.id === currentAuthUser.id);
            return mapSupabaseProfileToUser(
              isSelf && currentAuthUser?.email ? { ...row, email: currentAuthUser.email } : row,
              { includeEmail: isSelf }
            );
          });
          const { accounts } = applyPendingMutationsToState(rawAccounts, []);
          hydrateFromCloudPayload({
            authoritative: false,
            accounts,
            posts: readLocalPostsCache(),
          });
          return true;
        }
      } catch {
        // fallback to bootstrap
      }
    }

    const res = await bootstrapFromCloud();
    return Boolean(res);
  })().finally(() => {
    activeProfileSyncPromise = null;
  });

  return activeProfileSyncPromise;
}

export async function syncChatsFromCloud(): Promise<boolean> {
  if (activeChatSyncPromise) return activeChatSyncPromise;

  activeChatSyncPromise = (async () => {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authSess } = await supabase.auth.getSession();
        const currentAuthUser = authSess?.session?.user;
        const activeUserId = currentAuthUser?.id || '';
        const [chatsRes, msgsRes, notesRes] = await Promise.all([
          supabase.from('chats').select('*').order('created_at', { ascending: true }),
          supabase.from('chat_messages').select('*').order('created_at', { ascending: true }),
          supabase.from('chat_notes').select('*').order('updated_at', { ascending: false }),
        ]);

        if (!chatsRes.error) {
          const accounts = readLocalAccountsCache();
          const accMap = new Map(accounts.map((a) => [a.id, a]));
          const localChatsMap = new Map(readLocalChatsCache().map((c) => [c.id, c]));
          const remoteChatMap = new Map<string, ChatThread>();
          const msgRows = msgsRes.error ? [] : msgsRes.data || [];
          const deletedMsgSet = new Set([
            ...Array.from(pendingDeletedMessageIds),
            ...Array.from(readDeletedMessageIds()),
          ]);

          for (const rawChat of chatsRes.data || []) {
            const c = rawChat as Record<string, unknown>;
            const chatId = String(c.id);
            const participantIds = Array.isArray(c.participant_ids)
              ? (c.participant_ids as string[])
              : [];
            const isGroup = Boolean(c.is_group);
            const isOfficial = Boolean(c.is_official);
            const ownerId = c.owner_id ? String(c.owner_id) : undefined;

            if (
              activeUserId &&
              !isOfficial &&
              !participantIds.includes(activeUserId) &&
              ownerId !== activeUserId
            ) {
              continue;
            }

            const localMatch = localChatsMap.get(chatId);
            const msgMap = new Map<string, ChatMessage>();
            const chatMsgRows = msgRows.filter((m) => m.chat_id === c.id);
            const resolvedMsgs = await Promise.all(
              chatMsgRows.map(async (m) => {
                const rec = m as Record<string, unknown>;
                const msgId = String(rec.id);
                if (deletedMsgSet.has(msgId)) return null;
                const rawText = String(rec.text || '');
                const senderId = String(rec.sender_id);
                const dec = isE2eeCiphertext(rawText)
                  ? await decryptCloudChatMessage(
                      activeUserId,
                      chatId,
                      senderId,
                      rawText,
                      participantIds,
                      accMap,
                      isGroup || isOfficial
                    )
                  : { text: rawText, encrypted: false };
                return {
                  id: msgId,
                  senderId,
                  senderName: String(rec.sender_name || ''),
                  text: dec.text,
                  media: (rec.media as PreparedMedia | undefined) || undefined,
                  encrypted: dec.encrypted,
                  status: 'sent' as const,
                  createdAt: new Date(String(rec.created_at || Date.now())).getTime(),
                } satisfies ChatMessage;
              })
            );
            for (const item of resolvedMsgs) {
              if (item) msgMap.set(item.id, item);
            }
            for (const pm of pendingMessages.get(chatId) || []) {
              if (!deletedMsgSet.has(pm.id) && !msgMap.has(pm.id)) msgMap.set(pm.id, pm);
            }

            const messages = Array.from(msgMap.values()).sort((a, b) => a.createdAt - b.createdAt);
            const latestMsgAt = messages.length > 0 ? messages[messages.length - 1].createdAt : 0;
            if (isChatLocallyDeleted(chatId, activeUserId || undefined, latestMsgAt, isOfficial)) {
              continue;
            }

            const otherParticipantId = participantIds.find((id) => id !== activeUserId);
            const peer = !isGroup
              ? accounts.find((a) => a.id === otherParticipantId) ||
                accounts.find((a) => participantIds.includes(a.id))
              : undefined;

            remoteChatMap.set(chatId, {
              id: chatId,
              isGroup,
              isOfficial,
              ownerId,
              participantIds,
              peerId: isGroup ? chatId : peer?.id || otherParticipantId || chatId,
              peerName: isGroup
                ? String(c.title || 'Grupo Watch Party')
                : peer?.name || String(c.title || 'Mensagem Direta'),
              peerHandle: isGroup
                ? `${Math.max(1, participantIds.length)} membros`
                : peer?.handle || '@synq',
              peerAvatar: isGroup ? undefined : peer?.avatar,
              customNickname: localMatch?.customNickname,
              muted: localMatch?.muted,
              blocked: localMatch?.blocked,
              statusText: isGroup ? 'Sala em Grupo' : 'Mensagem Direta',
              unread: localMatch?.unread || 0,
              messages,
            });
          }

          for (const [pendingId, pendingThread] of pendingChats.entries()) {
            if (pendingDeletedChatIds.has(pendingId)) continue;
            if (!remoteChatMap.has(pendingId)) {
              const pMsgs = pendingMessages.get(pendingId) || [];
              const mergedMsgs = [...pendingThread.messages];
              for (const pm of pMsgs) {
                if (!mergedMsgs.some((m) => m.id === pm.id)) mergedMsgs.push(pm);
              }
              remoteChatMap.set(pendingId, {
                ...pendingThread,
                messages: mergedMsgs.sort((a, b) => a.createdAt - b.createdAt),
              });
            }
          }

          const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
          const chatNotes: ChatNote[] | undefined = notesRes.error
            ? undefined
            : (notesRes.data || [])
                .map((n: Record<string, unknown>) => {
                  const author = accMap.get(String(n.user_id));
                  return {
                    userId: String(n.user_id),
                    handle: author?.handle || '@synq',
                    name: author?.name || 'Usuário SYNQ',
                    avatar: author?.avatar,
                    text: String(n.text || ''),
                    music: (n.music as ChatNote['music']) || undefined,
                    updatedAt: new Date(String(n.updated_at || Date.now())).getTime(),
                  };
                })
                .filter((n) => n.updatedAt > cutoff24h);

          hydrateFromCloudPayload({
            authoritative: true,
            chats: Array.from(remoteChatMap.values()),
            ...(chatNotes ? { chatNotes } : {}),
          });
          return true;
        }
      } catch {
        // fallback to bootstrap
      }
    }

    const res = await bootstrapFromCloud();
    return Boolean(res);
  })().finally(() => {
    activeChatSyncPromise = null;
  });

  return activeChatSyncPromise;
}

async function bridgeSupabaseSessionToExpress(
  accessToken: string,
  extra?: { password?: string; name?: string; handle?: string }
): Promise<AuthUser | null> {
  setSupabaseAuthToken(accessToken);
  setAuthToken(accessToken);
  try {
    const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/supabase-bridge', {
      method: 'POST',
      body: JSON.stringify({
        accessToken,
        password: extra?.password,
        name: extra?.name,
        handle: extra?.handle,
      }),
    });
    if (res.token) setAuthToken(res.token);
    return res.user;
  } catch {
    return null;
  }
}

export async function restoreCloudSession(): Promise<AuthUser | null> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const session = sessionData?.session;
      if (session?.user) {
        if (session.user.is_anonymous && !(session.user.email || '').trim()) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
          setSupabaseAuthToken(null);
          setAuthToken(null);
          return null;
        }
        setSupabaseAuthToken(session.access_token);
        const bridged = await bridgeSupabaseSessionToExpress(session.access_token);
        const profileUser = await ensureSupabaseProfileRow(session.user);
        const merged = mergeSupabaseAndBridgedUser(profileUser, bridged);
        const pubKey = await syncOwnE2eePublicKey(merged.id);
        const withE2ee = pubKey ? { ...merged, e2eePublicKey: pubKey } : merged;
        upsertDeviceVaultEntry(withE2ee, {
          accessToken: session.access_token,
          refreshToken: session.refresh_token,
        });
        return withE2ee;
      }
    } catch (err) {
      if (err instanceof CloudAuthError && err.code === 'ACCOUNT_DELETED') throw err;
    }
  }

  try {
    const res = await apiFetch<{ user: AuthUser | null; token?: string | null }>('/api/auth/me');
    if (res.token) setAuthToken(res.token);
    if (res.user && !isLegacyGhostProfileRecord(res.user)) {
      upsertDeviceVaultEntry(res.user, { expressToken: res.token || undefined });
      return res.user;
    }
    return null;
  } catch {
    return null;
  }
}

export async function cloudRegister(input: {
  name: string;
  handle: string;
  email: string;
  password: string;
}): Promise<AuthUser> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanHandle = input.handle.trim().startsWith('@')
    ? input.handle.trim().toLowerCase().replace(/[^a-z0-9._@]/g, '')
    : `@${input.handle.trim().toLowerCase().replace(/[^a-z0-9._]/g, '') || cleanEmail.split('@')[0]}`;

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password: input.password,
      options: {
        data: {
          username: cleanHandle,
          display_name: input.name.trim() || cleanHandle.slice(1),
        },
      },
    });
    if (error) {
      const translated = translateSupabaseAuthError(error.message);
      throw new CloudAuthError(translated.text, translated.code);
    }
    if (data.user && !data.session) {
      throw new CloudAuthError(
        'Cadastro criado! Confirme o link enviado ao seu e-mail para entrar (ou desative a confirmação de e-mail no Supabase Auth).',
        'EMAIL_CONFIRM_REQUIRED'
      );
    }
    if (data.user && data.session) {
      const bridged = await bridgeSupabaseSessionToExpress(data.session.access_token, {
        password: input.password,
        name: input.name.trim() || cleanHandle.slice(1),
        handle: cleanHandle,
      });
      const profileUser = await ensureSupabaseProfileRow(data.user, {
        name: input.name.trim() || cleanHandle.slice(1),
        handle: cleanHandle,
      });
      const merged = mergeSupabaseAndBridgedUser(profileUser, bridged);
      const pubKey = await syncOwnE2eePublicKey(merged.id);
      const withE2ee = pubKey ? { ...merged, e2eePublicKey: pubKey } : merged;
      upsertDeviceVaultEntry(withE2ee, {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
      });
      await bootstrapFromCloud();
      return withE2ee;
    }
  }

  const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      handle: cleanHandle,
      email: cleanEmail,
      password: input.password,
    }),
  });
  setAuthToken(res.token);
  upsertDeviceVaultEntry(res.user, { expressToken: res.token });
  await bootstrapFromCloud();
  return res.user;
}

export async function cloudLogin(input: {
  identifier: string;
  password: string;
}): Promise<AuthUser> {
  const raw = input.identifier.trim().toLowerCase();
  let lastSupabaseError: CloudAuthError | null = null;

  if (isSupabaseConfigured && supabase) {
    let emailToUse = raw;
    if (!raw.includes('@') || raw.startsWith('@')) {
      const searchHandle = raw.startsWith('@') ? raw : `@${raw}`;
      if (await isSupabaseSchemaReady()) {
        const { data: foundProfile } = await supabase
          .from('profiles')
          .select('email')
          .ilike('username', searchHandle)
          .maybeSingle();
        if (foundProfile?.email) {
          emailToUse = String(foundProfile.email);
        }
      }
    }

    if (emailToUse.includes('@') && !emailToUse.startsWith('@')) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailToUse,
        password: input.password,
      });

      if (!error && data.user && data.session) {
        const bridged = await bridgeSupabaseSessionToExpress(data.session.access_token, {
          password: input.password,
        });
        const profileUser = await ensureSupabaseProfileRow(data.user);
        const merged = mergeSupabaseAndBridgedUser(profileUser, bridged);
        const pubKey = await syncOwnE2eePublicKey(merged.id);
        const withE2ee = pubKey ? { ...merged, e2eePublicKey: pubKey } : merged;
        upsertDeviceVaultEntry(withE2ee, {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
        });
        await bootstrapFromCloud();
        return withE2ee;
      }

      if (error) {
        const translated = translateSupabaseAuthError(error.message);
        lastSupabaseError = new CloudAuthError(translated.text, translated.code);
        if (error.message.toLowerCase().includes('email not confirmed')) {
          throw lastSupabaseError;
        }
      }
    }
  }

  try {
    const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier: raw,
        password: input.password,
      }),
    });
    setAuthToken(res.token);
    upsertDeviceVaultEntry(res.user, { expressToken: res.token });
    await bootstrapFromCloud();
    return res.user;
  } catch (err) {
    if (lastSupabaseError) {
      throw lastSupabaseError;
    }
    if (err instanceof CloudAuthError) throw err;
    throw new CloudAuthError(
      err instanceof Error ? err.message : 'E-mail/usuário ou senha incorretos.',
      'AUTH_FAILED'
    );
  }
}

async function snapshotCurrentSupabaseSessionToVault(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    const s = data?.session;
    if (!s?.user?.id || !s.access_token) return;
    const localMatch = readLocalAccountsCache().find((a) => a.id === s.user.id);
    if (localMatch) {
      upsertDeviceVaultEntry(localMatch, {
        accessToken: s.access_token,
        refreshToken: s.refresh_token || undefined,
      });
    }
  } catch {
    // ignore
  }
}

export async function cloudSignInWithOAuth(provider: 'google' | 'apple'): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new CloudAuthError(
      `Login com ${provider === 'google' ? 'Google' : 'Apple'} requer Supabase Auth configurado.`,
      'OAUTH_NOT_CONFIGURED'
    );
  }
  await snapshotCurrentSupabaseSessionToVault();
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
    },
  });
  if (error) {
    const translated = translateSupabaseAuthError(error.message);
    throw new CloudAuthError(translated.text, translated.code);
  }
}

export async function cloudSwitchDeviceAccount(targetUserId: string): Promise<{
  ok: boolean;
  user?: AuthUser;
  requiresReauth?: boolean;
  identifier?: string;
  error?: string;
}> {
  const entry = getDeviceVaultAccounts().find((e) => e.userId === targetUserId);
  if (!entry) {
    return {
      ok: false,
      requiresReauth: true,
      error: 'Sessão não salva neste dispositivo. Faça login para entrar nesta conta.',
    };
  }

  await snapshotCurrentSupabaseSessionToVault();

  if (isSupabaseConfigured && supabase) {
    try {
      const { data: currentData } = await supabase.auth.getSession();
      const currentSession = currentData?.session;
      if (currentSession?.user?.id === targetUserId && currentSession.access_token) {
        const bridged = await bridgeSupabaseSessionToExpress(currentSession.access_token).catch(() => null);
        const profileUser = await ensureSupabaseProfileRow(currentSession.user);
        const merged = mergeSupabaseAndBridgedUser(profileUser, bridged);
        upsertDeviceVaultEntry(merged, {
          accessToken: currentSession.access_token,
          refreshToken: currentSession.refresh_token,
        });
        await bootstrapFromCloud();
        return { ok: true, user: merged };
      }

      if (entry.accessToken && entry.refreshToken) {
        const { data, error } = await supabase.auth.setSession({
          access_token: entry.accessToken,
          refresh_token: entry.refreshToken,
        });
        if (!error && data.user && data.session) {
          const bridged = await bridgeSupabaseSessionToExpress(data.session.access_token).catch(() => null);
          const profileUser = await ensureSupabaseProfileRow(data.user);
          const merged = mergeSupabaseAndBridgedUser(profileUser, bridged);
          upsertDeviceVaultEntry(merged, {
            accessToken: data.session.access_token,
            refreshToken: data.session.refresh_token,
          });
          await bootstrapFromCloud();
          return { ok: true, user: merged };
        }
      }
    } catch (err) {
      if (err instanceof CloudAuthError && err.code === 'ACCOUNT_DELETED') {
        removeDeviceVaultAccount(targetUserId);
        return { ok: false, error: err.message };
      }
    }
  }

  const candidateToken = entry.expressToken || entry.accessToken;
  if (candidateToken) {
    try {
      setAuthToken(candidateToken);
      const meRes = await apiFetch<{ user: AuthUser | null; token?: string | null }>('/api/auth/me');
      if (meRes.user && meRes.user.id === targetUserId) {
        upsertDeviceVaultEntry(meRes.user, {
          expressToken: meRes.token || candidateToken,
          accessToken: entry.accessToken,
        });
        await bootstrapFromCloud();
        return { ok: true, user: meRes.user };
      }
    } catch {
      // fall through to reauth prompt
    }
  }

  clearDeviceVaultTokens(targetUserId);
  return {
    ok: false,
    requiresReauth: true,
    identifier: entry.email || entry.handle,
    error: `Sessão de ${entry.handle} expirou. Informe a senha ou entre novamente para alternar.`,
  };
}

export async function cloudRequestPasswordReset(email: string): Promise<{ message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new CloudAuthError('Informe um endereço de e-mail válido.', 'INVALID_EMAIL');
  }
  if (!isSupabaseConfigured || !supabase) {
    throw new CloudAuthError(
      'Recuperação por e-mail requer o Supabase Auth configurado.',
      'NOT_CONFIGURED'
    );
  }
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: window.location.origin,
  });
  if (error) {
    const translated = translateSupabaseAuthError(error.message);
    throw new CloudAuthError(translated.text, translated.code);
  }
  return {
    message: `Enviamos um link de redefinição para ${cleanEmail}. Confira sua caixa de entrada e a pasta de spam.`,
  };
}

export async function cloudUpdatePassword(newPassword: string): Promise<AuthUser | null> {
  const clean = newPassword.trim();
  if (clean.length < 6) {
    throw new CloudAuthError('A nova senha precisa ter pelo menos 6 caracteres.', 'WEAK_PASSWORD');
  }
  let updatedUser: AuthUser | null = null;
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.auth.updateUser({ password: clean });
    if (error) {
      const translated = translateSupabaseAuthError(error.message);
      throw new CloudAuthError(translated.text, translated.code);
    }
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData?.session?.access_token) {
      updatedUser = await bridgeSupabaseSessionToExpress(sessionData.session.access_token, {
        password: clean,
      });
    }
    if (!updatedUser && data.user) {
      updatedUser = await ensureSupabaseProfileRow(data.user);
    }
  }

  if (inMemoryToken) {
    try {
      await apiFetch('/api/auth/update-password', {
        method: 'POST',
        body: JSON.stringify({ password: clean }),
      });
    } catch {
      // ignore if already synced via bridge
    }
  }
  return updatedUser;
}

export async function cloudLogout(userId?: string): Promise<void> {
  if (userId) clearDeviceVaultTokens(userId);
  if (isSupabaseConfigured && supabase) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  setSupabaseAuthToken(null);
  setAuthToken(null);
}

export async function cloudSearchProfiles(query: string): Promise<AuthUser[]> {
  const q = query.trim().toLowerCase();
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const req = supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS);
      const initialSearch = q
        ? await req.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`).limit(30)
        : await req.limit(30);
      let data = initialSearch.data as SupabaseProfileRow[] | null;
      let error = initialSearch.error;
      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        const fallbackReq = supabase.from('profiles').select(CORE_PUBLIC_PROFILE_COLUMNS);
        const fallbackRes = q
          ? await fallbackReq.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`).limit(30)
          : await fallbackReq.limit(30);
        data = fallbackRes.data as SupabaseProfileRow[] | null;
        error = fallbackRes.error;
      }
      if (!error && data) {
        const nowTs = Date.now();
        const deletedIds = readDeletedAccountIds();
        const badgeOverrides = readBadgeOverrides();
        const modOverrides = readModOverrides();
        return data
          .map((r) => mapSupabaseProfileToUser(r as SupabaseProfileRow, { includeEmail: false }))
          .filter((u) => !deletedIds.has(u.id) && !isLegacyGhostProfileRecord(u))
          .map((u) => {
            const modMut = modOverrides[u.id];
            const badgeMut = badgeOverrides[u.id];
            const nextTier =
              badgeMut && nowTs - badgeMut.savedAt <= MAX_OVERRIDE_AGE_MS
                ? (badgeMut.badgeTier ?? u.badgeTier)
                : u.badgeTier;
            return {
              ...u,
              badgeTier: nextTier,
              verified: nextTier !== 'none',
              role:
                badgeMut && nowTs - badgeMut.savedAt <= MAX_OVERRIDE_AGE_MS
                  ? (badgeMut.role ?? u.role)
                  : u.role,
              ...(modMut && nowTs - modMut.savedAt <= MAX_OVERRIDE_AGE_MS
                ? {
                    ...(modMut.suspended !== undefined ? { suspended: modMut.suspended } : {}),
                    ...(modMut.banned !== undefined ? { banned: modMut.banned } : {}),
                  }
                : {}),
            };
          })
          .filter((u) => !u.suspended && !u.banned);
      }
    } catch {
      // fall back to Express
    }
  }

  try {
    const res = await apiFetch<{ profiles: AuthUser[] }>(
      `/api/profiles/search?q=${encodeURIComponent(q)}`
    );
    const deletedIds = readDeletedAccountIds();
    return (res.profiles || []).filter(
      (u) => !u.suspended && !u.banned && !deletedIds.has(u.id) && !isLegacyGhostProfileRecord(u)
    );
  } catch {
    return [];
  }
}

export async function cloudUpdateProfile(userId: string, patch: Partial<AuthUser>): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const dbPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) dbPatch.display_name = patch.name;
      if (patch.handle !== undefined) dbPatch.username = patch.handle;
      if (patch.avatar !== undefined) dbPatch.avatar_url = patch.avatar;
      if (patch.banner !== undefined) dbPatch.banner_url = patch.banner === '' ? null : patch.banner;
      if (patch.bio !== undefined) dbPatch.bio = patch.bio;
      if (patch.link !== undefined) dbPatch.link = patch.link;
      if (patch.followersList !== undefined) dbPatch.followers_list = patch.followersList;
      if (patch.followingList !== undefined) dbPatch.following_list = patch.followingList;
      if (patch.connections !== undefined) dbPatch.connections = patch.connections;
      if (patch.spotifyActivity !== undefined) dbPatch.spotify_activity = patch.spotifyActivity;
      if (patch.statusBubble !== undefined) dbPatch.status_bubble = patch.statusBubble;
      if (patch.bioSong !== undefined) dbPatch.bio_song = patch.bioSong;
      if (patch.e2eePublicKey !== undefined) dbPatch.e2ee_public_key = patch.e2eePublicKey;
      if (patch.settings !== undefined) dbPatch.settings = patch.settings;
      if (Object.keys(dbPatch).length > 0) {
        const res = await supabase.from('profiles').update(dbPatch).eq('id', userId);
        // Fallback caso o usuário ainda não tenha rodado a migração das colunas extras no SQL Editor
        if (res.error && (res.error.code === '42703' || res.error.code === 'PGRST204')) {
          const corePatch = { ...dbPatch };
          delete corePatch.connections;
          delete corePatch.spotify_activity;
          delete corePatch.status_bubble;
          delete corePatch.bio_song;
          delete corePatch.e2ee_public_key;
          if (Object.keys(corePatch).length > 0) {
            await supabase.from('profiles').update(corePatch).eq('id', userId);
          }
        }
      }
    } catch {
      // fall through
    }
  }

  try {
    await apiFetch(`/api/profiles/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  } catch {
    // ignore offline/unauthenticated
  }
}

export async function cloudToggleFollow(
  targetUserId: string,
  actorId?: string,
  nowFollowing?: boolean
): Promise<void> {
  const key = actorId ? `${actorId}->${targetUserId}` : '';
  if (actorId && key && nowFollowing !== undefined) {
    pendingFollows.set(key, { actorId, targetId: targetUserId, following: nowFollowing });
  }

  try {
    if (actorId && (await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const authUid = authData.user?.id;

        if (UUID_RE.test(actorId) && authUid === actorId) {
          const { data: actorRow } = await supabase
            .from('profiles')
            .select('following_list')
            .eq('id', actorId)
            .maybeSingle();
          const list = Array.isArray(actorRow?.following_list)
            ? (actorRow.following_list as string[])
            : [];
          const shouldFollow =
            nowFollowing !== undefined ? nowFollowing : !list.includes(targetUserId);
          const next = shouldFollow
            ? Array.from(new Set([...list, targetUserId]))
            : list.filter((id) => id !== targetUserId);
          await supabase.from('profiles').update({ following_list: next }).eq('id', actorId);
        }

        if (UUID_RE.test(targetUserId) && authUid === targetUserId) {
          const { data: targetRow } = await supabase
            .from('profiles')
            .select('followers_list')
            .eq('id', targetUserId)
            .maybeSingle();
          const list = Array.isArray(targetRow?.followers_list)
            ? (targetRow.followers_list as string[])
            : [];
          const shouldFollow =
            nowFollowing !== undefined ? nowFollowing : !list.includes(actorId);
          const next = shouldFollow
            ? Array.from(new Set([...list, actorId]))
            : list.filter((id) => id !== actorId);
          await supabase.from('profiles').update({ followers_list: next }).eq('id', targetUserId);
        }
      } catch {
        // ignore
      }
    }

    try {
      await apiFetch(`/api/profiles/${encodeURIComponent(targetUserId)}/follow`, {
        method: 'POST',
        body: JSON.stringify({ actorId }),
      });
    } catch {
      // ignore
    }
  } finally {
    if (key && pendingFollows.get(key)?.following === nowFollowing) {
      window.setTimeout(() => {
        if (pendingFollows.get(key)?.following === nowFollowing) {
          pendingFollows.delete(key);
        }
      }, 1500);
    }
  }
}

async function upsertSupabasePostRow(post: Post): Promise<boolean> {
  if (!supabase || !UUID_RE.test(post.authorId)) return false;
  const payload = {
    id: post.id,
    author_id: post.authorId,
    caption: post.caption,
    kind: post.kind,
    niche: post.niche || null,
    tags: post.tags || [],
    media: post.media || null,
    music: post.music || null,
    audio_track: post.audioTrack || null,
    saved_by_ids: post.savedByIds || [],
  };
  let { error } = await supabase.from('posts').upsert(payload);
  if (error?.code === '23503') {
    const { data: authData } = await supabase.auth.getUser();
    if (authData?.user && authData.user.id === post.authorId) {
      await ensureSupabaseProfileRow(authData.user);
      const retry = await supabase.from('posts').upsert(payload);
      error = retry.error;
    }
  }
  return !error;
}

export async function cloudCreatePost(post: Post): Promise<void> {
  pendingPosts.set(post.id, post);
  pendingDeletedPostIds.delete(post.id);

  const work = (async () => {
    let persisted = false;
    try {
      if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(post.authorId)) {
        try {
          persisted = await upsertSupabasePostRow(post);
          if (persisted) {
            await broadcastChatLive('posts');
          }
        } catch {
          persisted = false;
        }
      }
      try {
        const json = await apiFetch<{ ok?: boolean; mode?: string }>('/api/posts', {
          method: 'POST',
          body: JSON.stringify(post),
        });
        if (json && json.mode !== 'vercel' && json.ok !== false) {
          persisted = true;
        }
      } catch {
        // ignore
      }
    } finally {
      if (persisted) {
        window.setTimeout(() => {
          pendingPosts.delete(post.id);
        }, 10_000);
      } else {
        // Keep in pendingPosts longer and retry once after 5s so videos/Reels never disappear mid-sync
        window.setTimeout(() => {
          if (pendingPosts.has(post.id)) {
            void upsertSupabasePostRow(post).then((ok) => {
              if (ok) {
                void broadcastChatLive('posts');
                window.setTimeout(() => pendingPosts.delete(post.id), 4000);
              }
            });
          }
        }, 5000);
      }
      postCreationPromises.delete(post.id);
    }
  })();

  postCreationPromises.set(post.id, work);
  return work;
}

export async function cloudToggleLike(postId: string, userId: string, nowLiked: boolean): Promise<void> {
  let postMap = pendingLikes.get(postId);
  if (!postMap) {
    postMap = new Map();
    pendingLikes.set(postId, postMap);
  }
  postMap.set(userId, nowLiked);
  setLikeOverride(postId, userId, nowLiked);

  let syncedToSupabase = false;
  try {
    const pendingCreate = postCreationPromises.get(postId);
    if (pendingCreate) await pendingCreate;

    if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(userId)) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const authUser = authData.user;
        if (authUser?.id === userId) {
          if (nowLiked) {
            let { error } = await supabase
              .from('likes')
              .upsert({ post_id: postId, user_id: userId }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });

            if (error?.code === '23503') {
              await ensureSupabaseProfileRow(authUser);
              const localPost = readLocalPostsCache().find((p) => p.id === postId);
              if (localPost && UUID_RE.test(localPost.authorId)) {
                await upsertSupabasePostRow(localPost);
              }
              const retry = await supabase
                .from('likes')
                .upsert({ post_id: postId, user_id: userId }, { onConflict: 'post_id,user_id', ignoreDuplicates: true });
              error = retry.error;
            }
            if (error) {
              const ins = await supabase.from('likes').insert({ post_id: postId, user_id: userId });
              error = ins.error;
            }
            if (!error) syncedToSupabase = true;
          } else {
            const { error } = await supabase.from('likes').delete().eq('post_id', postId).eq('user_id', userId);
            if (!error) syncedToSupabase = true;
          }
        }
      } catch {
        // ignore
      }
    }

    try {
      await apiFetch(`/api/posts/${encodeURIComponent(postId)}/like`, { method: 'POST' });
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      const m = pendingLikes.get(postId);
      if (m && m.get(userId) === nowLiked) {
        m.delete(userId);
        if (m.size === 0) pendingLikes.delete(postId);
      }
      if (syncedToSupabase) {
        clearLikeOverride(postId, userId, nowLiked);
      }
    }, 2500);
  }
}

export async function cloudToggleSave(postId: string): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (uid) {
        const { data: postRow } = await supabase
          .from('posts')
          .select('saved_by_ids')
          .eq('id', postId)
          .maybeSingle();
        if (postRow) {
          const prev = Array.isArray(postRow.saved_by_ids) ? (postRow.saved_by_ids as string[]) : [];
          const next = prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid];
          await supabase.from('posts').update({ saved_by_ids: next }).eq('id', postId);
        }
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/posts/${encodeURIComponent(postId)}/save`, { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudAddComment(
  postId: string,
  comment: PostComment
): Promise<void> {
  const existingPending = pendingComments.get(postId) || [];
  pendingComments.set(postId, [...existingPending, comment]);
  setCommentOverride(postId, comment);

  let syncedToSupabase = false;
  try {
    const pendingCreate = postCreationPromises.get(postId);
    if (pendingCreate) await pendingCreate;

    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const authUser = authData.user;
        const isOfficialComment =
          Boolean(comment.isOfficial) || (comment.handle || '').toLowerCase().startsWith('@synq.');
        const effectiveAuthorId =
          authUser?.id && (authUser.id === comment.authorId || isOfficialComment)
            ? authUser.id
            : null;

        if (effectiveAuthorId) {
          const basePayload = {
            id: comment.id,
            post_id: postId,
            author_id: effectiveAuthorId,
            author_name: comment.author,
            author_handle: comment.handle,
            text: comment.text,
            likes: comment.likes || 0,
          };
          let { error } = await supabase.from('comments').insert({
            ...basePayload,
            liked_by_ids: comment.likedByIds || [],
          });

          if (error && (error.code === '42703' || error.code === 'PGRST204')) {
            const fallbackRes = await supabase.from('comments').insert(basePayload);
            error = fallbackRes.error;
          }

          if (error?.code === '23503') {
            if (authUser) await ensureSupabaseProfileRow(authUser);
            const localPost = readLocalPostsCache().find((p) => p.id === postId);
            if (localPost && UUID_RE.test(localPost.authorId)) {
              await upsertSupabasePostRow(localPost);
            }
            const retry = await supabase.from('comments').insert({
              ...basePayload,
              liked_by_ids: comment.likedByIds || [],
            });
            error = retry.error;
            if (error && (error.code === '42703' || error.code === 'PGRST204')) {
              const retryBase = await supabase.from('comments').insert(basePayload);
              error = retryBase.error;
            }
          }

          if (!error) syncedToSupabase = true;
        }
      } catch {
        // ignore
      }
    }

    try {
      await apiFetch(`/api/posts/${encodeURIComponent(postId)}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          id: comment.id,
          text: comment.text,
          authorAvatar: comment.authorAvatar,
          authorVerified: comment.authorVerified,
          authorBadgeTier: comment.authorBadgeTier,
          isOfficial: comment.isOfficial,
        }),
      });
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      const list = pendingComments.get(postId);
      if (list) {
        const filtered = list.filter((c) => c.id !== comment.id);
        if (filtered.length > 0) pendingComments.set(postId, filtered);
        else pendingComments.delete(postId);
      }
      if (syncedToSupabase) {
        clearCommentOverride(comment.id);
      }
    }, 3500);
  }
}

export async function cloudToggleCommentLike(
  postId: string,
  commentId: string,
  userId: string,
  liked: boolean,
  likes: number,
  likedByIds: string[]
): Promise<void> {
  const key = `${postId}:${commentId}:${userId}`;
  pendingCommentLikes.set(key, { postId, commentId, userId, liked, likes, likedByIds });
  setCommentLikeOverride({ postId, commentId, userId, liked });

  let syncedToSupabase = false;
  try {
    const pendingCreate = postCreationPromises.get(postId);
    if (pendingCreate) await pendingCreate;

    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        if (authData.user?.id) {
          let { error } = await supabase
            .from('comments')
            .update({ likes, liked_by_ids: likedByIds })
            .eq('id', commentId);
          if (error && (error.code === '42703' || error.code === 'PGRST204')) {
            const fallback = await supabase.from('comments').update({ likes }).eq('id', commentId);
            error = fallback.error;
          }
          if (!error) syncedToSupabase = true;
        }
      } catch {
        // ignore
      }
    }

    try {
      await apiFetch(
        `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
        { method: 'POST' }
      );
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      if (pendingCommentLikes.get(key)?.liked === liked) {
        pendingCommentLikes.delete(key);
      }
      if (syncedToSupabase) {
        clearCommentLikeOverride(postId, commentId, userId, liked);
      }
    }, 2500);
  }
}

export async function cloudDeleteComment(postId: string, commentId: string): Promise<void> {
  pendingDeletedCommentIds.add(commentId);
  addDeletedCommentId(commentId);
  clearCommentOverride(commentId);

  const pendingList = pendingComments.get(postId);
  if (pendingList) {
    const filtered = pendingList.filter((c) => c.id !== commentId);
    if (filtered.length > 0) pendingComments.set(postId, filtered);
    else pendingComments.delete(postId);
  }

  const pendingCreate = postCreationPromises.get(postId);
  if (pendingCreate) await pendingCreate;

  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      await supabase.from('comments').delete().eq('id', commentId);
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    });
  } catch {
    // ignore
  }
}

export async function cloudDeletePost(postId: string): Promise<void> {
  pendingDeletedPostIds.add(postId);
  pendingPosts.delete(postId);
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('posts').delete().eq('id', postId);
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
  } catch {
    // ignore
  }
}

export async function cloudAddStory(story: StoryItem): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('stories').insert({
        id: story.id,
        author_id: story.authorId,
        caption: story.caption,
        media: story.media,
        music: story.music || null,
        viewed_by_ids: story.viewedByIds || [],
      });
    } catch {
      // ignore if stories table not created yet
    }
  }
  try {
    await apiFetch('/api/stories', { method: 'POST', body: JSON.stringify(story) });
  } catch {
    // ignore
  }
}

export async function cloudViewStory(storyId: string): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (uid) {
        const { data: row } = await supabase
          .from('stories')
          .select('viewed_by_ids')
          .eq('id', storyId)
          .maybeSingle();
        const existing = Array.isArray(row?.viewed_by_ids) ? (row.viewed_by_ids as string[]) : [];
        if (!existing.includes(uid)) {
          await supabase
            .from('stories')
            .update({ viewed_by_ids: [...existing, uid] })
            .eq('id', storyId);
        }
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/stories/${encodeURIComponent(storyId)}/view`, { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudDeleteStory(storyId: string): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('stories').delete().eq('id', storyId);
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/stories/${encodeURIComponent(storyId)}`, { method: 'DELETE' });
  } catch {
    // ignore
  }
}

export async function cloudAddHighlight(hl: ProfileHighlight): Promise<void> {
  pendingDeletedHighlightIds.delete(hl.id);
  pendingHighlights.set(hl.id, hl);
  try {
    if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(hl.ownerId)) {
      try {
        await supabase.from('highlights').upsert({
          id: hl.id,
          owner_id: hl.ownerId,
          title: hl.title,
          cover_url: hl.coverUrl || '',
          music: hl.music || null,
          items: hl.items || [],
          updated_at: new Date().toISOString(),
        });
      } catch {
        // ignore if highlights table not yet created
      }
    }
    try {
      await apiFetch('/api/highlights', { method: 'POST', body: JSON.stringify(hl) });
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      pendingHighlights.delete(hl.id);
    }, 10_000);
  }
}

export async function cloudUpdateHighlight(hl: ProfileHighlight): Promise<void> {
  pendingHighlights.set(hl.id, hl);
  try {
    if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(hl.ownerId)) {
      try {
        await supabase
          .from('highlights')
          .update({
            title: hl.title,
            cover_url: hl.coverUrl || '',
            music: hl.music || null,
            items: hl.items || [],
            updated_at: new Date().toISOString(),
          })
          .eq('id', hl.id);
      } catch {
        // ignore
      }
    }
  } finally {
    window.setTimeout(() => {
      pendingHighlights.delete(hl.id);
    }, 8_000);
  }
}

export async function cloudDeleteHighlight(highlightId: string): Promise<void> {
  pendingHighlights.delete(highlightId);
  addDeletedHighlightId(highlightId);
  try {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        await supabase.from('highlights').delete().eq('id', highlightId);
      } catch {
        // ignore
      }
    }
    try {
      await apiFetch(`/api/highlights/${encodeURIComponent(highlightId)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      pendingDeletedHighlightIds.delete(highlightId);
    }, 10_000);
  }
}

async function broadcastLiveEvent(
  event: 'chat_sync' | 'chat_message_delta' | 'profile_badge_delta',
  payload: Record<string, unknown>
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    if (activeChatLiveChannel && activeChatLiveChannel.state === 'joined') {
      await activeChatLiveChannel.send({
        type: 'broadcast',
        event,
        payload,
      });
      return;
    }
    const existing = supabase
      .getChannels()
      .find((c) => c.topic === 'realtime:synq-chat-live');
    if (existing) {
      if (existing.state === 'joined') {
        await existing.send({
          type: 'broadcast',
          event,
          payload,
        });
        return;
      }
      if (existing.state === 'joining') {
        const readState = (): string => existing.state;
        const deadline = Date.now() + 1500;
        while (Date.now() < deadline && readState() === 'joining') {
          await new Promise((r) => window.setTimeout(r, 50));
        }
        if (readState() === 'joined') {
          await existing.send({
            type: 'broadcast',
            event,
            payload,
          });
        }
        return;
      }
      if (existing.state === 'closed' || existing.state === 'errored') {
        await safeRemoveCloudChannel(existing);
      } else {
        return;
      }
    }
    const tempChan = supabase.channel('synq-chat-live', {
      config: { broadcast: { self: false } },
    });
    await new Promise<void>((resolve) => {
      let done = false;
      let cleaned = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      const cleanupTemp = () => {
        if (cleaned) return;
        cleaned = true;
        if (activeChatLiveChannel !== tempChan) {
          void safeRemoveCloudChannel(tempChan);
        }
      };
      const timer = window.setTimeout(() => {
        cleanupTemp();
        finish();
      }, 2000);
      tempChan.subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          try {
            await tempChan.send({
              type: 'broadcast',
              event,
              payload,
            });
          } catch {
            // ignore
          } finally {
            window.clearTimeout(timer);
            window.setTimeout(() => {
              cleanupTemp();
            }, 350);
            finish();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          window.clearTimeout(timer);
          cleanupTemp();
          finish();
        } else if (status === 'CLOSED') {
          cleaned = true;
          window.clearTimeout(timer);
          finish();
        }
      });
    });
  } catch {
    // ignore
  }
}

async function broadcastChatLive(scope: string): Promise<void> {
  await broadcastLiveEvent('chat_sync', { scope, ts: Date.now() });
}

export async function cloudCreateDm(
  peerId: string,
  chatIdOverride?: string,
  threadSnapshot?: ChatThread
): Promise<void> {
  const effectiveChatId = chatIdOverride || threadSnapshot?.id || '';
  if (effectiveChatId) {
    clearChatDeletedOverride(effectiveChatId, threadSnapshot?.ownerId);
  }
  if (threadSnapshot) {
    pendingChats.set(threadSnapshot.id, threadSnapshot);
  }
  const createPromise = (async () => {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const uid = authData.user?.id;
        if (uid) {
          const sorted = [uid, peerId].sort();
          const chatId = effectiveChatId || makeDmChatId(uid, peerId);
          clearChatDeletedOverride(chatId, uid);
          await supabase.from('chats').upsert({
            id: chatId,
            is_group: false,
            is_official: false,
            owner_id: uid,
            title: 'Mensagem Direta',
            participant_ids: sorted,
          });
          await broadcastChatLive('chats');
        }
      } catch {
        // ignore
      }
      return;
    }
    try {
      await apiFetch('/api/chats/dm', {
        method: 'POST',
        body: JSON.stringify({
          peerId,
          chatId: effectiveChatId || undefined,
          peer: threadSnapshot
            ? {
                name: threadSnapshot.peerName,
                handle: threadSnapshot.peerHandle,
                avatar: threadSnapshot.peerAvatar,
              }
            : undefined,
        }),
      });
    } catch {
      // ignore
    }
  })();

  if (effectiveChatId) {
    chatCreationPromises.set(effectiveChatId, createPromise);
  }
  try {
    await createPromise;
  } finally {
    if (effectiveChatId) {
      window.setTimeout(() => {
        if (chatCreationPromises.get(effectiveChatId) === createPromise) {
          chatCreationPromises.delete(effectiveChatId);
        }
        pendingChats.delete(effectiveChatId);
      }, 4000);
    }
  }
}

export async function cloudCreateGroup(
  title: string,
  memberIds: string[],
  groupIdOverride?: string,
  threadSnapshot?: ChatThread
): Promise<void> {
  const groupId = groupIdOverride || `grp-${Date.now()}`;
  clearChatDeletedOverride(groupId, threadSnapshot?.ownerId);
  if (threadSnapshot) {
    pendingChats.set(groupId, threadSnapshot);
  }
  const createPromise = (async () => {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const uid = authData.user?.id;
        if (uid) {
          const participants = Array.from(new Set([uid, ...memberIds]));
          await supabase.from('chats').upsert({
            id: groupId,
            is_group: true,
            is_official: false,
            owner_id: uid,
            title,
            participant_ids: participants,
          });
          await broadcastChatLive('chats');
        }
      } catch {
        // ignore
      }
      return;
    }
    try {
      await apiFetch('/api/chats/group', {
        method: 'POST',
        body: JSON.stringify({ id: groupId, title, memberIds }),
      });
    } catch {
      // ignore
    }
  })();

  chatCreationPromises.set(groupId, createPromise);
  try {
    await createPromise;
  } finally {
    window.setTimeout(() => {
      if (chatCreationPromises.get(groupId) === createPromise) {
        chatCreationPromises.delete(groupId);
      }
      pendingChats.delete(groupId);
    }, 4000);
  }
}

export async function cloudSendMessage(
  chatId: string,
  senderId: string,
  senderName: string,
  text: string,
  media?: PreparedMedia,
  msgId?: string
): Promise<void> {
  clearChatDeletedOverride(chatId, senderId);
  const resolvedMsgId = msgId || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const localChat = readLocalChatsCache().find((c) => c.id === chatId);
  const senderAcc = readLocalAccountsCache().find((a) => a.id === senderId);
  const isDm = Boolean(!localChat?.isGroup && !localChat?.isOfficial && chatId !== 'thread-official');

  let payloadText = text;
  let encrypted = false;
  if (isDm && text.trim()) {
    await ensureUserE2eeKeyPair(senderId);
    const peerId = resolvePeerIdForDmChat(chatId, senderId, senderId, localChat?.participantIds);
    const peerPub = await resolvePeerE2eePublicKey(peerId);
    if (peerPub) {
      const encResult = await encryptMessageText(senderId, peerPub, text);
      payloadText = encResult.payloadText;
      encrypted = encResult.encrypted;
    }
  }

  // Keep plaintext in local pendingMessages cache while network payload is E2EE encrypted
  const optimisticLocalMsg: ChatMessage = {
    id: resolvedMsgId,
    senderId,
    senderName,
    text,
    media,
    encrypted,
    status: 'sending',
    createdAt: Date.now(),
  };
  const existingPending = pendingMessages.get(chatId) || [];
  pendingMessages.set(chatId, [...existingPending, optimisticLocalMsg]);

  const networkMsg: ChatMessage = {
    ...optimisticLocalMsg,
    text: payloadText,
    status: 'sent',
  };

  const deltaPayload: Record<string, unknown> = {
    chatId,
    message: networkMsg,
    threadMeta: {
      isGroup: Boolean(localChat?.isGroup),
      isOfficial: Boolean(localChat?.isOfficial || chatId === 'thread-official'),
      ownerId: localChat?.ownerId || senderId,
      participantIds: localChat?.participantIds || [senderId],
      title: localChat?.isGroup ? localChat?.peerName : undefined,
      senderHandle: senderAcc?.handle,
      senderAvatar: senderAcc?.avatar,
    },
  };

  const canBroadcastInlineMedia =
    !optimisticLocalMsg.media ||
    !optimisticLocalMsg.media.dataUrl ||
    optimisticLocalMsg.media.dataUrl.length <= 18_000;
  if (canBroadcastInlineMedia) {
    void broadcastLiveEvent('chat_message_delta', deltaPayload);
  }

  try {
    const pendingChatCreate = chatCreationPromises.get(chatId);
    if (pendingChatCreate) await pendingChatCreate;

    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { data: authData } = await supabase.auth.getUser();
        const authUser = authData.user;
        const effectiveSenderId =
          authUser?.id && (authUser.id === senderId || !UUID_RE.test(senderId))
            ? authUser.id
            : UUID_RE.test(senderId)
              ? senderId
              : authUser?.id;

        if (!effectiveSenderId) {
          updateChatMessageStatus(chatId, resolvedMsgId, 'error');
          return;
        }

        let { error } = await supabase.from('chat_messages').insert({
          id: resolvedMsgId,
          chat_id: chatId,
          sender_id: effectiveSenderId,
          sender_name: senderName,
          text: payloadText,
          media: media || null,
        });

        if (error?.code === '23503') {
          if (authUser) await ensureSupabaseProfileRow(authUser);
          const fallbackParticipants = localChat?.participantIds?.length
            ? Array.from(new Set(localChat.participantIds))
            : [effectiveSenderId];
          await supabase.from('chats').upsert({
            id: chatId,
            is_group: Boolean(localChat?.isGroup),
            is_official: Boolean(localChat?.isOfficial),
            owner_id: UUID_RE.test(localChat?.ownerId || '') ? localChat?.ownerId : effectiveSenderId,
            title: localChat?.peerName || 'Mensagem Direta',
            participant_ids: fallbackParticipants,
          });
          const retry = await supabase.from('chat_messages').insert({
            id: resolvedMsgId,
            chat_id: chatId,
            sender_id: effectiveSenderId,
            sender_name: senderName,
            text: payloadText,
            media: media || null,
          });
          error = retry.error;
        }

        if (!error) {
          updateChatMessageStatus(chatId, resolvedMsgId, 'sent', { encrypted });
          if (!canBroadcastInlineMedia) {
            void broadcastChatLive('chats');
          } else {
            void broadcastLiveEvent('chat_message_delta', {
              ...deltaPayload,
              message: {
                ...networkMsg,
                senderId: effectiveSenderId,
              },
            });
          }
        } else {
          updateChatMessageStatus(chatId, resolvedMsgId, 'error');
        }
      } catch {
        updateChatMessageStatus(chatId, resolvedMsgId, 'error');
      }
      return;
    }

    try {
      await apiFetch(`/api/chats/${encodeURIComponent(chatId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ id: resolvedMsgId, text: payloadText, media }),
      });
      updateChatMessageStatus(chatId, resolvedMsgId, 'sent', { encrypted });
    } catch {
      updateChatMessageStatus(chatId, resolvedMsgId, 'error');
    }
  } finally {
    window.setTimeout(() => {
      const list = pendingMessages.get(chatId);
      if (list) {
        const next = list.filter((m) => m.id !== resolvedMsgId);
        if (next.length > 0) pendingMessages.set(chatId, next);
        else pendingMessages.delete(chatId);
      }
    }, 4000);
  }
}

export async function cloudPatchChat(chatId: string, patch: Record<string, unknown>): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const dbPatch: Record<string, unknown> = {};
      if (patch.peerName !== undefined) dbPatch.title = patch.peerName;
      if (patch.participantIds !== undefined) dbPatch.participant_ids = patch.participantIds;
      if (Object.keys(dbPatch).length > 0) {
        await supabase.from('chats').update(dbPatch).eq('id', chatId);
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  } catch {
    // ignore
  }
}

export async function cloudDeleteChatMessage(chatId: string, msgId: string): Promise<void> {
  if (!chatId || !msgId) return;
  addDeletedMessageId(msgId);
  const existingPending = pendingMessages.get(chatId);
  if (existingPending) {
    const next = existingPending.filter((m) => m.id !== msgId);
    if (next.length > 0) pendingMessages.set(chatId, next);
    else pendingMessages.delete(chatId);
  }

  try {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        await supabase.from('chat_messages').delete().eq('id', msgId).eq('chat_id', chatId);
        await broadcastChatLive('chats');
      } catch {
        // ignore
      }
      return;
    }
    try {
      await apiFetch(`/api/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(msgId)}`, {
        method: 'DELETE',
      });
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      pendingDeletedMessageIds.delete(msgId);
    }, 10_000);
  }
}

export async function cloudDeleteChat(chatId: string, userId?: string): Promise<void> {
  if (!chatId || chatId === 'thread-official') return;

  pendingChats.delete(chatId);
  pendingMessages.delete(chatId);
  pendingDeletedChatIds.add(chatId);
  setChatDeletedOverride(chatId, userId, Date.now());

  try {
    const pendingCreate = chatCreationPromises.get(chatId);
    if (pendingCreate) {
      await pendingCreate;
    }

    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        await supabase.from('chat_messages').delete().eq('chat_id', chatId);
        await supabase.from('chats').delete().eq('id', chatId).eq('is_official', false);
        await broadcastChatLive('chats');
      } catch {
        // ignore
      }
      return;
    }

    try {
      await apiFetch(`/api/chats/${encodeURIComponent(chatId)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
  } finally {
    window.setTimeout(() => {
      pendingDeletedChatIds.delete(chatId);
    }, 8000);
  }
}

export async function cloudMarkChatRead(chatId: string): Promise<void> {
  try {
    await apiFetch(`/api/chats/${encodeURIComponent(chatId)}/read`, { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudUpsertNote(note: ChatNote): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('chat_notes').upsert({
        user_id: note.userId,
        text: note.text,
        music: note.music || null,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/notes', { method: 'POST', body: JSON.stringify(note) });
  } catch {
    // ignore
  }
}

export async function cloudDeleteNote(): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const { data } = await supabase.auth.getUser();
      if (data.user?.id) {
        await supabase.from('chat_notes').delete().eq('user_id', data.user.id);
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/notes', { method: 'DELETE' });
  } catch {
    // ignore
  }
}

function normalizeWatchPartyMessages(
  raw: unknown
): WatchPartyState['messages'] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((m) => ({
      id: String(m.id || `wpm-${Date.now()}`),
      sender: String(m.sender || m.senderName || 'Usuário'),
      text: String(m.text || ''),
      createdAt: Number(m.createdAt) || Date.now(),
    }));
}

export async function cloudFetchWatchParty(roomId: string): Promise<WatchPartyState | null> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data, error } = await supabase
        .from('watch_party_rooms')
        .select('*')
        .eq('room_id', roomId)
        .maybeSingle();
      if (!error) {
        if (!data) return null;
        return {
          roomId: String(data.room_id),
          videoUrl: String(data.video_url || ''),
          title: String(data.title || 'Sala Cinema SYNQ'),
          playing: Boolean(data.playing),
          currentTime: Number(data.playback_time || 0),
          updatedAt: new Date(String(data.updated_at || Date.now())).getTime(),
          roomShutdown: Boolean(data.room_shutdown),
          messages: normalizeWatchPartyMessages(data.messages),
        };
      }
    } catch {
      return null;
    }
    return null;
  }
  try {
    const res = await apiFetch<{ state: WatchPartyState }>(`/api/watch-party/${encodeURIComponent(roomId)}`);
    return res.state;
  } catch {
    return null;
  }
}

export async function cloudSaveWatchParty(state: WatchPartyState): Promise<void> {
  if (state.videoUrl.startsWith('blob:')) return;
  const safeOwnerId = state.ownerId && UUID_RE.test(state.ownerId) ? state.ownerId : null;

  if (isSupabaseConfigured && supabase) {
    try {
      const liveChan = activeWatchPartyChannels.get(state.roomId);
      if (liveChan && liveChan.state === 'joined') {
        pendingWatchPartyBroadcasts.delete(state.roomId);
        void liveChan.send({
          type: 'broadcast',
          event: 'wp_state',
          payload: { senderClientId: WATCH_PARTY_CLIENT_ID, state },
        });
      } else {
        pendingWatchPartyBroadcasts.set(state.roomId, state);
      }
    } catch {
      // ignore broadcast send error
    }
  }

  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { error } = await supabase.from('watch_party_rooms').upsert(
        {
          room_id: state.roomId,
          video_url: state.videoUrl,
          title: state.title,
          playing: state.playing,
          playback_time: state.currentTime,
          owner_id: safeOwnerId,
          room_shutdown: Boolean(state.roomShutdown),
          messages: state.messages,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'room_id' }
      );
      if (!error) return;
    } catch {
      // fall through only if upsert throws
    }
    return;
  }

  try {
    await apiFetch(`/api/watch-party/${encodeURIComponent(state.roomId)}`, {
      method: 'PUT',
      body: JSON.stringify(state),
    });
  } catch {
    // ignore
  }
}

export async function cloudCreateRequest(
  input: {
    id?: string;
    title: string;
    category: 'Movie' | 'Series' | 'Anime';
    note: string;
    authorId?: string;
    authorHandle?: string;
    upvoterIds?: string[];
  }
): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id || input.authorId;
      await supabase.from('community_requests').upsert({
        id: input.id || `req-${Date.now()}`,
        title: input.title,
        category: input.category,
        note: input.note,
        author_id: uid && UUID_RE.test(uid) ? uid : null,
        author_handle: input.authorHandle || '@synq',
        upvoter_ids: input.upvoterIds || (uid ? [uid] : []),
        status: 'Pending',
      });
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/requests', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudUpvoteRequest(requestId: string, upvoterIds?: string[]): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase && Array.isArray(upvoterIds)) {
    try {
      await supabase
        .from('community_requests')
        .update({ upvoter_ids: upvoterIds })
        .eq('id', requestId);
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/requests/${encodeURIComponent(requestId)}/upvote`, { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudSubmitReport(input: Record<string, unknown>): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const repId = String(input.id || `rep-${Date.now()}`);
      const reporterId = String(input.reporterId || '');
      await supabase.from('reports').upsert({
        id: repId,
        reporter_id: UUID_RE.test(reporterId) ? reporterId : null,
        reporter_handle: String(input.reporterHandle || ''),
        target_type: String(input.targetType || 'post'),
        target_id: String(input.targetId || ''),
        target_user_id: String(input.targetUserId || ''),
        target_handle: String(input.targetHandle || ''),
        reason: String(input.reason || 'Violação das diretrizes'),
        content_preview: String(input.contentPreview || ''),
        status: String(input.status || 'open'),
      });
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/reports', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudPublishAnnouncement(input: {
  id?: string;
  title: string;
  body: string;
  tag: string;
  videoUrl?: string;
}): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      await supabase.from('official_announcements').upsert({
        id: input.id || `ann-${Date.now()}`,
        title: input.title,
        body: input.body,
        tag: input.tag || 'Announcement',
        video_url: input.videoUrl || null,
      });
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/announcements', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudAddNotification(notification: NotificationItem): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase && notification.recipientId && UUID_RE.test(notification.recipientId)) {
    try {
      await supabase.from('notifications').upsert({
        id: notification.id,
        recipient_id: notification.recipientId,
        actor_id: notification.actorId,
        actor_handle: notification.actorHandle,
        actor_name: notification.actorName,
        category: notification.category,
        text: notification.text,
        target_id: notification.targetId || null,
        read: Boolean(notification.read),
      });
    } catch {
      // ignore
    }
  }
}

export async function cloudMarkNotificationsRead(): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data } = await supabase.auth.getUser();
      if (data.user?.id) {
        await supabase
          .from('notifications')
          .update({ read: true })
          .eq('recipient_id', data.user.id);
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/notifications/read', { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudSentinelaShutdown(input: Record<string, unknown>): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      await supabase.from('sentinela_alerts').upsert({
        id: String(input.id || `sent-${Date.now()}`),
        code: String(input.code || 'CRITICAL_CSAM'),
        timestamp: String(input.timestamp || new Date().toISOString()),
        room_id: String(input.roomId || ''),
        room_title: String(input.roomTitle || ''),
        offending_link: String(input.offendingLink || ''),
        detected_trigger: String(input.detectedTrigger || 'link'),
        reason: String(input.reason || ''),
        room_owner: input.roomOwner || {},
        uploader: input.uploader || {},
        participants: Array.isArray(input.participants) ? input.participants : [],
        status: String(input.status || 'active_freeze'),
      });
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/sentinela/shutdown', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudLoadUserAddons(): Promise<unknown[] | null> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (!uid) return null;
      const { data, error } = await supabase
        .from('user_addons')
        .select('addons')
        .eq('user_id', uid)
        .maybeSingle();
      if (!error && Array.isArray(data?.addons)) {
        return data.addons as unknown[];
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export async function cloudSyncUserAddons(addons: unknown[]): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (!uid) return;
      await supabase.from('user_addons').upsert({
        user_id: uid,
        addons,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // ignore
    }
  }
}

export async function cloudAdminAction(
  action: string,
  payload?: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  let rpcOk = false;
  let lastError: string | undefined;
  const targetId = payload?.targetUserId ? String(payload.targetUserId) : '';
  const requiresCloudProfileSync =
    Boolean(targetId) &&
    UUID_RE.test(targetId) &&
    (action === 'set_badge' ||
      action === 'set_role' ||
      action === 'suspend_user' ||
      action === 'ban_user' ||
      action === 'warn_user' ||
      action === 'delete_user');

  let issuedBadgeTier: VerificationTier | undefined;
  if (action === 'set_badge' && targetId) {
    const tier = String(payload?.tier || 'none') as VerificationTier;
    const safeTier: VerificationTier = tier === 'platinum' ? 'gold' : tier;
    issuedBadgeTier = safeTier;
    setBadgeOverride(targetId, { badgeTier: safeTier });
    if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(targetId)) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData?.session?.access_token) {
        setSupabaseAuthToken(sessionData.session.access_token);
      }
      try {
        const { error } = await supabase.rpc('admin_set_badge_tier', {
          target_user_id: targetId,
          new_tier: safeTier,
        });
        if (!error) {
          const { data: verifiedRow } = await supabase
            .from('profiles')
            .select('id,badge_tier,is_verified')
            .eq('id', targetId)
            .maybeSingle();
          if (verifiedRow?.badge_tier === safeTier) {
            rpcOk = true;
          } else {
            lastError = 'O selo não foi confirmado no banco; tentando atualização direta...';
          }
        } else {
          lastError = error.message;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      if (!rpcOk) {
        try {
          const { data: updatedRow, error: directError } = await supabase
            .from('profiles')
            .update({
              badge_tier: safeTier,
              is_verified: safeTier !== 'none',
            })
            .eq('id', targetId)
            .select('id,badge_tier,is_verified')
            .maybeSingle();
          if (!directError && updatedRow?.badge_tier === safeTier) {
            rpcOk = true;
            lastError = undefined;
          } else if (directError) {
            lastError = directError.message;
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
        }
      }

      if (rpcOk) {
        await Promise.allSettled([
          broadcastLiveEvent('profile_badge_delta', { userId: targetId, badgeTier: safeTier }),
          broadcastChatLive('profiles'),
        ]);
      }
    }
  } else if (action === 'set_role' && targetId) {
    const role = payload?.role === 'moderator' ? 'moderator' : 'user';
    setBadgeOverride(targetId, { role });
    if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(targetId)) {
      try {
        const { error } = await supabase.rpc('admin_set_user_role', {
          target_user_id: targetId,
          new_role: role,
        });
        if (!error) {
          rpcOk = true;
        } else {
          lastError = error.message;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      if (!rpcOk) {
        try {
          const { data: updatedRow, error: directError } = await supabase
            .from('profiles')
            .update({ role })
            .eq('id', targetId)
            .select('id,role')
            .maybeSingle();
          if (!directError && updatedRow?.role === role) {
            rpcOk = true;
            lastError = undefined;
          } else if (directError) {
            lastError = directError.message;
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
        }
      }

      if (rpcOk) {
        await broadcastChatLive('profiles');
      }
    }
  } else if (
    (action === 'suspend_user' || action === 'ban_user' || action === 'warn_user' || action === 'delete_user') &&
    targetId
  ) {
    const reason = String(payload?.reason || '');
    let rpcAction: 'suspend' | 'unsuspend' | 'ban' | 'warn' | 'delete' = 'suspend';

    if (action === 'suspend_user') {
      const isSuspended = Boolean(payload?.suspended);
      rpcAction = isSuspended ? 'suspend' : 'unsuspend';
      setModOverride(targetId, {
        suspended: isSuspended,
        banned: false,
        suspendedReason: isSuspended ? reason || 'Conta suspensa pela administração.' : '',
      });
    } else if (action === 'ban_user') {
      rpcAction = 'ban';
      setModOverride(targetId, {
        suspended: true,
        banned: true,
        suspendedReason: reason || 'Conta banida permanentemente pelo Fundador.',
      });
    } else if (action === 'warn_user') {
      rpcAction = 'warn';
      setModOverride(targetId, {
        warningMessage: reason || 'Aviso oficial da administração SYNQ.',
        warningAt: Date.now(),
      });
    } else if (action === 'delete_user') {
      rpcAction = 'delete';
      addDeletedAccountId(targetId);
      removeDeviceVaultAccount(targetId);
    }

    if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(targetId)) {
      try {
        const { error } = await supabase.rpc('admin_moderate_user', {
          target_user_id: targetId,
          action_type: rpcAction,
          reason,
        });
        if (!error) {
          rpcOk = true;
        } else {
          lastError = error.message;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }

      if (!rpcOk) {
        try {
          if (rpcAction === 'suspend' || rpcAction === 'unsuspend') {
            const isSusp = rpcAction === 'suspend';
            const cleanReason = reason.trim() || 'Conta suspensa pela administração.';
            const { data: updatedRow, error: directErr } = await supabase
              .from('profiles')
              .update({
                suspended: isSusp,
                banned: false,
                suspended_reason: isSusp ? cleanReason : null,
              })
              .eq('id', targetId)
              .select('id,suspended')
              .maybeSingle();
            if (!directErr && updatedRow?.id === targetId && updatedRow.suspended === isSusp) {
              if (!isSusp) {
                await supabase.from('account_bans').delete().eq('id', targetId);
              }
              rpcOk = true;
              lastError = undefined;
            } else if (directErr) {
              lastError = directErr.message;
            }
          } else if (rpcAction === 'ban') {
            const cleanReason = reason.trim() || 'Conta banida permanentemente pela administração.';
            const { data: updatedRow, error: directErr } = await supabase
              .from('profiles')
              .update({
                suspended: true,
                banned: true,
                suspended_reason: cleanReason,
              })
              .eq('id', targetId)
              .select('id,email,banned')
              .maybeSingle();
            if (!directErr && updatedRow?.id === targetId && updatedRow.banned === true) {
              await supabase.from('account_bans').upsert({
                id: targetId,
                email: updatedRow.email || null,
                action_type: 'banned',
                reason: cleanReason,
              });
              rpcOk = true;
              lastError = undefined;
            } else if (directErr) {
              lastError = directErr.message;
            }
          } else if (rpcAction === 'warn') {
            const cleanReason = reason.trim() || 'Aviso oficial da administração SYNQ.';
            const { data: updatedRow, error: directErr } = await supabase
              .from('profiles')
              .update({
                warning_message: cleanReason,
                warning_at: new Date().toISOString(),
              })
              .eq('id', targetId)
              .select('id,warning_message')
              .maybeSingle();
            if (!directErr && updatedRow?.id === targetId) {
              rpcOk = true;
              lastError = undefined;
            } else if (directErr) {
              lastError = directErr.message;
            }
          } else if (rpcAction === 'delete') {
            const cleanReason = reason.trim() || 'Conta excluída permanentemente pela administração.';
            const { data: targetRow } = await supabase
              .from('profiles')
              .select('id,email,is_founder')
              .eq('id', targetId)
              .maybeSingle();
            if (!targetRow?.is_founder) {
              await supabase.from('account_bans').upsert({
                id: targetId,
                email: targetRow?.email || null,
                action_type: 'deleted',
                reason: cleanReason,
              });
              await supabase.from('comments').delete().eq('author_id', targetId);
              await supabase.from('likes').delete().eq('user_id', targetId);
              await supabase
                .from('follows')
                .delete()
                .or(`follower_id.eq.${targetId},following_id.eq.${targetId}`);
              await supabase.from('stories').delete().eq('author_id', targetId);
              await supabase.from('chat_notes').delete().eq('user_id', targetId);
              await supabase.from('posts').delete().eq('author_id', targetId);
              await supabase.from('chat_messages').delete().eq('sender_id', targetId);
              const { data: deletedRow, error: delErr } = await supabase
                .from('profiles')
                .delete()
                .eq('id', targetId)
                .select('id')
                .maybeSingle();
              if (!delErr && deletedRow?.id === targetId) {
                rpcOk = true;
                lastError = undefined;
              } else if (delErr) {
                lastError = delErr.message;
              }
            }
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
        }
      }

      if (rpcOk) {
        await broadcastChatLive('profiles');
      }
    }
  } else if (action === 'resolve_report' && payload?.reportId) {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const nextStatus = payload.resolution === 'dismiss' ? 'dismissed' : 'resolved';
        const { error } = await supabase
          .from('reports')
          .update({ status: nextStatus })
          .eq('id', String(payload.reportId));
        if (!error) rpcOk = true;
      } catch {
        // ignore
      }
    }
  } else if (action === 'update_request_status' && payload?.requestId) {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { error } = await supabase
          .from('community_requests')
          .update({ status: String(payload.status || 'Pending') })
          .eq('id', String(payload.requestId));
        if (!error) rpcOk = true;
      } catch {
        // ignore
      }
    }
  } else if (action === 'ban_sentinela' && payload?.alertId) {
    if ((await isSupabaseSchemaReady()) && supabase) {
      try {
        const { error } = await supabase
          .from('sentinela_alerts')
          .update({ status: 'banned' })
          .eq('id', String(payload.alertId));
        if (!error) rpcOk = true;
      } catch {
        // ignore
      }
    }
  }

  try {
    const apiRes = await apiFetch<{
      ok?: boolean;
      skippedCloud?: boolean;
      persistedCloud?: boolean;
      supabasePersisted?: boolean;
      error?: string;
    }>('/api/admin/action', {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
    const serverPersistedCloud = Boolean(apiRes?.supabasePersisted || apiRes?.persistedCloud);
    if (serverPersistedCloud && (rpcOk || !isSupabaseConfigured || apiRes?.supabasePersisted)) {
      if (action === 'set_badge' && targetId && issuedBadgeTier !== undefined) {
        await Promise.allSettled([
          broadcastLiveEvent('profile_badge_delta', {
            userId: targetId,
            badgeTier: issuedBadgeTier,
          }),
          broadcastChatLive('profiles'),
        ]);
      } else {
        await broadcastChatLive('profiles');
      }
      return { ok: true };
    }
    if (requiresCloudProfileSync) {
      return {
        ok: rpcOk,
        error: rpcOk
          ? undefined
          : lastError || 'Execute supabase/schema.sql no Supabase SQL Editor para salvar o selo na nuvem.',
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: rpcOk,
      error: rpcOk ? undefined : lastError || (err instanceof Error ? err.message : undefined),
    };
  }
}

export async function cloudAcknowledgeWarning(): Promise<void> {
  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (uid) {
        setModOverride(uid, {
          warningMessage: '',
          warningAt: undefined,
        });
        await supabase.rpc('acknowledge_my_warning');
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/profiles/ack-warning', { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudDeleteOwnAccount(userId: string): Promise<{ ok: boolean; error?: string }> {
  addDeletedAccountId(userId);
  removeDeviceVaultAccount(userId);
  let deletedRemote = false;
  let lastError: string | undefined;

  if ((await isSupabaseSchemaReady()) && supabase) {
    try {
      const { error: rpcErr } = await supabase.rpc('delete_own_account');
      if (!rpcErr) {
        deletedRemote = true;
      } else {
        lastError = rpcErr.message;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (!deletedRemote) {
      try {
        await supabase.from('comments').delete().eq('author_id', userId);
        await supabase.from('likes').delete().eq('user_id', userId);
        await supabase
          .from('follows')
          .delete()
          .or(`follower_id.eq.${userId},following_id.eq.${userId}`);
        await supabase.from('stories').delete().eq('author_id', userId);
        await supabase.from('chat_notes').delete().eq('user_id', userId);
        await supabase.from('posts').delete().eq('author_id', userId);
        await supabase.from('chat_messages').delete().eq('sender_id', userId);
        const { error: delErr } = await supabase.from('profiles').delete().eq('id', userId);
        if (!delErr) {
          deletedRemote = true;
          lastError = undefined;
        } else {
          lastError = delErr.message;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  try {
    const apiRes = await apiFetch<{ ok?: boolean; deleted?: boolean; error?: string }>(
      `/api/profiles/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
    if (apiRes?.deleted || apiRes?.ok) {
      deletedRemote = true;
    }
  } catch (err) {
    if (!deletedRemote) {
      lastError = err instanceof Error ? err.message : lastError;
    }
  }

  if (deletedRemote && isSupabaseConfigured && supabase) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setAuthToken(null);
    return { ok: true };
  }

  if (!UUID_RE.test(userId)) {
    setAuthToken(null);
    return { ok: true };
  }

  return {
    ok: false,
    error:
      lastError ||
      'Não foi possível excluir a conta na nuvem. Execute supabase/schema.sql no Supabase ou tente novamente.',
  };
}

let realtimeWsSupported: boolean | null = null;
let realtimeWsProbePromise: Promise<boolean> | null = null;

async function isRealtimeWsSupported(): Promise<boolean> {
  if (realtimeWsSupported !== null) return realtimeWsSupported;
  if (realtimeWsProbePromise) return realtimeWsProbePromise;

  realtimeWsProbePromise = (async () => {
    try {
      const res = await fetch('/api/health', { credentials: 'include' });
      if (!res.ok) {
        realtimeWsSupported = false;
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as { realtimeWs?: boolean };
      realtimeWsSupported = Boolean(data.realtimeWs);
      return realtimeWsSupported;
    } catch {
      realtimeWsSupported = false;
      return false;
    } finally {
      realtimeWsProbePromise = null;
    }
  })();

  return realtimeWsProbePromise;
}

function ensureWebSocketConnected(): void {
  if (typeof window === 'undefined') return;
  if (socketInstance && (socketInstance.readyState === WebSocket.OPEN || socketInstance.readyState === WebSocket.CONNECTING)) {
    return;
  }

  void isRealtimeWsSupported().then((supported) => {
    if (!supported) return;
    if (socketInstance && (socketInstance.readyState === WebSocket.OPEN || socketInstance.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    try {
      const ws = new WebSocket(wsUrl);
      socketInstance = ws;
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            scope?: string;
            roomId?: string;
            state?: WatchPartyState;
            chatId?: string;
            message?: ChatMessage;
            threadMeta?: CloudDeltaEvent extends { type: 'chat_message_delta' }
              ? CloudDeltaEvent['threadMeta']
              : never;
            userId?: string;
            badgeTier?: VerificationTier;
          };
          if (msg.type === 'sync_state') {
            syncListeners.forEach((cb) => cb(msg.scope || 'all'));
          } else if (msg.type === 'chat_message_delta' && msg.chatId && msg.message) {
            const delta: CloudDeltaEvent = {
              type: 'chat_message_delta',
              chatId: msg.chatId,
              message: msg.message,
              threadMeta: msg.threadMeta,
            };
            deltaListeners.forEach((cb) => cb(delta));
          } else if (msg.type === 'profile_badge_delta' && msg.userId && msg.badgeTier) {
            const delta: CloudDeltaEvent = {
              type: 'profile_badge_delta',
              userId: msg.userId,
              badgeTier: msg.badgeTier,
            };
            deltaListeners.forEach((cb) => cb(delta));
          } else if (msg.type === 'watch_party_update' && msg.roomId && msg.state) {
            const handlers = watchPartyListeners.get(msg.roomId);
            handlers?.forEach((cb) => cb(msg.state!));
          }
        } catch {
          // ignore malformed WS frames
        }
      };
      ws.onclose = () => {
        socketInstance = null;
        if (syncListeners.size > 0 || deltaListeners.size > 0 || watchPartyListeners.size > 0) {
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => ensureWebSocketConnected(), 2500);
        }
      };
    } catch {
      // ignore
    }
  });
}

let activeReconnectRealtimeFn: (() => void) | null = null;

export function reconnectCloudRealtime(): void {
  activeReconnectRealtimeFn?.();
}

export function connectCloudSocket(
  onSync: (scope: string) => void,
  onDelta?: (delta: CloudDeltaEvent) => void
): () => void {
  syncListeners.add(onSync);
  if (onDelta) deltaListeners.add(onDelta);
  ensureWebSocketConnected();

  let cancelled = false;
  let sbChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  let chatLiveChan: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  let subscribingChatLive = false;
  let subscribingGlobalPg = false;

  const subscribeChatLive = async () => {
    if (cancelled || subscribingChatLive || !isSupabaseConfigured || !supabase) return;
    subscribingChatLive = true;
    try {
      if (chatLiveChan) {
        const old = chatLiveChan;
        chatLiveChan = null;
        if (activeChatLiveChannel === old) activeChatLiveChannel = null;
        await safeRemoveCloudChannel(old);
      }
      if (cancelled || !supabase) return;
      const leftover = supabase.getChannels().find((c) => c.topic === 'realtime:synq-chat-live');
      if (leftover && (leftover.state === 'closed' || leftover.state === 'errored')) {
        await safeRemoveCloudChannel(leftover);
      }
      if (cancelled || !supabase) return;

      chatLiveChan = supabase
        .channel('synq-chat-live', { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'chat_sync' }, ({ payload }) => {
          const scope = String((payload as { scope?: string } | undefined)?.scope || 'chats');
          onSync(scope);
        })
        .on('broadcast', { event: 'chat_message_delta' }, ({ payload }) => {
          const p = payload as {
            chatId?: string;
            message?: ChatMessage;
            threadMeta?: {
              isGroup?: boolean;
              isOfficial?: boolean;
              ownerId?: string;
              participantIds?: string[];
              title?: string;
              senderHandle?: string;
              senderAvatar?: string;
            };
          } | undefined;
          if (p?.chatId && p?.message && onDelta) {
            const msg = p.message;
            const chatId = p.chatId;
            const meta = p.threadMeta;
            if (isE2eeCiphertext(msg.text)) {
              void (async () => {
                const myUserId = await resolveActiveUserId();
                const dec = await decryptCloudChatMessage(
                  myUserId,
                  chatId,
                  msg.senderId,
                  msg.text,
                  meta?.participantIds,
                  undefined,
                  Boolean(meta?.isGroup || meta?.isOfficial)
                );
                if (cancelled) return;
                onDelta({
                  type: 'chat_message_delta',
                  chatId,
                  message: {
                    ...msg,
                    text: dec.text,
                    encrypted: dec.encrypted,
                    status: 'sent',
                  },
                  threadMeta: meta,
                });
              })();
            } else {
              onDelta({
                type: 'chat_message_delta',
                chatId,
                message: {
                  ...msg,
                  status: 'sent',
                },
                threadMeta: meta,
              });
            }
          }
        })
        .on('broadcast', { event: 'profile_badge_delta' }, ({ payload }) => {
          const p = payload as { userId?: string; badgeTier?: VerificationTier } | undefined;
          if (p?.userId && p?.badgeTier && onDelta) {
            onDelta({
              type: 'profile_badge_delta',
              userId: p.userId,
              badgeTier: p.badgeTier,
            });
          }
        })
        .subscribe();
      activeChatLiveChannel = chatLiveChan;
    } finally {
      subscribingChatLive = false;
    }
  };

  const subscribeGlobalPg = () => {
    if (cancelled || subscribingGlobalPg) return;
    subscribingGlobalPg = true;
    void isSupabaseSchemaReady()
      .then(async (ready) => {
        if (cancelled || !ready || !supabase) return;
        if (sbChannel) {
          const old = sbChannel;
          sbChannel = null;
          if (activeGlobalSyncChannel === old) activeGlobalSyncChannel = null;
          await safeRemoveCloudChannel(old);
        }
        if (cancelled || !supabase) return;
        sbChannel = supabase
          .channel('synq-global-sync')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => onSync('profiles'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, () => onSync('posts'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'likes' }, () => onSync('posts'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, () => onSync('posts'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'stories' }, () => onSync('stories'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'highlights' }, () => onSync('highlights'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_notes' }, () => onSync('notes'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'chats' }, () => onSync('chats'))
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
            const rec = payload.new as Record<string, unknown> | undefined;
            if (!rec?.id || !rec?.chat_id) return;
            void (async () => {
              const myUserId = await resolveActiveUserId();
              const chatId = String(rec.chat_id);
              const senderId = String(rec.sender_id || '');
              const rawText = String(rec.text || '');
              const dec = isE2eeCiphertext(rawText)
                ? await decryptCloudChatMessage(myUserId, chatId, senderId, rawText)
                : { text: rawText, encrypted: false };
              if (cancelled) return;
              const message: ChatMessage = {
                id: String(rec.id),
                senderId,
                senderName: String(rec.sender_name || ''),
                text: dec.text,
                media: (rec.media as PreparedMedia | undefined) || undefined,
                encrypted: dec.encrypted,
                status: 'sent',
                createdAt: new Date(String(rec.created_at || Date.now())).getTime(),
              };
              if (onDelta) {
                onDelta({
                  type: 'chat_message_delta',
                  chatId,
                  message,
                });
              } else {
                onSync('chats');
              }
            })();
          })
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, () => onSync('chats'))
          .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, () => onSync('chats'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => onSync('notifications'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'community_requests' }, () => onSync('requests'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'official_announcements' }, () => onSync('announcements'))
          .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, () => onSync('reports'))
          .subscribe();
        activeGlobalSyncChannel = sbChannel;
      })
      .finally(() => {
        subscribingGlobalPg = false;
      });
  };

  void subscribeChatLive();
  subscribeGlobalPg();

  const handleReconnect = () => {
    if (cancelled || !isSupabaseConfigured || !supabase) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!subscribingChatLive && (!chatLiveChan || (chatLiveChan.state !== 'joined' && chatLiveChan.state !== 'joining'))) {
      void subscribeChatLive();
    }
    if (!subscribingGlobalPg && (!sbChannel || (sbChannel.state !== 'joined' && sbChannel.state !== 'joining'))) {
      subscribeGlobalPg();
    }
  };
  activeReconnectRealtimeFn = handleReconnect;

  const onVisibilityOrOnline = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    handleReconnect();
  };
  if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityOrOnline);
    window.addEventListener('online', onVisibilityOrOnline);
  }

  return () => {
    cancelled = true;
    if (activeReconnectRealtimeFn === handleReconnect) {
      activeReconnectRealtimeFn = null;
    }
    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityOrOnline);
      window.removeEventListener('online', onVisibilityOrOnline);
    }
    syncListeners.delete(onSync);
    if (onDelta) deltaListeners.delete(onDelta);
    if (chatLiveChan) {
      if (activeChatLiveChannel === chatLiveChan) activeChatLiveChannel = null;
      void safeRemoveCloudChannel(chatLiveChan);
    }
    if (sbChannel) {
      if (activeGlobalSyncChannel === sbChannel) activeGlobalSyncChannel = null;
      void safeRemoveCloudChannel(sbChannel);
    }
  };
}

export function subscribeWatchParty(
  roomId: string,
  onUpdate: (state: WatchPartyState) => void
): () => void {
  let set = watchPartyListeners.get(roomId);
  if (!set) {
    set = new Set();
    watchPartyListeners.set(roomId, set);
  }
  set.add(onUpdate);
  ensureWebSocketConnected();

  let cancelled = false;
  let sbChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  let broadcastChan: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  let subscribingBroadcast = false;
  let subscribingPg = false;

  const subscribeBroadcast = async () => {
    if (cancelled || subscribingBroadcast || !isSupabaseConfigured || !supabase) return;
    subscribingBroadcast = true;
    try {
      if (broadcastChan) {
        const old = broadcastChan;
        broadcastChan = null;
        if (activeWatchPartyChannels.get(roomId) === old) {
          activeWatchPartyChannels.delete(roomId);
        }
        await safeRemoveCloudChannel(old);
      }
      if (cancelled || !supabase) return;
      const chan = supabase
        .channel(`watch-party-live-${roomId}`, {
          config: { broadcast: { self: false } },
        })
        .on('broadcast', { event: 'wp_state' }, (msg) => {
          const payload = msg.payload as { senderClientId?: string; state?: WatchPartyState } | undefined;
          if (!payload?.state || payload.senderClientId === WATCH_PARTY_CLIENT_ID) return;
          onUpdate({
            ...payload.state,
            messages: normalizeWatchPartyMessages(payload.state.messages),
          });
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            const queued = pendingWatchPartyBroadcasts.get(roomId);
            if (queued) {
              pendingWatchPartyBroadcasts.delete(roomId);
              void chan.send({
                type: 'broadcast',
                event: 'wp_state',
                payload: { senderClientId: WATCH_PARTY_CLIENT_ID, state: queued },
              });
            }
          }
        });
      broadcastChan = chan;
      activeWatchPartyChannels.set(roomId, chan);
    } finally {
      subscribingBroadcast = false;
    }
  };

  const subscribePg = () => {
    if (cancelled || subscribingPg) return;
    subscribingPg = true;
    void isSupabaseSchemaReady()
      .then(async (ready) => {
        if (cancelled || !ready || !supabase) return;
        if (sbChannel) {
          const old = sbChannel;
          sbChannel = null;
          await safeRemoveCloudChannel(old);
        }
        if (cancelled || !supabase) return;
        sbChannel = supabase
          .channel(`watch-party-${roomId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'watch_party_rooms',
              filter: `room_id=eq.${roomId}`,
            },
            (payload) => {
              const row = payload.new as Record<string, unknown> | undefined;
              if (!row) return;
              onUpdate({
                roomId: String(row.room_id || roomId),
                videoUrl: String(row.video_url || ''),
                title: String(row.title || 'Sala Cinema SYNQ'),
                playing: Boolean(row.playing),
                currentTime: Number(row.playback_time || 0),
                updatedAt: new Date(String(row.updated_at || Date.now())).getTime(),
                roomShutdown: Boolean(row.room_shutdown),
                messages: normalizeWatchPartyMessages(row.messages),
              });
            }
          )
          .subscribe();
      })
      .finally(() => {
        subscribingPg = false;
      });
  };

  void subscribeBroadcast();
  subscribePg();

  const handleWake = () => {
    if (cancelled || !isSupabaseConfigured || !supabase) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!subscribingBroadcast && (!broadcastChan || (broadcastChan.state !== 'joined' && broadcastChan.state !== 'joining'))) {
      void subscribeBroadcast();
    }
    if (!subscribingPg && (!sbChannel || (sbChannel.state !== 'joined' && sbChannel.state !== 'joining'))) {
      subscribePg();
    }
    void cloudFetchWatchParty(roomId).then((remote) => {
      if (!cancelled && remote) onUpdate(remote);
    });
  };

  if (typeof window !== 'undefined') {
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('online', handleWake);
  }

  return () => {
    cancelled = true;
    pendingWatchPartyBroadcasts.delete(roomId);
    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('online', handleWake);
    }
    const existing = watchPartyListeners.get(roomId);
    existing?.delete(onUpdate);
    if (existing && existing.size === 0) {
      watchPartyListeners.delete(roomId);
    }
    if (broadcastChan) {
      if (activeWatchPartyChannels.get(roomId) === broadcastChan) {
        activeWatchPartyChannels.delete(roomId);
      }
      void safeRemoveCloudChannel(broadcastChan);
    }
    if (sbChannel) {
      void safeRemoveCloudChannel(sbChannel);
    }
  };
}
