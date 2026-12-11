import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Compass,
  EyeOff,
  Flag,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  SquarePen,
  Trash2,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildNewUser,
  canAccessFounderDashboard,
  canModerateTarget,
  canModerateUsers,
  getBrandName,
  isFounderUser,
  VIDEO_NICHES,
  type AuthUser,
  type MusicTrack,
  type Post,
  type StoryItem,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { UserProfileSheet } from '@/components/UserProfileSheet';
import { VaultVideo } from '@/components/VaultVideo';
import { formatCount, timeAgo } from '@/utils/format';
import { ambientPlayer } from '@/utils/audio';
import {
  inferNicheExpansion,
  searchExploreAccounts,
  searchExplorePosts,
} from '@/utils/exploreSearch';
import { cloudSearchProfiles } from '@/services/cloudSync';
import type { ReportTarget } from '@/components/ReportModal';
import { ShareModal } from '@/components/ShareModal';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { GlassNavIcon } from '@/components/GlassNavIcon';
import { sanitizeRenderText } from '@/utils/sanitize';

interface FeedViewProps {
  user: AuthUser;
  accounts: AuthUser[];
  posts: Post[];
  stories: StoryItem[];
  unreadNotifications: number;
  onToggleLike: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onToggleFollow: (targetUserId: string) => void;
  onStartDirectChat: (peer: AuthUser) => void;
  onOpenComments: (post: Post) => void;
  onOpenPhotoPost: (post: Post) => void;
  onDeletePost: (postId: string) => void;
  onReport: (target: ReportTarget) => void;
  onOpenComposer: (defaultKind?: 'post' | 'reel', defaultNiche?: string) => void;
  onOpenStoryComposer: () => void;
  onOpenNotifications: () => void;
  onOpenSettings?: () => void;
  onViewStories: (stories: StoryItem[], startIdx: number, title?: string) => void;
  onOpenReel: (reelId: string) => void;
  onAccountsChanged?: () => void;
}

export function FeedView({
  user,
  accounts,
  posts,
  stories,
  unreadNotifications,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onStartDirectChat,
  onOpenComments,
  onOpenPhotoPost,
  onDeletePost,
  onReport,
  onOpenComposer,
  onOpenStoryComposer,
  onOpenNotifications,
  onOpenSettings,
  onViewStories,
  onOpenReel,
  onAccountsChanged,
}: FeedViewProps) {
  const [mode, setMode] = useState<'feed' | 'explore'>('feed');
  const [searchQuery, setSearchQuery] = useState('');
  const [exploreScope, setExploreScope] = useState<'all' | 'accounts' | 'videos' | 'posts'>('all');
  const [selectedNiche, setSelectedNiche] = useState<string | null>(null);
  const [inspectingAccountId, setInspectingAccountId] = useState<string | null>(null);
  const [inspectingFallbackAccount, setInspectingFallbackAccount] = useState<AuthUser | null>(null);
  const [remoteAccounts, setRemoteAccounts] = useState<AuthUser[]>([]);
  const [nicheTracks, setNicheTracks] = useState<MusicTrack[]>([]);
  const [nicheTracksLoading, setNicheTracksLoading] = useState(false);
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [playingPostId, setPlayingPostId] = useState<string | null>(null);
  const [revealedPostIds, setRevealedPostIds] = useState<string[]>([]);
  const [landscapeVideoIds, setLandscapeVideoIds] = useState<Record<string, boolean>>({});
  const [sharingPost, setSharingPost] = useState<Post | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const brandName = getBrandName();

  const stopFeedAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    ambientPlayer.stop();
    setPlayingPostId(null);
    setPlayingTrackId(null);
  };

  useEffect(() => {
    return () => {
      stopFeedAudio();
    };
  }, []);

  useEffect(() => {
    if (!inspectingAccountId && !openMenuId) return;
    const onBack = (ev: Event) => {
      ev.preventDefault();
      if (openMenuId) {
        setOpenMenuId(null);
        return;
      }
      if (inspectingAccountId) {
        setInspectingAccountId(null);
      }
    };
    window.addEventListener('synq:back', onBack);
    return () => window.removeEventListener('synq:back', onBack);
  }, [inspectingAccountId, openMenuId]);

  // Consulta direta à nuvem para busca de perfis no Explorar
  useEffect(() => {
    if (mode !== 'explore') return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void cloudSearchProfiles(searchQuery).then((found) => {
        if (!cancelled) setRemoteAccounts(found);
      });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, searchQuery]);

  // Real iTunes genre audio discovery when searching musical terms/niches in Explore
  useEffect(() => {
    if (mode !== 'explore') return;
    const activeTerm = [selectedNiche, searchQuery.trim()].filter(Boolean).join(' ').trim();
    if (!activeTerm || activeTerm.length < 2) {
      setNicheTracks([]);
      return;
    }

    const expansion = inferNicheExpansion(activeTerm);
    const shouldFetchMusic =
      activeTerm.length >= 2 &&
      (expansion.matchedNiches.some((n) =>
        ['Funk', 'Trap / Rap', 'Phonk / Drift', 'Eletrônica', 'Música'].includes(n)
      ) ||
        searchQuery.trim().length >= 3);

    if (!shouldFetchMusic) {
      setNicheTracks([]);
      return;
    }

    let cancelled = false;
    setNicheTracksLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(activeTerm)}&media=music&limit=6`
        );
        if (!res.ok) throw new Error('Network');
        const json = (await res.json()) as {
          results?: Array<{
            trackId: number;
            trackName?: string;
            artistName?: string;
            artworkUrl100?: string;
            previewUrl?: string;
          }>;
        };
        if (cancelled) return;
        const mapped: MusicTrack[] = (json.results || [])
          .filter((r) => r.trackName && r.artistName && r.previewUrl)
          .slice(0, 5)
          .map((r) => ({
            id: `exp-trk-${r.trackId}`,
            title: r.trackName!,
            artist: r.artistName!,
            cover: (r.artworkUrl100 || '').replace('100x100', '300x300'),
            previewUrl: r.previewUrl,
            startSec: 0,
            durationSec: 30,
          }));
        setNicheTracks(mapped);
      } catch {
        if (!cancelled) setNicheTracks([]);
      } finally {
        if (!cancelled) setNicheTracksLoading(false);
      }
    }, 380);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, searchQuery, selectedNiche]);

  const togglePostAudio = (post: Post) => {
    if (!post.music) return;
    if (playingPostId === post.id) {
      stopFeedAudio();
      return;
    }
    stopFeedAudio();
    setPlayingPostId(post.id);
    if (post.music.previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = post.music.previewUrl;
      audioRef.current.currentTime = post.music.startSec ?? 0;
      audioRef.current.onended = () => setPlayingPostId(null);
      void audioRef.current.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }
  };

  const toggleExploreTrack = (track: MusicTrack) => {
    if (playingTrackId === track.id) {
      stopFeedAudio();
      return;
    }
    stopFeedAudio();
    setPlayingTrackId(track.id);
    if (track.previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = track.previewUrl;
      audioRef.current.currentTime = 0;
      audioRef.current.onended = () => setPlayingTrackId(null);
      void audioRef.current.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }
  };

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const mergedAccountsMap = new Map<string, AuthUser>();
  for (const a of accounts) mergedAccountsMap.set(a.id, a);
  for (const r of remoteAccounts) {
    if (!mergedAccountsMap.has(r.id)) mergedAccountsMap.set(r.id, r);
  }
  const mergedAccounts = Array.from(mergedAccountsMap.values());
  const founderCanSeeRestricted = canModerateUsers(user);

  const myStories = stories.filter((s) => s.authorId === user.id);
  const otherStories = stories.filter((s) => {
    if (s.authorId === user.id) return false;
    const author = accountMap.get(s.authorId) ?? mergedAccountsMap.get(s.authorId);
    if ((author?.suspended || author?.banned) && !founderCanSeeRestricted) return false;
    if (
      author?.settings?.privateAccount &&
      !user.followingList.includes(s.authorId) &&
      !isFounderUser(user)
    ) {
      return false;
    }
    return true;
  });

  const peerStoryGroups = Array.from(
    otherStories.reduce((map, s) => {
      const arr = map.get(s.authorId) ?? [];
      arr.push(s);
      map.set(s.authorId, arr);
      return map;
    }, new Map<string, StoryItem[]>())
  );

  const mutedWords = (user.settings?.mutedKeywords ?? []).map((w) => w.toLowerCase()).filter(Boolean);
  const visiblePosts = posts.filter((p) => {
    const author = accountMap.get(p.authorId) ?? mergedAccountsMap.get(p.authorId);
    if ((author?.suspended || author?.banned) && !founderCanSeeRestricted) {
      return false;
    }
    if (
      author?.settings?.privateAccount &&
      p.authorId !== user.id &&
      !user.followingList.includes(p.authorId) &&
      !isFounderUser(user)
    ) {
      return false;
    }
    if (mutedWords.length > 0 && p.authorId !== user.id) {
      const text = `${p.caption} ${p.niche || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
      if (mutedWords.some((kw) => text.includes(kw))) return false;
    }
    return true;
  });

  const matchingAccounts = searchExploreAccounts(mergedAccounts, searchQuery, user.id);
  const scopeFilteredPosts = visiblePosts.filter((p) => {
    if (exploreScope === 'videos') return p.kind === 'reel' || p.media?.kind === 'video';
    if (exploreScope === 'posts') return p.kind === 'post' && p.media?.kind !== 'video';
    return true;
  });
  const { exact: exactScoredPosts, related: relatedScoredPosts } = searchExplorePosts(
    scopeFilteredPosts,
    searchQuery,
    selectedNiche
  );
  const inspectingAccount =
    mergedAccounts.find((a) => a.id === inspectingAccountId) ??
    (inspectingFallbackAccount?.id === inspectingAccountId ? inspectingFallbackAccount : null);

  const openPostAuthorProfile = (post: Post, foundAuthor?: AuthUser) => {
    if (foundAuthor) {
      setInspectingFallbackAccount(null);
      setInspectingAccountId(foundAuthor.id);
      return;
    }
    const fallback = buildNewUser({
      id: post.authorId,
      name: post.authorName,
      handle: post.authorHandle,
      isOfficial: post.isOfficial,
    });
    fallback.avatar = post.authorAvatar;
    fallback.verified = Boolean(post.authorVerified);
    fallback.badgeTier = post.authorBadgeTier ?? (post.authorVerified ? 'blue' : 'none');
    setInspectingFallbackAccount(fallback);
    setInspectingAccountId(fallback.id);
  };

  return (
    <div className="pb-24">
      <header className="sticky top-0 z-30 bg-bg/85 px-4 pt-3 pb-2.5 backdrop-blur-xl hairline-b">
        <div className="flex items-center justify-between gap-2">
          <div className="liquid-glass flex items-center gap-1 rounded-full p-1">
            <button
              type="button"
              onClick={() => setMode('feed')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                mode === 'feed' ? 'liquid-glass-light shadow-sm' : 'text-text-2 hover:text-text'
              }`}
            >
              Feed
            </button>
            <button
              type="button"
              onClick={() => setMode('explore')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                mode === 'explore' ? 'liquid-glass-light shadow-sm' : 'text-text-2 hover:text-text'
              }`}
            >
              Explorar
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Configurações"
                title="Configurações"
                className="liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full"
              >
                <GlassNavIcon name="settings" size={24} />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label="Notificações"
              className="liquid-glass-pill relative flex h-9 w-9 items-center justify-center rounded-full"
            >
              <GlassNavIcon name="notifications" size={24} active={unreadNotifications > 0} />
              {unreadNotifications > 0 && (
                <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-up ring-2 ring-bg" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                stopFeedAudio();
                onOpenComposer('post');
              }}
              className="liquid-glass-light flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <AnimatedIcon icon={SquarePen} size={14} />
              Novo post
            </button>
          </div>
        </div>

        {mode === 'explore' && (
          <div className="mt-2.5 space-y-2.5">
            <div className="flex items-center gap-2 rounded-xl bg-surface-1 px-3 py-2 hairline">
              <Search size={15} className="shrink-0 text-text-3" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar usuários, @contas, nichos (ex: funk, trap)…"
                className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-3"
              />
              {(searchQuery || selectedNiche) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedNiche(null);
                  }}
                  aria-label="Limpar busca"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text-3 hover:text-text"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Scope Filter Tabs */}
            <div className="liquid-glass grid grid-cols-4 gap-1 rounded-full p-1">
              {(
                [
                  { id: 'all', label: 'Tudo' },
                  { id: 'accounts', label: 'Contas' },
                  { id: 'videos', label: 'Vídeos' },
                  { id: 'posts', label: 'Posts' },
                ] as const
              ).map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setExploreScope(tabItem.id)}
                  className={`rounded-full py-1.5 text-[11px] font-semibold transition ${
                    exploreScope === tabItem.id
                      ? 'liquid-glass-light shadow-sm'
                      : 'text-text-2 hover:text-text'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>

            {/* Video / Genre Niche Chips */}
            {exploreScope !== 'accounts' && (
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedNiche(null)}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition ${
                    selectedNiche === null
                      ? 'liquid-glass-light font-semibold'
                      : 'liquid-glass-pill text-text-2 hover:text-text'
                  }`}
                >
                  Todos
                </button>
                {VIDEO_NICHES.map((niche) => (
                  <button
                    key={niche}
                    type="button"
                    onClick={() =>
                      setSelectedNiche((prev) => (prev === niche ? null : niche))
                    }
                    className={`rounded-full px-3 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition ${
                      selectedNiche === niche
                        ? 'liquid-glass-accent font-semibold'
                        : 'liquid-glass-pill text-text-2 hover:text-text'
                    }`}
                  >
                    {niche}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </header>

      {mode === 'explore' ? (
        <div className="space-y-5 pt-3">
          {/* Accounts & Users Search Results */}
          {(exploreScope === 'all' || exploreScope === 'accounts') && (
            <div className="px-4">
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-text-2">
                <span className="flex items-center gap-1.5">
                  <Users size={13} />
                  Contas &amp; Usuários ({matchingAccounts.length})
                </span>
                {searchQuery && (
                  <span className="text-[11px] font-normal text-text-3">
                    Toque para ver perfil
                  </span>
                )}
              </div>

              {matchingAccounts.length === 0 ? (
                exploreScope === 'accounts' && (
                  <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-surface-1 py-12 text-center hairline">
                    <Users size={22} className="text-text-3" />
                    <p className="text-xs font-medium text-text-2">
                      Nenhuma conta encontrada para &ldquo;{searchQuery}&rdquo;
                    </p>
                  </div>
                )
              ) : (
                <div className="space-y-2">
                  {(exploreScope === 'accounts' || searchQuery
                    ? matchingAccounts
                    : matchingAccounts.slice(0, 4)
                  ).map((acct) => {
                    const following = user.followingList.includes(acct.id);
                    return (
                      <div
                        key={acct.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setInspectingAccountId(acct.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setInspectingAccountId(acct.id);
                          }
                        }}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl bg-surface-1 px-3.5 py-2.5 hairline transition hover:bg-surface-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <Avatar
                            name={acct.name}
                            src={acct.avatar}
                            size={40}
                            ring={Boolean(acct.isOfficial)}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-text">
                                {sanitizeRenderText(acct.name)}
                              </span>
                              <VerifiedBadge
                                tier={acct.badgeTier}
                                verified={acct.verified}
                                isOfficial={acct.isOfficial}
                                size={14}
                                holderHandle={acct.handle}
                              />
                              {acct.isOfficial && (
                                <span className="rounded bg-up/15 px-1.5 py-0.5 text-[9px] font-semibold text-up">
                                  Oficial
                                </span>
                              )}
                            </div>
                            <div className="truncate text-xs text-text-3">
                              {sanitizeRenderText(acct.handle)}
                              {acct.bio ? ` · ${sanitizeRenderText(acct.bio)}` : ''}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFollow(acct.id);
                          }}
                          className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                            following ? 'liquid-glass-pill text-text' : 'liquid-glass-light'
                          }`}
                        >
                          {following ? 'Seguindo' : 'Seguir'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Direct Matching Videos & Posts */}
          {exploreScope !== 'accounts' && (
            <div className="space-y-4">
              {exactScoredPosts.length > 0 && (
                <div>
                  {(searchQuery || selectedNiche) && (
                    <div className="mb-2 flex items-center justify-between px-4 text-xs font-semibold text-text">
                      <span className="flex items-center gap-1.5">
                        <Video size={13} className="text-up" />
                        Resultados ({exactScoredPosts.length})
                      </span>
                      {selectedNiche && (
                        <span className="text-[11px] font-normal text-up">{selectedNiche}</span>
                      )}
                    </div>
                  )}

                  <div className="grid w-full grid-cols-3 gap-0.5">
                    {exactScoredPosts.map(({ post: item }) => {
                      const imgSrc =
                        item.media?.posterUrl ||
                        (item.media?.kind !== 'video' ? item.media?.dataUrl : undefined);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            stopFeedAudio();
                            if (item.kind === 'reel') onOpenReel(item.id);
                            else onOpenPhotoPost(item);
                          }}
                          className="relative aspect-square w-full min-w-0 overflow-hidden bg-black text-left"
                        >
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={item.caption || 'Post no Explorar'}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                          ) : item.media?.kind === 'video' ? (
                            <VaultVideo
                              postId={item.id}
                              src={item.media.dataUrl}
                              posterUrl={item.media.posterUrl}
                              fallbackAlt={item.caption || 'Vídeo no Explorar'}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-surface-2 to-bg p-2 text-center">
                              <span className="line-clamp-3 text-[11px] font-medium text-text-2">
                                {item.caption || item.authorHandle}
                              </span>
                            </div>
                          )}
                          {item.kind === 'reel' && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white">
                              <Play size={10} fill="currentColor" />
                            </span>
                          )}
                          {item.niche && (
                            <span className="absolute bottom-1 left-1 max-w-[90%] truncate rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                              {item.niche}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Related / Close Niche Videos */}
              {relatedScoredPosts.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between px-4 text-xs font-semibold text-text-2">
                    <span className="flex items-center gap-1.5">
                      <Compass size={13} className="text-up" />
                      Vídeos relacionados / próximos ({relatedScoredPosts.length})
                    </span>
                  </div>
                  <div className="grid w-full grid-cols-3 gap-0.5">
                    {relatedScoredPosts.map(({ post: item, matchReason }) => {
                      const imgSrc =
                        item.media?.posterUrl ||
                        (item.media?.kind !== 'video' ? item.media?.dataUrl : undefined);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            stopFeedAudio();
                            if (item.kind === 'reel') onOpenReel(item.id);
                            else onOpenPhotoPost(item);
                          }}
                          className="relative aspect-square w-full min-w-0 overflow-hidden bg-black text-left"
                        >
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={item.caption || 'Related video'}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                          ) : item.media?.kind === 'video' ? (
                            <VaultVideo
                              postId={item.id}
                              src={item.media.dataUrl}
                              posterUrl={item.media.posterUrl}
                              fallbackAlt={item.caption || 'Vídeo relacionado'}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-surface-2 to-bg p-2 text-center">
                              <span className="line-clamp-3 text-[11px] font-medium text-text-2">
                                {item.caption || item.authorHandle}
                              </span>
                            </div>
                          )}
                          {item.kind === 'reel' && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white">
                              <Play size={10} fill="currentColor" />
                            </span>
                          )}
                          <span className="absolute bottom-1 left-1 max-w-[90%] truncate rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-medium text-up">
                            {matchReason || 'Próximo'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Live Music & Audio Discovery for Genre Searches (e.g. Funk, Trap, Phonk) */}
              {(nicheTracksLoading || nicheTracks.length > 0) && (
                <div className="px-4">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold text-text-2">
                    <span className="flex items-center gap-1.5">
                      <Music size={13} strokeWidth={1.5} className="text-up" />
                      Sons &amp; Trilhas relacionados
                    </span>
                    <span className="text-[10px] font-normal text-text-3">Prévias reais</span>
                  </div>
                  {nicheTracksLoading ? (
                    <div className="rounded-2xl bg-surface-1 px-4 py-4 text-center text-xs text-text-3 hairline">
                      Buscando sons relacionados…
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {nicheTracks.map((trk) => {
                        const playing = playingTrackId === trk.id;
                        return (
                          <div
                            key={trk.id}
                            className="flex items-center justify-between gap-2.5 rounded-xl bg-surface-1 px-3 py-2 hairline"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <img
                                src={trk.cover}
                                alt={trk.title}
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 shrink-0 rounded-lg object-cover"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-text">
                                  {trk.title}
                                </div>
                                <div className="truncate text-[11px] text-text-3">{trk.artist}</div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleExploreTrack(trk)}
                              aria-label={playing ? 'Pausar prévia' : 'Tocar prévia'}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cta text-cta-text"
                            >
                              {playing ? (
                                <Pause size={13} fill="currentColor" />
                              ) : (
                                <Play size={13} fill="currentColor" className="ml-0.5" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Clean Empty State if neither exact nor related videos exist */}
              {exactScoredPosts.length === 0 && relatedScoredPosts.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
                  <Compass size={26} className="text-text-3" />
                  <p className="text-sm font-medium text-text-2">
                    {searchQuery || selectedNiche
                      ? `Nenhum vídeo de "${searchQuery || selectedNiche}" publicado ainda`
                      : `Explore do ${brandName} está limpo`}
                  </p>
                  <p className="max-w-xs text-xs text-text-3">
                    {searchQuery || selectedNiche
                      ? 'Seja o primeiro a publicar um Take ou vídeo nesse nicho para aparecer aqui e em buscas próximas.'
                      : 'Vídeos, Takes e posts com nicho ou #hashtags publicados por contas reais aparecem aqui.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      stopFeedAudio();
                      onOpenComposer('reel', selectedNiche || '');
                    }}
                    className="liquid-glass-light mt-1 rounded-full px-4 py-2 text-xs font-semibold"
                  >
                    {selectedNiche ? `Postar Vídeo de ${selectedNiche}` : 'Publicar Vídeo / Take'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 px-3 pt-3 sm:px-4">
          {/* Momentos Card (VK Stories Strip) */}
          <div className="vk-card px-3.5 py-3">
            <div className="no-scrollbar flex items-start gap-4 overflow-x-auto">
              <div className="flex shrink-0 flex-col items-center gap-1.5">
                <div className="relative">
                  <button
                    onClick={() =>
                      myStories.length > 0
                        ? onViewStories(myStories, 0, user.name)
                        : onOpenStoryComposer()
                    }
                    aria-label="Seu momento"
                    className="block"
                  >
                    <Avatar name={user.name} src={user.avatar} size={56} ring={myStories.length > 0} />
                  </button>
                  <button
                    onClick={onOpenStoryComposer}
                    aria-label="Adicionar ao momento"
                    className="liquid-glass-light absolute -bottom-0.5 -right-0.5 z-10 flex h-6 w-6 items-center justify-center rounded-full ring-2 ring-surface-1"
                  >
                    <AnimatedIcon icon={Plus} size={13} />
                  </button>
                </div>
                <span className="max-w-[64px] truncate text-[11px] font-medium text-text-2">Seu momento</span>
              </div>

              {peerStoryGroups.map(([authorId, group]) => {
                const first = group[0];
                const storyAuthor = accountMap.get(authorId);
                const storyAuthorName = storyAuthor?.name || first.authorName;
                const storyAuthorAvatar = storyAuthor?.avatar ?? first.authorAvatar;
                const unseen = group.some((s) => !s.viewedByIds.includes(user.id));
                return (
                  <button
                    key={authorId}
                    onClick={() => onViewStories(group, 0, storyAuthorName)}
                    className="flex shrink-0 flex-col items-center gap-1.5"
                  >
                    <Avatar
                      name={storyAuthorName}
                      src={storyAuthorAvatar}
                      size={56}
                      ring={unseen}
                    />
                    <span className="max-w-[64px] truncate text-[11px] font-medium text-text-2">
                      {sanitizeRenderText(storyAuthorName.split(' ')[0])}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* VK-Style Quick Compose Wall Card */}
          <div className="vk-card p-3.5">
            <div className="flex items-center gap-2.5">
              <Avatar name={user.name} src={user.avatar} size={38} />
              <button
                type="button"
                onClick={() => {
                  stopFeedAudio();
                  onOpenComposer('post');
                }}
                className="flex min-h-[40px] flex-1 items-center rounded-full bg-surface-2/85 px-4 text-left text-xs font-medium text-text-3 hairline transition hover:bg-surface-2 hover:text-text"
              >
                No que você está pensando, {sanitizeRenderText(user.name.split(' ')[0])}?
              </button>
            </div>
            <div className="mt-2.5 flex items-center gap-2 pt-2.5 hairline-t">
              <button
                type="button"
                onClick={() => {
                  stopFeedAudio();
                  onOpenComposer('post');
                }}
                className="liquid-glass-pill flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] font-semibold"
              >
                <ImageIcon size={14} strokeWidth={1.5} className="text-accent" />
                Foto / Post
              </button>
              <button
                type="button"
                onClick={() => {
                  stopFeedAudio();
                  onOpenComposer('reel');
                }}
                className="liquid-glass-pill flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] font-semibold"
              >
                <Video size={14} strokeWidth={1.5} className="text-up" />
                Vídeo / Take
              </button>
              <button
                type="button"
                onClick={onOpenStoryComposer}
                className="liquid-glass-pill flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] font-semibold"
              >
                <Plus size={14} strokeWidth={1.5} className="text-accent" />
                Momento
              </button>
            </div>
          </div>

          {/* Feed Empty State vs Real Posts */}
          {visiblePosts.length === 0 ? (
            <div className="vk-card flex flex-col items-center justify-center gap-3 px-6 py-20 text-center">
              <ImageIcon size={28} className="text-text-3" />
              <p className="text-sm font-semibold text-text">Seu Feed está vazio</p>
              <p className="max-w-xs text-xs leading-relaxed text-text-3">
                Nenhuma publicação ainda. Tire uma foto, Boomerang ou vídeo para começar.
              </p>
              <button
                type="button"
                onClick={() => onOpenComposer('post')}
                className="liquid-glass-light mt-1 rounded-full px-5 py-2.5 text-xs font-semibold"
              >
                Criar Primeiro Post
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {visiblePosts.map((post) => {
                const isMe = post.authorId === user.id;
                const isLiked = post.likedByIds.includes(user.id);
                const isSaved = post.savedByIds.includes(user.id);
                const canDelete = isMe || canModerateUsers(user);
                const isAudioPlaying = playingPostId === post.id;
                const shouldBlur = Boolean(
                  user.settings?.blurSensitiveMedia &&
                    !isMe &&
                    !user.followingList.includes(post.authorId) &&
                    !revealedPostIds.includes(post.id)
                );

                const postAuthor = accountMap.get(post.authorId) ?? mergedAccountsMap.get(post.authorId);
                const authorName = postAuthor?.name || post.authorName;
                const authorHandle = postAuthor?.handle || post.authorHandle;
                const authorAvatar = postAuthor?.avatar ?? post.authorAvatar;
                const authorVerified = postAuthor ? postAuthor.verified : post.authorVerified;
                const authorBadgeTier = postAuthor ? postAuthor.badgeTier : post.authorBadgeTier;
                const authorIsOfficial = Boolean(postAuthor?.isOfficial ?? post.isOfficial);

                return (
                  <article key={post.id} className="vk-card p-4 transition">
                    <div className="mb-3 flex items-center justify-between">
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => openPostAuthorProfile(post, postAuthor)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openPostAuthorProfile(post, postAuthor);
                          }
                        }}
                        className="flex min-w-0 cursor-pointer items-center gap-3 text-left transition hover:opacity-90"
                      >
                        <Avatar
                          name={authorName}
                          src={authorAvatar}
                          size={38}
                          ring={authorIsOfficial}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-text">
                              {sanitizeRenderText(authorName)}
                            </span>
                            <VerifiedBadge
                              tier={authorBadgeTier}
                              verified={authorVerified}
                              isOfficial={authorIsOfficial}
                              size={14}
                              holderHandle={authorHandle}
                            />
                            {authorIsOfficial && (
                              <span className="rounded bg-up/15 px-1.5 py-0.5 text-[9px] font-semibold text-up">
                                Oficial
                              </span>
                            )}
                            {isMe &&
                              user.badges.slice(0, 2).map((b) => (
                                <img
                                  key={b.id}
                                  src={b.dataUrl}
                                  alt={sanitizeRenderText(b.label)}
                                  title={sanitizeRenderText(b.label)}
                                  className="h-4 w-4 object-contain"
                                />
                              ))}
                          </div>
                          <div className="text-xs text-text-3">
                            {sanitizeRenderText(authorHandle)} · {timeAgo(post.createdAt)}
                          </div>
                        </div>
                      </div>

                      <div className="relative flex items-center gap-2">
                        {!isMe && (
                          <button
                            type="button"
                            onClick={() => onToggleFollow(post.authorId)}
                            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                              user.followingList.includes(post.authorId)
                                ? 'liquid-glass-pill text-text-2 hover:text-text'
                                : 'liquid-glass-light'
                            }`}
                          >
                            {user.followingList.includes(post.authorId) ? 'Seguindo' : 'Seguir'}
                          </button>
                        )}

                        {post.kind === 'reel' && (
                          <button
                            onClick={() => {
                              stopFeedAudio();
                              onOpenReel(post.id);
                            }}
                            className="liquid-glass-pill flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                          >
                            <Play size={11} fill="currentColor" />
                            Take
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setOpenMenuId((id) => (id === post.id ? null : post.id))}
                          aria-label="Opções do post"
                          className="flex h-8 w-8 items-center justify-center rounded-full text-text-3 hover:bg-surface-2 hover:text-text"
                        >
                          <AnimatedIcon icon={MoreHorizontal} size={16} />
                        </button>

                        {openMenuId === post.id && (
                          <div className="absolute right-0 top-9 z-30 w-48 overflow-hidden rounded-xl bg-surface-2 shadow-2xl hairline">
                            {canModerateTarget(
                              user,
                              postAuthor ||
                                buildNewUser({
                                  id: post.authorId,
                                  name: post.authorName,
                                  handle: post.authorHandle,
                                  isOfficial: post.isOfficial,
                                })
                            ) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  openPostAuthorProfile(post, postAuthor);
                                }}
                                className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-up hover:bg-surface-3"
                              >
                                <ShieldAlert size={13} />
                                {canAccessFounderDashboard(user)
                                  ? 'Ferramentas do Fundador'
                                  : 'Moderar conta'}
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onDeletePost(post.id);
                                }}
                                className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-down hover:bg-surface-3"
                              >
                                <Trash2 size={13} />
                                Excluir
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onReport({
                                  targetType: post.kind,
                                  targetId: post.id,
                                  targetUserId: post.authorId,
                                  targetHandle: post.authorHandle,
                                  contentPreview: post.caption || post.media?.name || 'Post',
                                });
                              }}
                              className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-text hover:bg-surface-3"
                            >
                              <Flag size={13} />
                              Denunciar
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {(post.caption || post.niche) && (
                      <div className="mb-3 space-y-1.5">
                        {post.niche && (
                          <button
                            type="button"
                            onClick={() => {
                              setMode('explore');
                              setSelectedNiche(post.niche!);
                            }}
                            className="inline-flex items-center rounded-full bg-surface-2 px-2.5 py-0.5 text-[10px] font-semibold text-up hairline hover:bg-surface-3"
                          >
                            {sanitizeRenderText(post.niche)}
                          </button>
                        )}
                        {post.caption && (
                          <p className="text-[14px] leading-relaxed text-text">
                            {sanitizeRenderText(post.caption)}
                          </p>
                        )}
                      </div>
                    )}

                    {post.media && (
                      <div
                        className="relative mb-3 cursor-pointer overflow-hidden rounded-2xl bg-black hairline"
                        onClick={() => {
                          if (shouldBlur) {
                            setRevealedPostIds((prev) => [...prev, post.id]);
                            return;
                          }
                          stopFeedAudio();
                          if (post.kind === 'reel') onOpenReel(post.id);
                          else onOpenPhotoPost(post);
                        }}
                      >
                        <div className={shouldBlur ? 'blur-xl scale-105 transition' : 'transition'}>
                          {post.media.kind === 'video' ? (
                            <div
                              className="relative flex w-full items-center justify-center overflow-hidden bg-black"
                              data-landscape={landscapeVideoIds[post.id] ? '1' : '0'}
                            >
                              <VaultVideo
                                postId={post.id}
                                src={post.media.dataUrl}
                                posterUrl={post.media.posterUrl}
                                fallbackAlt={sanitizeRenderText(post.caption) || 'Vídeo do feed'}
                                autoPlay
                                loop
                                muted
                                playsInline
                                onLoadedMetadata={(e) => {
                                  const v = e.currentTarget;
                                  if (v.videoWidth > v.videoHeight) {
                                    setLandscapeVideoIds((prev) =>
                                      prev[post.id] ? prev : { ...prev, [post.id]: true }
                                    );
                                  }
                                }}
                                className="block max-h-[540px] w-full h-auto bg-black object-contain"
                              />
                              {post.media.textOverlays?.map((ov) => (
                                <span
                                  key={ov.id}
                                  style={{ left: `${ov.x}%`, top: `${ov.y}%`, color: ov.color }}
                                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-lg bg-black/50 px-2.5 py-1 text-sm font-bold shadow"
                                >
                                  {sanitizeRenderText(ov.text)}
                                </span>
                              ))}
                              <div className="pointer-events-none absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
                                <Play size={14} fill="currentColor" />
                              </div>
                            </div>
                          ) : (
                            <div className="flex w-full items-center justify-center overflow-hidden bg-black">
                              <img
                                src={post.media.dataUrl}
                                alt={sanitizeRenderText(post.caption) || 'Imagem do post'}
                                referrerPolicy="no-referrer"
                                className="block max-h-[540px] w-full h-auto bg-black object-contain"
                              />
                            </div>
                          )}
                        </div>

                        {shouldBlur && (
                          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1.5 bg-black/55 text-center">
                            <EyeOff size={20} className="text-white" />
                            <span className="text-xs font-semibold text-white">
                              Mídia protegida (conta não seguida)
                            </span>
                            <span className="text-[11px] text-white/80">Toque para revelar</span>
                          </div>
                        )}

                        {post.music && post.kind === 'post' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePostAudio(post);
                            }}
                            aria-label={isAudioPlaying ? 'Silenciar música do post' : 'Tocar música do post'}
                            className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 rounded-xl bg-black/75 px-3 py-1.5 text-left backdrop-blur-md hairline"
                          >
                            <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-white">
                              <Music size={12} strokeWidth={1.5} className="shrink-0 text-up" />
                              <span className="truncate">
                                ♪ {post.music.title} — {post.music.artist}
                              </span>
                            </span>
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-white">
                              {isAudioPlaying ? <Volume2 size={12} /> : <VolumeX size={12} />}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1.5 text-text-2">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onToggleLike(post.id)}
                          className={`liquid-glass-pill flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tabular-nums transition ${
                            isLiked ? 'text-down' : 'text-text-2 hover:text-text'
                          }`}
                        >
                          <AnimatedIcon
                            icon={Heart}
                            variant="pulse"
                            active={isLiked}
                            size={16}
                            fill={isLiked ? 'currentColor' : 'none'}
                          />
                          <span>{formatCount(post.likes)}</span>
                        </button>

                        <button
                          onClick={() => onOpenComments(post)}
                          className="liquid-glass-pill flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tabular-nums text-text-2 transition hover:text-text"
                        >
                          <AnimatedIcon icon={MessageCircle} size={16} />
                          <span>{formatCount(post.comments.length)}</span>
                        </button>

                        <button
                          onClick={() => {
                            stopFeedAudio();
                            setSharingPost(post);
                          }}
                          aria-label="Compartilhar post"
                          className="liquid-glass-pill flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-text-2 transition hover:text-text"
                        >
                          <AnimatedIcon icon={Share2} variant="send" size={15} />
                        </button>
                      </div>

                      <button
                        onClick={() => onToggleSave(post.id)}
                        aria-label="Salvar post"
                        className={`liquid-glass-pill flex min-h-[34px] min-w-[36px] items-center justify-center rounded-full px-2.5 transition ${
                          isSaved ? 'text-accent' : 'text-text-2 hover:text-text'
                        }`}
                      >
                        <AnimatedIcon
                          icon={Bookmark}
                          variant="pulse"
                          active={isSaved}
                          size={16}
                          fill={isSaved ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <ShareModal
        open={Boolean(sharingPost)}
        post={sharingPost}
        onClose={() => setSharingPost(null)}
      />

      <UserProfileSheet
        open={Boolean(inspectingAccount)}
        onClose={() => {
          setInspectingAccountId(null);
          setInspectingFallbackAccount(null);
        }}
        account={inspectingAccount}
        currentUser={user}
        accounts={mergedAccounts}
        posts={posts}
        onToggleFollow={onToggleFollow}
        onStartDirectChat={onStartDirectChat}
        onOpenPhotoPost={onOpenPhotoPost}
        onOpenReel={onOpenReel}
        onSelectAccount={(acct) => {
          setInspectingFallbackAccount(null);
          setInspectingAccountId(acct.id);
        }}
        onModerationChanged={onAccountsChanged}
      />
    </div>
  );
}
