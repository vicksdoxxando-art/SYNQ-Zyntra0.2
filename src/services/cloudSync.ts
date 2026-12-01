import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  buildNewUser,
  DEFAULT_CONNECTIONS,
  EMPTY_SPOTIFY_ACTIVITY,
  hydrateFromCloudPayload,
  isFounderEmail,
  reconcileFollowSymmetry,
  resolveBadgeTier,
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let inMemoryToken: string | null = null;
let socketInstance: WebSocket | null = null;
let reconnectTimer: number | null = null;
let supabaseSchemaReady: boolean | null = null;
let lastSchemaProbeAt = 0;
let schemaProbePromise: Promise<boolean> | null = null;
const syncListeners = new Set<(scope: string) => void>();
const watchPartyListeners = new Map<string, Set<(state: WatchPartyState) => void>>();

let activeBootstrapPromise: Promise<CloudBootstrapPayload | null> | null = null;
let bootstrapNeedsRerun = false;

const postCreationPromises = new Map<string, Promise<void>>();
const pendingPosts = new Map<string, Post>();
const pendingDeletedPostIds = new Set<string>();
const pendingLikes = new Map<string, Map<string, boolean>>();
const pendingComments = new Map<string, PostComment[]>();
const pendingCommentLikes = new Map<
  string,
  { postId: string; commentId: string; userId: string; liked: boolean; likes: number; likedByIds: string[] }
>();
const pendingFollows = new Map<string, { actorId: string; targetId: string; following: boolean }>();

const LIKE_OVERRIDES_KEY = 'synq_v4_local_like_overrides';
const COMMENT_OVERRIDES_KEY = 'synq_v4_local_comment_overrides';
const COMMENT_LIKE_OVERRIDES_KEY = 'synq_v4_local_comment_like_overrides';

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

function mergeSupabaseAndBridgedUser(profileUser: AuthUser, bridged: AuthUser | null): AuthUser {
  if (!bridged) return profileUser;
  const followersList = Array.from(
    new Set([...(profileUser.followersList || []), ...(bridged.followersList || [])])
  );
  const followingList =
    profileUser.followingList.length > 0
      ? Array.from(new Set(profileUser.followingList))
      : Array.from(new Set(bridged.followingList || []));
  return {
    ...bridged,
    ...profileUser,
    id: UUID_RE.test(profileUser.id) ? profileUser.id : bridged.id,
    avatar: profileUser.avatar || bridged.avatar,
    banner: profileUser.banner || bridged.banner,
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
  role: 'owner' | 'user';
  followers_list: string[] | null;
  following_list: string[] | null;
  connections?: UserConnection[] | null;
  spotify_activity?: SpotifyActivity | null;
  status_bubble?: StatusBubble | null;
  bio_song?: MusicTrack | null;
  settings: Record<string, unknown> | null;
  created_at: string;
}

const PUBLIC_PROFILE_COLUMNS =
  'id,username,display_name,avatar_url,banner_url,bio,link,is_verified,is_founder,badge_tier,role,followers_list,following_list,connections,spotify_activity,status_bubble,bio_song,created_at';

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
    settings: row.settings ? ({ ...base.settings, ...row.settings } as UserSettings) : base.settings,
    role: isFounder ? 'owner' : row.role === 'owner' ? 'owner' : 'user',
    isFounder,
    badgeTier: isFounder ? 'platinum' : (row.badge_tier || (row.is_verified ? 'blue' : 'none')),
    verified: isFounder ? true : Boolean(row.is_verified),
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
}

function buildFallbackAuthUserFromSupabase(sbUser: {
  id: string;
  email?: string;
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
  sbUser: { id: string; email?: string; user_metadata?: Record<string, unknown> },
  override?: { name?: string; handle?: string }
): Promise<AuthUser> {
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

  // 1. Preserve official / local-only follow lists before applying pendingFollows
  const remoteIds = new Set(rawAccounts.map((a) => a.id));
  const combinedAccounts: AuthUser[] = [
    ...rawAccounts,
    ...localAccounts.filter(
      (a) =>
        !remoteIds.has(a.id) &&
        (a.isOfficial || a.id.startsWith('synq-') || a.id.startsWith('ghost-') || a.id.startsWith('usr-'))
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

  nextAccounts = reconcileFollowSymmetry(nextAccounts);
  const accMap = new Map(nextAccounts.map((a) => [a.id, a]));
  const accByHandle = new Map(nextAccounts.map((a) => [a.handle.toLowerCase(), a]));

  // 2. Merge posts with pendingPosts + local non-UUID posts (e.g. official accounts)
  const postMap = new Map<string, Post>();
  for (const p of rawPosts) {
    if (!pendingDeletedPostIds.has(p.id)) {
      postMap.set(p.id, p);
    }
  }
  for (const [id, p] of pendingPosts.entries()) {
    if (!pendingDeletedPostIds.has(id) && !postMap.has(id)) {
      postMap.set(id, p);
    }
  }
  for (const lp of localPosts) {
    if (
      !pendingDeletedPostIds.has(lp.id) &&
      !postMap.has(lp.id) &&
      !UUID_RE.test(lp.authorId)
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

      // Merge comments + preserve local/unsynced comments + pendingComments + comment likes
      const commentMap = new Map<string, PostComment>();
      const localCommentMap = new Map((localPost?.comments || []).map((c) => [c.id, c]));

      for (const c of post.comments || []) {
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
        if (!commentMap.has(lc.id) && !UUID_RE.test(lc.authorId)) {
          commentMap.set(lc.id, lc);
        }
      }

      for (const entry of Object.values(storedCommentOverrides)) {
        if (entry.postId === post.id && !commentMap.has(entry.comment.id)) {
          commentMap.set(entry.comment.id, entry.comment);
        }
      }

      for (const pc of pendingComments.get(post.id) || []) {
        if (!commentMap.has(pc.id)) {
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

      const [profilesRes, postsRes, likesRes, commentsRes, chatsRes, msgsRes, storiesRes, notesRes] =
        await Promise.all([
          supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS).order('created_at', { ascending: true }),
          supabase.from('posts').select('*').order('created_at', { ascending: false }),
          supabase.from('likes').select('*'),
          supabase.from('comments').select('*').order('created_at', { ascending: true }),
          supabase.from('chats').select('*').order('created_at', { ascending: true }),
          supabase.from('chat_messages').select('*').order('created_at', { ascending: true }),
          supabase.from('stories').select('*').order('created_at', { ascending: false }),
          supabase.from('chat_notes').select('*').order('updated_at', { ascending: false }),
        ]);

      // Só assume dados do Supabase se as tabelas principais existirem sem erro (ex: PGRST205)
      if (!profilesRes.error && !postsRes.error && !chatsRes.error) {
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

        const chats: ChatThread[] = (chatsRes.data || []).map((c: Record<string, unknown>) => {
          const participantIds = Array.isArray(c.participant_ids)
            ? (c.participant_ids as string[])
            : [];
          const messages: ChatMessage[] = msgRows
            .filter((m: Record<string, unknown>) => m.chat_id === c.id)
            .map((m: Record<string, unknown>) => ({
              id: String(m.id),
              senderId: String(m.sender_id),
              senderName: String(m.sender_name || ''),
              text: String(m.text || ''),
              media: (m.media as PreparedMedia | undefined) || undefined,
              createdAt: new Date(String(m.created_at || Date.now())).getTime(),
            }));
          const peer = accounts.find((a) => participantIds.includes(a.id)) || accounts[0];
          return {
            id: String(c.id),
            isGroup: Boolean(c.is_group),
            isOfficial: Boolean(c.is_official),
            ownerId: c.owner_id ? String(c.owner_id) : undefined,
            participantIds,
            peerId: peer?.id || String(c.id),
            peerName: String(c.title || peer?.name || 'Conversa'),
            peerHandle: peer?.handle || '@synq',
            peerAvatar: peer?.avatar,
            statusText: c.is_group ? 'Sala em Grupo' : 'Mensagem Direta',
            unread: 0,
            messages,
          };
        });

        const stories: StoryItem[] | undefined = storiesRes.error
          ? undefined
          : (storiesRes.data || []).map((s: Record<string, unknown>) => {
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
            });

        const chatNotes: ChatNote[] | undefined = notesRes.error
          ? undefined
          : (notesRes.data || []).map((n: Record<string, unknown>) => {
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
            });

        const payload: CloudBootstrapPayload = {
          accounts,
          posts,
          chats,
          ...(stories ? { stories } : {}),
          ...(chatNotes ? { chatNotes } : {}),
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
    const nextPayload: CloudBootstrapPayload = {
      ...payload,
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

async function bridgeSupabaseSessionToExpress(
  accessToken: string,
  extra?: { password?: string; name?: string; handle?: string }
): Promise<AuthUser | null> {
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
        const bridged = await bridgeSupabaseSessionToExpress(session.access_token);
        const profileUser = await ensureSupabaseProfileRow(session.user);
        return mergeSupabaseAndBridgedUser(profileUser, bridged);
      }
    } catch {
      // ignore
    }
  }

  try {
    const res = await apiFetch<{ user: AuthUser | null; token?: string | null }>('/api/auth/me');
    if (res.token) setAuthToken(res.token);
    return res.user;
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
      await bootstrapFromCloud();
      return mergeSupabaseAndBridgedUser(profileUser, bridged);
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
        await bootstrapFromCloud();
        return mergeSupabaseAndBridgedUser(profileUser, bridged);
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

export async function cloudGhostLogin(): Promise<AuthUser> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (!error && data.user && data.session) {
        const bridged = await bridgeSupabaseSessionToExpress(data.session.access_token).catch(() => null);
        const profileUser = await ensureSupabaseProfileRow(data.user);
        await bootstrapFromCloud();
        return {
          ...mergeSupabaseAndBridgedUser(profileUser, bridged),
          isGhost: true,
        };
      }
    } catch {
      // fall through to API / local ghost
    }
  }

  try {
    const res = await apiFetch<{ user: AuthUser; token: string; refreshToken?: string }>('/api/auth/ghost', {
      method: 'POST',
    });
    setAuthToken(res.token);
    if (isSupabaseConfigured && supabase && res.token && res.refreshToken) {
      await supabase.auth
        .setSession({ access_token: res.token, refresh_token: res.refreshToken })
        .catch(() => undefined);
    }
    await bootstrapFromCloud();
    return res.user;
  } catch {
    const code = Math.random().toString(36).slice(2, 8);
    return buildNewUser({
      id: `ghost-${Date.now()}-${code}`,
      name: `Fantasma ${code.toUpperCase()}`,
      handle: `@ghost_${code}`,
      isGhost: true,
    });
  }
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

export async function cloudLogout(): Promise<void> {
  if (isSupabaseConfigured && supabase) {
    await supabase.auth.signOut().catch(() => undefined);
  }
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  setAuthToken(null);
}

export async function cloudSearchProfiles(query: string): Promise<AuthUser[]> {
  const q = query.trim().toLowerCase();
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const req = supabase.from('profiles').select(PUBLIC_PROFILE_COLUMNS);
      const { data, error } = q
        ? await req.or(`username.ilike.%${q}%,display_name.ilike.%${q}%`).limit(30)
        : await req.limit(30);
      if (!error && data) {
        return data.map((r) => mapSupabaseProfileToUser(r as SupabaseProfileRow, { includeEmail: false }));
      }
    } catch {
      // fall back to Express
    }
  }

  try {
    const res = await apiFetch<{ profiles: AuthUser[] }>(
      `/api/profiles/search?q=${encodeURIComponent(q)}`
    );
    return res.profiles || [];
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
      if (patch.banner !== undefined) dbPatch.banner_url = patch.banner;
      if (patch.bio !== undefined) dbPatch.bio = patch.bio;
      if (patch.link !== undefined) dbPatch.link = patch.link;
      if (patch.followersList !== undefined) dbPatch.followers_list = patch.followersList;
      if (patch.followingList !== undefined) dbPatch.following_list = patch.followingList;
      if (patch.connections !== undefined) dbPatch.connections = patch.connections;
      if (patch.spotifyActivity !== undefined) dbPatch.spotify_activity = patch.spotifyActivity;
      if (patch.statusBubble !== undefined) dbPatch.status_bubble = patch.statusBubble;
      if (patch.bioSong !== undefined) dbPatch.bio_song = patch.bioSong;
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
  const { error } = await supabase.from('posts').upsert({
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
  });
  return !error;
}

export async function cloudCreatePost(post: Post): Promise<void> {
  pendingPosts.set(post.id, post);
  pendingDeletedPostIds.delete(post.id);

  const work = (async () => {
    try {
      if ((await isSupabaseSchemaReady()) && supabase && UUID_RE.test(post.authorId)) {
        try {
          await upsertSupabasePostRow(post);
        } catch {
          // fall through
        }
      }
      try {
        await apiFetch('/api/posts', {
          method: 'POST',
          body: JSON.stringify(post),
        });
      } catch {
        // ignore
      }
    } finally {
      window.setTimeout(() => {
        pendingPosts.delete(post.id);
      }, 4000);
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
  try {
    await apiFetch('/api/highlights', { method: 'POST', body: JSON.stringify(hl) });
  } catch {
    // ignore
  }
}

export async function cloudDeleteHighlight(highlightId: string): Promise<void> {
  try {
    await apiFetch(`/api/highlights/${encodeURIComponent(highlightId)}`, { method: 'DELETE' });
  } catch {
    // ignore
  }
}

export async function cloudCreateDm(peerId: string): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (uid) {
        const sorted = [uid, peerId].sort();
        const chatId = `dm-${sorted[0]}-${sorted[1]}`;
        await supabase.from('chats').upsert({
          id: chatId,
          is_group: false,
          is_official: false,
          owner_id: uid,
          title: 'Mensagem Direta',
          participant_ids: sorted,
        });
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/chats/dm', { method: 'POST', body: JSON.stringify({ peerId }) });
  } catch {
    // ignore
  }
}

export async function cloudCreateGroup(title: string, memberIds: string[]): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id;
      if (uid) {
        const participants = Array.from(new Set([uid, ...memberIds]));
        await supabase.from('chats').insert({
          id: `grp-${Date.now()}`,
          is_group: true,
          is_official: false,
          owner_id: uid,
          title,
          participant_ids: participants,
        });
      }
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch('/api/chats/group', {
      method: 'POST',
      body: JSON.stringify({ title, memberIds }),
    });
  } catch {
    // ignore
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
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('chat_messages').insert({
        id: msgId || `msg-${Date.now()}`,
        chat_id: chatId,
        sender_id: senderId,
        sender_name: senderName,
        text,
        media: media || null,
      });
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/chats/${encodeURIComponent(chatId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, media }),
    });
  } catch {
    // ignore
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

export async function cloudDeleteChat(chatId: string): Promise<void> {
  try {
    await apiFetch(`/api/chats/${encodeURIComponent(chatId)}`, { method: 'DELETE' });
  } catch {
    // ignore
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

export async function cloudFetchWatchParty(roomId: string): Promise<WatchPartyState | null> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      const { data, error } = await supabase
        .from('watch_party_rooms')
        .select('*')
        .eq('room_id', roomId)
        .maybeSingle();
      if (!error && data) {
        return {
          roomId: String(data.room_id),
          videoUrl: String(data.video_url || ''),
          title: String(data.title || 'Sala Cinema SYNQ'),
          playing: Boolean(data.playing),
          currentTime: Number(data.playback_time || 0),
          updatedAt: new Date(String(data.updated_at || Date.now())).getTime(),
          roomShutdown: Boolean(data.room_shutdown),
          messages: Array.isArray(data.messages) ? data.messages : [],
        };
      }
    } catch {
      // fall through
    }
  }
  try {
    const res = await apiFetch<{ state: WatchPartyState }>(`/api/watch-party/${encodeURIComponent(roomId)}`);
    return res.state;
  } catch {
    return null;
  }
}

export async function cloudSaveWatchParty(state: WatchPartyState): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('watch_party_rooms').upsert({
        room_id: state.roomId,
        video_url: state.videoUrl,
        title: state.title,
        playing: state.playing,
        playback_time: state.currentTime,
        owner_id: state.ownerId || null,
        room_shutdown: Boolean(state.roomShutdown),
        messages: state.messages,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // fall through
    }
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

export async function cloudCreateRequest(input: {
  title: string;
  category: 'Movie' | 'Series' | 'Anime';
  note: string;
}): Promise<void> {
  try {
    await apiFetch('/api/requests', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudUpvoteRequest(requestId: string): Promise<void> {
  try {
    await apiFetch(`/api/requests/${encodeURIComponent(requestId)}/upvote`, { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudSubmitReport(input: Record<string, unknown>): Promise<void> {
  try {
    await apiFetch('/api/reports', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudPublishAnnouncement(input: {
  title: string;
  body: string;
  tag: string;
  videoUrl?: string;
}): Promise<void> {
  try {
    await apiFetch('/api/announcements', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudMarkNotificationsRead(): Promise<void> {
  try {
    await apiFetch('/api/notifications/read', { method: 'POST' });
  } catch {
    // ignore
  }
}

export async function cloudSentinelaShutdown(input: Record<string, unknown>): Promise<void> {
  try {
    await apiFetch('/api/sentinela/shutdown', { method: 'POST', body: JSON.stringify(input) });
  } catch {
    // ignore
  }
}

export async function cloudAdminAction(
  action: string,
  payload?: Record<string, unknown>
): Promise<void> {
  try {
    await apiFetch('/api/admin/action', {
      method: 'POST',
      body: JSON.stringify({ action, payload }),
    });
  } catch {
    // ignore
  }
}

export async function cloudDeleteOwnAccount(userId: string): Promise<void> {
  if (await isSupabaseSchemaReady() && supabase) {
    try {
      await supabase.from('profiles').delete().eq('id', userId);
    } catch {
      // ignore
    }
  }
  try {
    await apiFetch(`/api/profiles/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  } catch {
    // ignore
  }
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
          };
          if (msg.type === 'sync_state') {
            syncListeners.forEach((cb) => cb(msg.scope || 'all'));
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
        if (syncListeners.size > 0 || watchPartyListeners.size > 0) {
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => ensureWebSocketConnected(), 2500);
        }
      };
    } catch {
      // ignore
    }
  });
}

export function connectCloudSocket(onSync: (scope: string) => void): () => void {
  syncListeners.add(onSync);
  ensureWebSocketConnected();

  let cancelled = false;
  let sbChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  void isSupabaseSchemaReady().then((ready) => {
    if (cancelled || !ready || !supabase) return;
    sbChannel = supabase
      .channel('synq-global-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => onSync('profiles'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, () => onSync('posts'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'likes' }, () => onSync('posts'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, () => onSync('posts'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stories' }, () => onSync('stories'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_notes' }, () => onSync('notes'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chats' }, () => onSync('chats'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, () => onSync('chats'))
      .subscribe();
  });

  return () => {
    cancelled = true;
    syncListeners.delete(onSync);
    if (sbChannel && supabase) {
      void supabase.removeChannel(sbChannel);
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
  void isSupabaseSchemaReady().then((ready) => {
    if (cancelled || !ready || !supabase) return;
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
            messages: Array.isArray(row.messages) ? row.messages : [],
          });
        }
      )
      .subscribe();
  });

  return () => {
    cancelled = true;
    const existing = watchPartyListeners.get(roomId);
    existing?.delete(onUpdate);
    if (existing && existing.size === 0) {
      watchPartyListeners.delete(roomId);
    }
    if (sbChannel && supabase) {
      void supabase.removeChannel(sbChannel);
    }
  };
}
