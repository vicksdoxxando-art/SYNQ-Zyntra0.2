import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Bookmark,
  ChevronDown,
  ExternalLink,
  Grid3X3,
  Link2,
  Lock,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  QrCode,
} from 'lucide-react';
import {
  getOriginalCallerAccount,
  getReturnOwnerId,
  type AuthUser,
  type Post,
  type ProfileHighlight,
  type StoryItem,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { FollowListSheet } from '@/components/FollowListSheet';
import { UserProfileSheet } from '@/components/UserProfileSheet';
import { VaultVideo } from '@/components/VaultVideo';
import { PLATFORM_META, PlatformIcon } from '@/components/BrandIcons';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { GlassNavIcon } from '@/components/GlassNavIcon';
import {
  displayDomain,
  formatCount,
  formatDuration,
  sanitizeExternalUrl,
} from '@/utils/format';
import { ambientPlayer } from '@/utils/audio';
import { sanitizeRenderText } from '@/utils/sanitize';

interface ProfileViewProps {
  user: AuthUser;
  accounts: AuthUser[];
  posts: Post[];
  stories: StoryItem[];
  highlights: ProfileHighlight[];
  onEditProfile: () => void;
  onOpenConnections: () => void;
  onOpenBioMusicPicker: () => void;
  onOpenAccountSwitcher?: () => void;
  onOpenSettings: () => void;
  onReturnPersonalOwner?: () => void;
  onOpenQrShare: () => void;
  onOpenStoryComposer: () => void;
  onOpenHighlightComposer: () => void;
  onViewStories: (items: StoryItem[], startIdx: number, title?: string, highlightId?: string | null) => void;
  onOpenPhotoPost: (post: Post) => void;
  onOpenReel: (reelId: string) => void;
  onToggleFollow: (targetUserId: string) => void;
  onRemoveFollower?: (followerId: string) => void;
  onStartDirectChat?: (peer: AuthUser) => void;
  onSettingsUpdated: () => void;
}

export function ProfileView({
  user,
  accounts,
  posts,
  stories,
  highlights,
  onEditProfile,
  onOpenConnections,
  onOpenBioMusicPicker,
  onOpenAccountSwitcher,
  onOpenSettings,
  onReturnPersonalOwner,
  onOpenQrShare,
  onOpenStoryComposer,
  onOpenHighlightComposer,
  onViewStories,
  onOpenPhotoPost,
  onOpenReel,
  onToggleFollow,
  onRemoveFollower,
  onStartDirectChat,
  onSettingsUpdated,
}: ProfileViewProps) {
  const [tab, setTab] = useState<'posts' | 'reels' | 'saved'>('posts');
  const [bioPlaying, setBioPlaying] = useState(false);
  const [spotifyPlaying, setSpotifyPlaying] = useState(false);
  const [spotifyElapsed, setSpotifyElapsed] = useState(user.spotifyActivity.elapsedSec);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingExternalUrl, setPendingExternalUrl] = useState<string | null>(null);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [inspectingAccountId, setInspectingAccountId] = useState<string | null>(null);

  const inspectingAccount = accounts.find((a) => a.id === inspectingAccountId) ?? null;

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const myStories = stories.filter((s) => s.authorId === user.id);
  const myHighlights = highlights.filter((h) => h.ownerId === user.id);
  const hasStoryRing = myStories.length > 0;
  const safeHref = sanitizeExternalUrl(user.link);

  const stopAllAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    ambientPlayer.stop();
  };

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, []);

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const followerIdSet = new Set<string>(user.followersList || []);
  for (const a of accounts) {
    if ((a.followingList || []).includes(user.id)) {
      followerIdSet.add(a.id);
    }
  }
  const followerCount = Array.from(followerIdSet).filter((id) => {
    const found = accountMap.get(id);
    return Boolean(found && !found.suspended);
  }).length;
  const followingCount = Array.from(new Set(user.followingList || [])).filter((id) => {
    const found = accountMap.get(id);
    return Boolean(found && !found.suspended);
  }).length;

  useEffect(() => {
    setFollowModalTab(null);
    setInspectingAccountId(null);
  }, [user.id]);

  // Hardware Back support inside ProfileView modals/sheets
  useEffect(() => {
    const hasSubOverlay =
      Boolean(pendingExternalUrl) ||
      followModalTab !== null ||
      Boolean(inspectingAccountId);
    if (!hasSubOverlay) return;
    const onBack = (ev: Event) => {
      ev.preventDefault();
      if (pendingExternalUrl) {
        setPendingExternalUrl(null);
        return;
      }
      if (inspectingAccountId) {
        setInspectingAccountId(null);
        return;
      }
      if (followModalTab !== null) {
        setFollowModalTab(null);
      }
    };
    window.addEventListener('synq:back', onBack);
    return () => window.removeEventListener('synq:back', onBack);
  }, [pendingExternalUrl, followModalTab, inspectingAccountId]);

  useEffect(() => {
    setSpotifyElapsed(user.spotifyActivity.elapsedSec);
    setBioPlaying(false);
    setSpotifyPlaying(false);
    stopAllAudio();
  }, [user.id, user.bioSong?.id, user.spotifyActivity.title]);

  // Live timer for Spotify progress & Discord Gaming elapsed time
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      if (spotifyPlaying) {
        setSpotifyElapsed((prev) =>
          prev + 1 >= user.spotifyActivity.durationSec ? 0 : prev + 1
        );
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [spotifyPlaying, user.spotifyActivity.durationSec]);

  const startTrackAudio = (
    previewUrl: string | undefined,
    startSec: number,
    kind: 'bio' | 'spotify',
    onEnd: () => void
  ) => {
    stopAllAudio();
    if (previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = previewUrl;
      audioRef.current.currentTime = startSec;
      audioRef.current.onended = onEnd;
      void audioRef.current.play().catch(() => {
        if (kind === 'bio') {
          ambientPlayer.start(kind);
        } else {
          onEnd();
        }
      });
    } else if (kind === 'bio') {
      ambientPlayer.start(kind);
    } else {
      onEnd();
    }
  };

  const toggleBioSong = () => {
    if (!user.bioSong) return;
    if (bioPlaying) {
      setBioPlaying(false);
      stopAllAudio();
    } else {
      setSpotifyPlaying(false);
      setBioPlaying(true);
      startTrackAudio(user.bioSong.previewUrl, user.bioSong.startSec ?? 0, 'bio', () =>
        setBioPlaying(false)
      );
    }
  };

  const toggleSpotify = () => {
    if (!user.spotifyActivity.previewUrl) return;
    if (spotifyPlaying) {
      setSpotifyPlaying(false);
      stopAllAudio();
    } else {
      setBioPlaying(false);
      setSpotifyPlaying(true);
      startTrackAudio(user.spotifyActivity.previewUrl, 0, 'spotify', () =>
        setSpotifyPlaying(false)
      );
    }
  };

  const connectedPlatforms = (user.connections || []).filter((c) => c.connected && c.showOnProfile);
  const spotifyConn = (user.connections || []).find((c) => c.platform === 'spotify');
  const showSpotifyCard = Boolean(
    spotifyConn?.connected &&
      user.spotifyActivity.active &&
      user.spotifyActivity.title
  );
  const activeGames = (user.connections || []).filter(
    (c) => c.platform !== 'spotify' && c.connected && c.playingNow && c.currentGame?.trim()
  );
  const returnOwner = user.isOfficial ? getOriginalCallerAccount(user) : null;
  const canReturnOwner = Boolean(user.isOfficial && getReturnOwnerId() && onReturnPersonalOwner);

  const myPosts = posts.filter((p) => p.authorId === user.id);
  const myReels = myPosts.filter((p) => p.kind === 'reel');
  const savedPosts = posts.filter((p) => p.savedByIds.includes(user.id));
  const gridItems = tab === 'posts' ? myPosts : tab === 'reels' ? myReels : savedPosts;

  const spotifyPct = Math.min(
    100,
    Math.max(0, (spotifyElapsed / Math.max(1, user.spotifyActivity.durationSec)) * 100)
  );

  const canRenderBanner = Boolean(user.banner);

  return (
    <div className="pb-24">
      {/* Cover Banner with quick edit trigger in bottom-right corner (avatar remains unobstructed on left) */}
      <div className="relative h-36 w-full overflow-hidden bg-surface-2 sm:h-48 lg:h-56">
        {canRenderBanner ? (
          <img
            src={user.banner}
            alt="Profile banner"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-surface-2 to-bg" />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-bg/75 via-transparent to-transparent" />
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Abrir Configurações"
          className="liquid-glass-btn absolute right-3 top-3 z-20 flex min-h-[34px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-sm lg:right-8 lg:top-4"
        >
          <GlassNavIcon name="settings" size={18} />
          Configurações
        </button>
        <button
          type="button"
          onClick={onEditProfile}
          className="liquid-glass-btn absolute bottom-3 right-3 z-20 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold lg:bottom-4 lg:right-8"
        >
          <Pencil size={11} />
          Editar capa
        </button>
      </div>

      {/* Responsive Desktop 2-Column VK Wall Layout */}
      <div className="mx-auto w-full max-w-6xl px-3 sm:px-4 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-8">
        <div className="relative min-w-0 space-y-3">
        <div className="vk-card relative z-10 -mt-6 p-4">
        <div className="flex items-end justify-between">
          <div className="relative z-20 -mt-14 flex items-end gap-3">
            <div className="relative z-20">
              <button
                type="button"
                onClick={() =>
                  hasStoryRing
                    ? onViewStories(myStories, 0, user.name, null)
                    : onOpenStoryComposer()
                }
                aria-label={hasStoryRing ? 'Ver seu momento' : 'Adicionar um momento'}
                className="block rounded-full bg-surface-1 p-[3px] shadow-xl"
              >
                <Avatar
                  name={user.name}
                  src={user.avatar}
                  size={84}
                  ring={hasStoryRing}
                />
              </button>

              <button
                type="button"
                onClick={onOpenStoryComposer}
                aria-label="Publicar no Momento"
                title="Publicar no Momento"
                className="liquid-glass-light absolute bottom-0.5 right-0.5 z-30 flex h-7 w-7 items-center justify-center rounded-full shadow-md ring-[3px] ring-surface-1"
              >
                <Plus size={15} strokeWidth={1.5} />
              </button>
            </div>

            {(user.statusBubble.text || user.statusBubble.emoji) && (
              <button
                type="button"
                onClick={onEditProfile}
                className="relative mb-2 max-w-[210px] text-left"
              >
                <div className="relative rounded-2xl bg-surface-2 px-3 py-1.5 text-xs text-text shadow-md hairline">
                  <span className="mr-1.5">{user.statusBubble.emoji}</span>
                  <span className="text-text-2">{sanitizeRenderText(user.statusBubble.text)}</span>
                </div>
                <span className="absolute -bottom-1.5 left-2 h-2 w-2 rounded-full bg-surface-2 hairline" />
                <span className="absolute -bottom-3 left-0.5 h-1.5 w-1.5 rounded-full bg-surface-2 hairline" />
              </button>
            )}
          </div>
        </div>

        {/* Name, Verified Checkmark, Custom PNG/GIF Badges, Handle & Real Follower/Following Counts */}
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-text">
              {sanitizeRenderText(user.name)}
            </h1>
            <VerifiedBadge
              tier={user.badgeTier}
              verified={user.verified}
              isOfficial={user.isOfficial}
              size={17}
              holderHandle={user.handle}
            />
            {user.badges.map((badge) => (
              <span
                key={badge.id}
                title={sanitizeRenderText(badge.label)}
                className="inline-flex items-center"
              >
                <img
                  src={badge.dataUrl}
                  alt={sanitizeRenderText(badge.label)}
                  className="h-5 w-5 rounded-sm object-contain"
                />
              </span>
            ))}
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-2">
            {onOpenAccountSwitcher ? (
              <button
                type="button"
                onClick={onOpenAccountSwitcher}
                className="inline-flex items-center gap-1 rounded-md py-1 font-medium text-text-2 touch-manipulation transition hover:text-text"
                title="Trocar de perfil"
              >
                <span>{user.handle}</span>
                <ChevronDown size={13} />
              </button>
            ) : (
              <span>{user.handle}</span>
            )}
            {user.isOfficial && (
              <span className="rounded bg-up/15 px-1.5 py-0.5 text-[10px] font-semibold text-up">
                Oficial SYNQ
              </span>
            )}
            {user.settings?.privateAccount && (
              <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-text-2 hairline">
                <Lock size={9} /> Privada
              </span>
            )}
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setFollowModalTab('followers')}
              className="tabular-nums hover:text-text transition"
            >
              <strong className="font-semibold text-text">
                {formatCount(followerCount)}
              </strong>{' '}
              seguidores
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setFollowModalTab('following')}
              className="tabular-nums hover:text-text transition"
            >
              <strong className="font-semibold text-text">
                {formatCount(followingCount)}
              </strong>{' '}
              seguindo
            </button>
          </div>

          {canReturnOwner && (
            <button
              type="button"
              onClick={() => onReturnPersonalOwner?.()}
              className="mt-2.5 flex items-center gap-1.5 rounded-full bg-up/15 px-3 py-1.5 text-[11px] font-semibold text-up hover:bg-up/25"
            >
              <ArrowLeftRight size={12} />
              Voltar para {returnOwner?.handle || 'Conta Pessoal'}
            </button>
          )}
        </div>

        {/* Written Bio + Safe Link */}
        {user.bio && (
          <p className="mt-3 text-sm leading-relaxed text-text">{sanitizeRenderText(user.bio)}</p>
        )}
        {safeHref && (
          user.settings?.confirmExternalLinks ? (
            <button
              type="button"
              onClick={() => setPendingExternalUrl(safeHref)}
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-up hover:underline"
            >
              <ExternalLink size={12} />
              {displayDomain(safeHref)}
            </button>
          ) : (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-up hover:underline"
            >
              <ExternalLink size={12} />
              {displayDomain(safeHref)}
            </a>
          )
        )}

        {/* Connected Platform Badges */}
        {connectedPlatforms.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {connectedPlatforms.map((conn) => {
              const meta = PLATFORM_META[conn.platform];
              return (
                <button
                  key={conn.platform}
                  type="button"
                  onClick={onOpenConnections}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-surface-1 px-2.5 py-1.5 text-[11px] font-medium text-text hairline transition hover:bg-surface-2"
                >
                  <PlatformIcon platform={conn.platform} size={13} />
                  <span className="text-text-2">{meta.label}:</span>
                  <span className="text-text">{conn.username || 'Vinculado'}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenConnections}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-surface-1 px-2.5 py-1.5 text-[11px] font-medium text-text-2 hairline transition hover:bg-surface-2 hover:text-text"
          >
            <Link2 size={12} className="text-up" />
            Vincular Spotify, Steam e consoles
          </button>
        )}

        {/* WIDGET 1: Slim Instagram-Style Bio Song Player right below written bio */}
        {user.bioSong ? (
          <div className="mt-3.5 flex items-center gap-3 rounded-xl bg-surface-1 px-3 py-2 hairline">
            <button
              type="button"
              onClick={onOpenBioMusicPicker}
              aria-label="Alterar música da bio"
              className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-surface-2"
            >
              <img
                src={user.bioSong.cover}
                alt={user.bioSong.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>

            <button
              type="button"
              onClick={onOpenBioMusicPicker}
              className="min-w-0 flex-1 text-left"
            >
              <div className="flex items-center gap-2">
                <span className="truncate text-xs font-semibold text-text">
                  {user.bioSong.title}
                </span>
                {user.bioSong.explicit && (
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] bg-surface-3 text-[8px] font-bold text-text-2">
                    E
                  </span>
                )}
                {bioPlaying && (
                  <span className="flex h-3 items-end gap-[2px] shrink-0" aria-hidden="true">
                    <span className="animate-eq-1 h-3 w-[2px] rounded-full bg-up" />
                    <span className="animate-eq-2 h-3 w-[2px] rounded-full bg-up" />
                    <span className="animate-eq-3 h-3 w-[2px] rounded-full bg-up" />
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-text-2">
                {user.bioSong.artist} · {user.bioSong.durationSec}s
              </div>
            </button>

            <button
              type="button"
              onClick={toggleBioSong}
              aria-label={bioPlaying ? 'Pausar música da bio' : 'Tocar música da bio'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-text transition hover:bg-surface-3"
            >
              {bioPlaying ? <Pause size={14} /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenBioMusicPicker}
            className="mt-3.5 flex w-full items-center justify-between rounded-xl bg-surface-1 px-3.5 py-2.5 text-left text-xs text-text-2 hairline transition hover:bg-surface-2 hover:text-text"
          >
            <span className="flex items-center gap-2">
              <Music size={14} strokeWidth={1.5} className="text-up" />
              Adicionar Música na Bio (15s–30s)
            </span>
            <Plus size={14} />
          </button>
        )}

        {/* Action Row Below Bio & Bio Song: Apple Liquid Glass Capsules */}
        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            onClick={onEditProfile}
            className="liquid-glass-btn flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold"
          >
            <AnimatedIcon icon={Pencil} size={13} />
            Editar Perfil
          </button>

          <button
            type="button"
            onClick={onOpenQrShare}
            className="liquid-glass-btn flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold"
          >
            <AnimatedIcon icon={QrCode} size={13} />
            Compartilhar
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Privacidade, Segurança e Configurações"
            title="Configurações & Defesa"
            className="liquid-glass-btn flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full"
          >
            <GlassNavIcon name="settings" size={24} />
          </button>

          {onOpenAccountSwitcher && (
            <button
              type="button"
              onClick={onOpenAccountSwitcher}
              aria-label="Trocar de perfil"
              title="Trocar de perfil"
              className="liquid-glass-btn flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full touch-manipulation"
            >
              <AnimatedIcon icon={ArrowLeftRight} size={15} />
            </button>
          )}

          {canReturnOwner && (
            <button
              type="button"
              onClick={onReturnPersonalOwner}
              aria-label="Voltar para conta Fundador"
              title="Voltar ao Fundador"
              className="liquid-glass-accent flex h-[40px] shrink-0 items-center gap-1 rounded-full px-3 text-[11px] font-semibold"
            >
              <AnimatedIcon icon={ArrowLeftRight} size={12} />
              Voltar
            </button>
          )}
        </div>
        </div>

        {/* VK-Style Friends / Following Mini-Card */}
        {(() => {
          const followingAccounts = (user.followingList || [])
            .map((id) => accountMap.get(id))
            .filter((acct): acct is AuthUser => Boolean(acct && !acct.suspended));
          const previewList = followingAccounts.slice(0, 6);
          return (
            <div className="vk-card p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setFollowModalTab('following')}
                  className="text-xs font-bold text-text hover:text-accent transition"
                >
                  Amigos &amp; Seguindo{' '}
                  <span className="font-semibold text-text-3 tabular-nums">
                    ({followingCount})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setFollowModalTab('followers')}
                  className="liquid-glass-pill rounded-full px-2.5 py-1 text-[10px] font-semibold"
                >
                  Ver todos
                </button>
              </div>
              {previewList.length > 0 ? (
                <div className="no-scrollbar flex items-center gap-3 overflow-x-auto pb-0.5">
                  {previewList.map((friend) => (
                    <button
                      key={friend.id}
                      type="button"
                      onClick={() => setInspectingAccountId(friend.id)}
                      className="flex w-12 shrink-0 flex-col items-center gap-1 text-center transition hover:opacity-85"
                    >
                      <Avatar name={friend.name} src={friend.avatar} size={42} />
                      <span className="w-full truncate text-[10px] font-medium text-text-2">
                        {sanitizeRenderText(friend.name.split(' ')[0])}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-text-3">
                  Siga contas no Explorar para ver seus amigos e atualizações aqui.
                </p>
              )}
            </div>
          );
        })()}

        {/* Horizontal Highlights (+ New) Row */}
        <div className="mt-4">
          <div className="no-scrollbar flex items-start gap-3.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={onOpenHighlightComposer}
              className="flex shrink-0 flex-col items-center gap-1.5"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-1 text-text-2 hairline transition hover:bg-surface-2 hover:text-text">
                <Plus size={20} />
              </span>
              <span className="text-[11px] text-text-2">Novo</span>
            </button>

            {myHighlights.map((hl) => (
              <button
                key={hl.id}
                type="button"
                onClick={() => onViewStories(hl.items, 0, hl.title, hl.id)}
                className="flex shrink-0 flex-col items-center gap-1.5"
              >
                <span className="h-14 w-14 overflow-hidden rounded-full bg-surface-1 p-[2px] hairline">
                  <img
                    src={hl.coverUrl}
                    alt={sanitizeRenderText(hl.title)}
                    referrerPolicy="no-referrer"
                    className="h-full w-full rounded-full object-cover"
                  />
                </span>
                <span className="max-w-[60px] truncate text-[11px] text-text-2">
                  {sanitizeRenderText(hl.title)}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* WIDGET 2: Real-Time "Listening to Spotify" Activity Card */}
        {showSpotifyCard && (
          <div className="mt-4 rounded-2xl bg-surface-1 p-3.5 hairline">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PlatformIcon platform="spotify" size={16} />
                <span className="text-[11px] font-semibold tracking-wide text-text-2">
                  Ouvindo no Spotify
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {(() => {
                  const safeSpotUrl = user.spotifyActivity.externalUrl
                    ? sanitizeExternalUrl(user.spotifyActivity.externalUrl)
                    : null;
                  return safeSpotUrl ? (
                    <a
                      href={safeSpotUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Abrir música no Spotify"
                      className="flex h-7 items-center gap-1 rounded-full bg-surface-2 px-2.5 text-[10px] font-semibold text-text hairline transition hover:bg-surface-3"
                    >
                      <ExternalLink size={11} />
                      Abrir
                    </a>
                  ) : null;
                })()}
                {user.spotifyActivity.previewUrl && (
                  <button
                    type="button"
                    onClick={toggleSpotify}
                    aria-label={spotifyPlaying ? 'Pausar prévia do Spotify' : 'Ouvir prévia do Spotify'}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-2 text-text transition hover:bg-surface-3"
                  >
                    {spotifyPlaying ? (
                      <Pause size={12} />
                    ) : (
                      <Play size={12} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {user.spotifyActivity.cover ? (
                <img
                  src={user.spotifyActivity.cover}
                  alt={user.spotifyActivity.album || user.spotifyActivity.title}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 rounded-xl object-cover hairline"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-surface-2 hairline">
                  <PlatformIcon platform="spotify" size={24} />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-text">
                  {user.spotifyActivity.title}
                </div>
                <div className="truncate text-xs text-text-2">
                  {user.spotifyActivity.artist}
                </div>
                {user.spotifyActivity.album && (
                  <div className="truncate text-[11px] text-text-3">
                    {user.spotifyActivity.album}
                  </div>
                )}
              </div>
            </div>

            {user.spotifyActivity.durationSec > 0 && (
              <div className="mt-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-[#1ED760] transition-[width] duration-300"
                    style={{ width: `${spotifyPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] tabular-nums text-text-3">
                  <span>{formatDuration(spotifyElapsed)}</span>
                  <span>{formatDuration(user.spotifyActivity.durationSec)}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* WIDGET 3: Discord Gaming Activity Cards ("Jogando agora") */}
        {activeGames.map((gameConn) => {
          const meta = PLATFORM_META[gameConn.platform];
          const elapsedSec = gameConn.startedAt
            ? Math.max(0, Math.floor((nowMs - gameConn.startedAt) / 1000))
            : 0;
          return (
            <div
              key={gameConn.platform}
              className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-surface-1 p-3.5 hairline"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hairline"
                  style={{ backgroundColor: meta.bgTint }}
                >
                  <PlatformIcon platform={gameConn.platform} size={22} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold tracking-wide text-text-2">
                    Jogando agora · {meta.label}
                  </div>
                  <div className="truncate text-sm font-semibold text-text">
                    {gameConn.currentGame}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-up">
                    {formatDuration(elapsedSec)} em sessão
                  </div>
                </div>
              </div>
              {gameConn.username && (
                <span className="shrink-0 rounded-lg bg-surface-2 px-2 py-1 text-[11px] font-medium text-text-2 hairline">
                  {gameConn.username}
                </span>
              )}
            </div>
          );
        })}
        </div>

        {/* Right Desktop Column: VK Wall Content Card Tabs & Responsive Grid */}
        <div className="mt-3 min-w-0 lg:mt-4">
          {/* Profile Content Tabs */}
          <div className="vk-card grid grid-cols-3 gap-1.5 p-1.5">
            <button
              onClick={() => setTab('posts')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition ${
                tab === 'posts' ? 'liquid-glass-light shadow-sm' : 'text-text-3 hover:text-text'
              }`}
            >
              <Grid3X3 size={15} />
              Posts
            </button>
            <button
              onClick={() => setTab('reels')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition ${
                tab === 'reels' ? 'liquid-glass-light shadow-sm' : 'text-text-3 hover:text-text'
              }`}
            >
              <Play size={14} fill={tab === 'reels' ? 'currentColor' : 'none'} />
              Takes
            </button>
            <button
              onClick={() => setTab('saved')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition ${
                tab === 'saved' ? 'liquid-glass-light shadow-sm' : 'text-text-3 hover:text-text'
              }`}
            >
              <Bookmark size={15} />
              Salvos
            </button>
          </div>

          {/* Responsive 3/4-Column Grid */}
          {gridItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-text-3">
              {tab === 'saved' ? 'Nenhum post salvo ainda.' : 'Nenhuma publicação ainda.'}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 pt-2 xl:grid-cols-4">
          {gridItems.map((item) => {
            const imgSrc =
              item.media?.posterUrl ||
              (item.media?.kind !== 'video' ? item.media?.dataUrl : undefined);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.kind === 'reel') onOpenReel(item.id);
                  else onOpenPhotoPost(item);
                }}
                className="relative aspect-square w-full overflow-hidden bg-black text-left"
              >
                {imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={item.caption || 'Grid item'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                  />
                ) : item.media?.kind === 'video' ? (
                  <VaultVideo
                    postId={item.id}
                    src={item.media.dataUrl}
                    posterUrl={item.media.posterUrl}
                    fallbackAlt={item.caption || 'Vídeo no perfil'}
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
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white">
                    <Play size={10} fill="currentColor" />
                  </span>
                )}
              </button>
            );
          })}
          </div>
          )}
        </div>
      </div>

      {/* Safe External Link Warning Modal */}
      {pendingExternalUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-5 backdrop-blur-sm">
          <div className="w-full max-w-sm space-y-3 rounded-2xl bg-surface-1 p-5 hairline">
            <div className="flex items-center gap-2 text-xs font-semibold text-up">
              <ExternalLink size={14} />
              Verificação de Link Externo
            </div>
            <p className="text-xs leading-relaxed text-text-2">
              Você está saindo da SYNQ para acessar:
            </p>
            <div className="break-all rounded-xl bg-surface-2 px-3 py-2 font-mono text-[11px] text-text hairline">
              {pendingExternalUrl}
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingExternalUrl(null)}
                className="flex-1 rounded-full bg-surface-2 py-2 text-xs font-semibold text-text"
              >
                Cancelar
              </button>
              <a
                href={pendingExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setPendingExternalUrl(null)}
                className="liquid-glass-light flex-1 rounded-full py-2 text-center text-xs font-semibold"
              >
                Continuar
              </a>
            </div>
          </div>
        </div>
      )}

      <FollowListSheet
        open={followModalTab !== null}
        onClose={() => setFollowModalTab(null)}
        targetUser={user}
        initialTab={followModalTab ?? 'followers'}
        currentUser={user}
        accounts={accounts}
        onToggleFollow={onToggleFollow}
        onRemoveFollower={onRemoveFollower}
        onSelectAccount={(acct) => setInspectingAccountId(acct.id)}
      />

      <UserProfileSheet
        open={Boolean(inspectingAccount)}
        onClose={() => setInspectingAccountId(null)}
        account={inspectingAccount}
        currentUser={user}
        accounts={accounts}
        posts={posts}
        onToggleFollow={onToggleFollow}
        onStartDirectChat={(peer) => onStartDirectChat?.(peer)}
        onOpenPhotoPost={onOpenPhotoPost}
        onOpenReel={onOpenReel}
        onSelectAccount={(acct) => setInspectingAccountId(acct.id)}
        onModerationChanged={onSettingsUpdated}
      />
    </div>
  );
}
