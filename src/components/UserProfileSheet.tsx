import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BellOff,
  Check,
  Clock,
  ExternalLink,
  Lock,
  MessageCircle,
  Music,
  Pause,
  Play,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  banAccountPermanently,
  canAccessFounderDashboard,
  canModerateTarget,
  canModerateUsers,
  canSendDirectMessage,
  canViewMusicWidget,
  canViewOnlineStatus,
  deleteAccountPermanently,
  isFounderUser,
  setAccountSuspended,
  setUserBadgeTier,
  setUserRole,
  toggleBlockedUser,
  toggleMutedUser,
  warnAccount,
  type AuthUser,
  type Post,
  type VerificationTier,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { FollowListSheet } from '@/components/FollowListSheet';
import { PLATFORM_META, PlatformIcon } from '@/components/BrandIcons';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import {
  displayDomain,
  formatCount,
  formatDuration,
  sanitizeExternalUrl,
} from '@/utils/format';
import { ambientPlayer } from '@/utils/audio';

interface UserProfileSheetProps {
  open: boolean;
  onClose: () => void;
  account: AuthUser | null;
  currentUser: AuthUser;
  accounts?: AuthUser[];
  posts: Post[];
  onToggleFollow: (targetUserId: string) => void;
  onStartDirectChat: (peer: AuthUser) => void;
  onOpenPhotoPost: (post: Post) => void;
  onOpenReel: (reelId: string) => void;
  onSelectAccount?: (account: AuthUser) => void;
  onModerationChanged?: () => void;
  zIndexClass?: string;
}

const WARN_PRESETS = [
  'Spam / Flood',
  'Comportamento inadequado',
  'Fora das diretrizes',
];

export function UserProfileSheet({
  open,
  onClose,
  account,
  currentUser,
  accounts = [],
  posts,
  onToggleFollow,
  onStartDirectChat,
  onOpenPhotoPost,
  onOpenReel,
  onSelectAccount,
  onModerationChanged,
  zIndexClass = 'z-[65]',
}: UserProfileSheetProps) {
  const [playingBioSong, setPlayingBioSong] = useState(false);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [dmNotice, setDmNotice] = useState('');
  const [pendingExternalUrl, setPendingExternalUrl] = useState<string | null>(null);
  const [modMode, setModMode] = useState<'warn' | 'suspend' | 'ban' | 'delete' | null>(null);
  const [modReason, setModReason] = useState('');
  const [modFeedback, setModFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    ambientPlayer.stop();
    setPlayingBioSong(false);
  };

  useEffect(() => {
    if (!open) {
      stopAudio();
      setDmNotice('');
      setPendingExternalUrl(null);
      setFollowModalTab(null);
      setModMode(null);
      setModReason('');
      setModFeedback(null);
    } else {
      setFollowModalTab(null);
      setModMode(null);
      setModReason('');
      setModFeedback(null);
    }
    return () => stopAudio();
  }, [open, account?.id]);

  if (!account) return null;

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const liveAccount = accountMap.get(account.id) ?? account;
  const followerIdSet = new Set<string>(liveAccount.followersList || []);
  for (const a of accounts) {
    if ((a.followingList || []).includes(liveAccount.id)) {
      followerIdSet.add(a.id);
    }
  }
  const followerCount = Array.from(followerIdSet).filter((id) => {
    const found = accountMap.get(id);
    return Boolean(found && !found.suspended && !found.banned);
  }).length;
  const followingCount = Array.from(new Set(liveAccount.followingList || [])).filter((id) => {
    const found = accountMap.get(id);
    return Boolean(found && !found.suspended && !found.banned);
  }).length;

  const isFounderCaller = canAccessFounderDashboard(currentUser);
  const canModerateAccount = canModerateTarget(currentUser, liveAccount);

  const isFollowing = currentUser.followingList.includes(liveAccount.id);
  const isPrivateHidden = Boolean(
    liveAccount.settings?.privateAccount &&
      liveAccount.id !== currentUser.id &&
      !isFollowing &&
      !isFounderUser(currentUser)
  );
  const userPosts = isPrivateHidden ? [] : posts.filter((p) => p.authorId === liveAccount.id);
  const safeHref = sanitizeExternalUrl(liveAccount.link);
  const dmCheck = canSendDirectMessage(currentUser, liveAccount);
  const connectedPlatforms = (liveAccount.connections || []).filter(
    (c) => c.connected && c.showOnProfile
  );
  const musicVisible = canViewMusicWidget(currentUser, liveAccount);
  const statusVisible = canViewOnlineStatus(currentUser, liveAccount);
  const spotifyConn = (liveAccount.connections || []).find((c) => c.platform === 'spotify');
  const showSpotifyCard = Boolean(
    musicVisible &&
      spotifyConn?.connected &&
      liveAccount.spotifyActivity?.active &&
      liveAccount.spotifyActivity?.title
  );
  const activeGames = statusVisible
    ? (liveAccount.connections || []).filter(
        (c) => c.platform !== 'spotify' && c.connected && c.playingNow && c.currentGame?.trim()
      )
    : [];
  const isUserBlocked = Boolean(currentUser.settings?.blockedUserIds?.includes(liveAccount.id));
  const isUserMuted = Boolean(currentUser.settings?.mutedUserIds?.includes(liveAccount.id));

  const toggleBioSong = () => {
    if (!liveAccount.bioSong) return;
    if (playingBioSong) {
      stopAudio();
      return;
    }
    setPlayingBioSong(true);
    if (liveAccount.bioSong.previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = liveAccount.bioSong.previewUrl;
      audioRef.current.currentTime = liveAccount.bioSong.startSec ?? 0;
      audioRef.current.onended = () => setPlayingBioSong(false);
      void audioRef.current.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }
  };

  const triggerModFeedback = (msg: string, isError = false) => {
    setModMode(null);
    setModReason('');
    setModFeedback({ text: msg, isError });
    onModerationChanged?.();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={liveAccount.handle}
      maxHeight="90dvh"
      zIndexClass={zIndexClass}
    >
      <div className="pb-8">
        {/* Clean banner */}
        <div className="relative h-28 w-full overflow-hidden bg-surface-2">
          {liveAccount.banner ? (
            <img
              src={liveAccount.banner}
              alt={`Capa de ${liveAccount.name}`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-br from-surface-2 to-bg" />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface-1/80 via-transparent to-transparent" />
        </div>

        <div className="px-4">
          <div className="-mt-10 relative z-10 w-fit">
            <Avatar name={liveAccount.name} src={liveAccount.avatar} size={76} ring={Boolean(liveAccount.isOfficial)} />
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <h2 className="text-lg font-bold text-text">{liveAccount.name}</h2>
            <VerifiedBadge
              tier={liveAccount.badgeTier}
              verified={liveAccount.verified}
              isOfficial={liveAccount.isOfficial}
              size={16}
              holderHandle={liveAccount.handle}
            />
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-2">
            <span>{liveAccount.handle}</span>
            {liveAccount.isOfficial && (
              <span className="rounded bg-up/15 px-1.5 py-0.5 text-[10px] font-semibold text-up">
                Oficial SYNQ
              </span>
            )}
            {canModerateAccount && liveAccount.banned && (
              <span className="rounded bg-down/20 px-1.5 py-0.5 text-[10px] font-semibold text-down">
                Conta Banida
              </span>
            )}
            {canModerateAccount && liveAccount.suspended && !liveAccount.banned && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                Conta Suspensa
              </span>
            )}
            {canModerateAccount && liveAccount.warningMessage && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-200">
                Aviso ativo
              </span>
            )}
            <button
              type="button"
              onClick={() => accounts.length > 0 && setFollowModalTab('followers')}
              className="tabular-nums hover:text-text transition"
            >
              <strong className="text-text">{formatCount(followerCount)}</strong> seguidores
            </button>
            <button
              type="button"
              onClick={() => accounts.length > 0 && setFollowModalTab('following')}
              className="tabular-nums hover:text-text transition"
            >
              <strong className="text-text">{formatCount(followingCount)}</strong> seguindo
            </button>
          </div>

          {liveAccount.bio && (
            <p className="mt-2.5 text-xs leading-relaxed text-text-2">{liveAccount.bio}</p>
          )}

          {safeHref && (
            currentUser.settings?.confirmExternalLinks ? (
              <button
                type="button"
                onClick={() => setPendingExternalUrl(safeHref)}
                className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-up hover:underline"
              >
                <ExternalLink size={12} />
                {displayDomain(safeHref)}
              </button>
            ) : (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-up hover:underline"
              >
                <ExternalLink size={12} />
                {displayDomain(safeHref)}
              </a>
            )
          )}
          {pendingExternalUrl && (
            <div className="mt-2 space-y-2 rounded-xl bg-surface-2 p-2.5 hairline">
              <div className="text-[11px] font-medium text-up">
                Abrir link externo ({displayDomain(pendingExternalUrl)})?
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingExternalUrl(null)}
                  className="flex-1 rounded-lg bg-surface-3 py-1.5 text-[11px] text-text"
                >
                  Cancelar
                </button>
                <a
                  href={pendingExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setPendingExternalUrl(null)}
                  className="flex-1 rounded-lg bg-cta py-1.5 text-center text-[11px] font-semibold text-cta-text"
                >
                  Abrir
                </a>
              </div>
            </div>
          )}

          {connectedPlatforms.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {connectedPlatforms.map((conn) => {
                const meta = PLATFORM_META[conn.platform];
                return (
                  <span
                    key={conn.platform}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-[11px] font-medium text-text hairline"
                  >
                    <PlatformIcon platform={conn.platform} size={13} />
                    <span className="text-text-2">{meta.label}:</span>
                    <span className="text-text">{conn.username || 'Vinculado'}</span>
                  </span>
                );
              })}
            </div>
          )}

          {showSpotifyCard && (
            <div className="mt-3 flex items-center justify-between gap-2.5 rounded-xl bg-surface-2 p-2.5 hairline">
              <div className="flex min-w-0 items-center gap-2.5">
                {liveAccount.spotifyActivity.cover ? (
                  <img
                    src={liveAccount.spotifyActivity.cover}
                    alt={liveAccount.spotifyActivity.title}
                    referrerPolicy="no-referrer"
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-3">
                    <PlatformIcon platform="spotify" size={18} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#15803D] dark:text-[#1ED760]">
                    <PlatformIcon platform="spotify" size={11} />
                    Ouvindo no Spotify
                  </div>
                  <div className="truncate text-xs font-semibold text-text">
                    {liveAccount.spotifyActivity.title}
                  </div>
                  <div className="truncate text-[11px] text-text-3">
                    {liveAccount.spotifyActivity.artist}
                  </div>
                </div>
              </div>
              {(() => {
                const safeSpotUrl = liveAccount.spotifyActivity.externalUrl
                  ? sanitizeExternalUrl(liveAccount.spotifyActivity.externalUrl)
                  : null;
                return safeSpotUrl ? (
                  <a
                    href={safeSpotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Abrir no Spotify"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-3 text-text hover:bg-cta hover:text-cta-text"
                  >
                    <ExternalLink size={13} />
                  </a>
                ) : null;
              })()}
            </div>
          )}

          {activeGames.map((gameConn) => {
            const meta = PLATFORM_META[gameConn.platform];
            const elapsedSec = gameConn.startedAt
              ? Math.max(0, Math.floor((Date.now() - gameConn.startedAt) / 1000))
              : 0;
            return (
              <div
                key={gameConn.platform}
                className="mt-2.5 flex items-center justify-between gap-2.5 rounded-xl bg-surface-2 p-2.5 hairline"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: meta.bgTint }}
                  >
                    <PlatformIcon platform={gameConn.platform} size={18} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold text-text-2">
                      Jogando agora · {meta.label}
                    </div>
                    <div className="truncate text-xs font-semibold text-text">
                      {gameConn.currentGame}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-up">
                      {formatDuration(elapsedSec)}
                    </div>
                  </div>
                </div>
                {gameConn.username && (
                  <span className="shrink-0 text-[10px] text-text-3">{gameConn.username}</span>
                )}
              </div>
            );
          })}

          {musicVisible && liveAccount.bioSong && (
            <div className="mt-3 flex items-center justify-between gap-2.5 rounded-xl bg-surface-2 px-3 py-2 hairline">
              <div className="flex min-w-0 items-center gap-2.5">
                <Music size={14} strokeWidth={1.5} className="shrink-0 text-up" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-text">
                    {liveAccount.bioSong.title}
                  </div>
                  <div className="truncate text-[11px] text-text-3">{liveAccount.bioSong.artist}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleBioSong}
                aria-label={playingBioSong ? 'Pausar música da bio' : 'Tocar música da bio'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cta text-cta-text"
              >
                {playingBioSong ? (
                  <Pause size={13} fill="currentColor" />
                ) : (
                  <Play size={13} fill="currentColor" className="ml-0.5" />
                )}
              </button>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleFollow(liveAccount.id)}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold transition ${
                isFollowing
                  ? 'bg-surface-2 text-text hairline hover:bg-surface-3'
                  : 'liquid-glass-light'
              }`}
            >
              <AnimatedIcon icon={isFollowing ? UserCheck : UserPlus} size={14} />
              {isFollowing ? 'Seguindo' : 'Seguir'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!dmCheck.allowed) {
                  setDmNotice(dmCheck.reason || 'DMs restritas por este usuário.');
                  return;
                }
                onClose();
                onStartDirectChat(liveAccount);
              }}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-surface-2 py-2 text-xs font-semibold hairline transition ${
                dmCheck.allowed ? 'text-text hover:bg-surface-3' : 'text-text-3 opacity-70'
              }`}
            >
              <AnimatedIcon icon={MessageCircle} size={14} />
              Mensagem
            </button>

            {liveAccount.id !== currentUser.id && !liveAccount.isOfficial && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    toggleMutedUser(currentUser.id, liveAccount.id);
                    onModerationChanged?.();
                  }}
                  aria-label={isUserMuted ? 'Reativar notificações do usuário' : 'Silenciar usuário'}
                  title={isUserMuted ? 'Reativar som' : 'Silenciar'}
                  className={`flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full hairline transition ${
                    isUserMuted ? 'bg-up/20 text-up' : 'bg-surface-2 text-text-3 hover:text-text'
                  }`}
                >
                  <AnimatedIcon icon={BellOff} size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleBlockedUser(currentUser.id, liveAccount.id);
                    onModerationChanged?.();
                  }}
                  aria-label={isUserBlocked ? 'Desbloquear usuário' : 'Bloquear usuário'}
                  title={isUserBlocked ? 'Desbloquear' : 'Bloquear'}
                  className={`flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full hairline transition ${
                    isUserBlocked ? 'bg-down/20 text-down' : 'bg-surface-2 text-text-3 hover:text-down'
                  }`}
                >
                  <AnimatedIcon icon={Ban} size={15} />
                </button>
              </>
            )}
          </div>
          {dmNotice && (
            <p className="mt-2 rounded-xl bg-down/10 px-3 py-2 text-[11px] text-down">
              {dmNotice}
            </p>
          )}

          {canModerateAccount && (
            <div className="mt-4 space-y-3 rounded-2xl bg-surface-2/90 p-3.5 hairline">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-text">
                  <ShieldAlert size={14} className="text-up" />
                  {isFounderCaller ? 'Ferramentas do Fundador' : 'Ferramentas de Moderação'}
                </span>
                {liveAccount.suspendedReason && (liveAccount.suspended || liveAccount.banned) && (
                  <span className="max-w-[160px] truncate text-[10px] text-down">
                    {liveAccount.suspendedReason}
                  </span>
                )}
              </div>

              {/* Quick Badge & Role Controls (Founder Only) */}
              {isFounderCaller && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[10px] text-text-3">
                    <span>Selo</span>
                    <select
                      value={liveAccount.badgeTier === 'platinum' ? 'gold' : liveAccount.badgeTier}
                      onChange={(e) => {
                        const nextTier = e.target.value as VerificationTier;
                        setModFeedback({ text: 'Salvando selo...', isError: false });
                        setUserBadgeTier(currentUser.id, liveAccount.id, nextTier, {
                          targetSnapshot: liveAccount,
                          onCloudResult: (res) => {
                            if (!res.ok) {
                              setModFeedback({
                                text:
                                  res.error ||
                                  'Selo não salvo na nuvem. Execute supabase/schema.sql no Supabase.',
                                isError: true,
                              });
                            } else {
                              setModFeedback({
                                text:
                                  nextTier === 'none'
                                    ? 'Selo removido e sincronizado para todos.'
                                    : 'Selo atualizado e visível para todos.',
                                isError: false,
                              });
                              onModerationChanged?.();
                            }
                          },
                        });
                      }}
                      aria-label={`Selo de ${liveAccount.handle}`}
                      className="w-full rounded-lg bg-surface-3 px-2.5 py-1.5 text-[11px] font-medium text-text outline-none hairline"
                    >
                      <option value="none">Nenhum</option>
                      <option value="blue">Azul</option>
                      <option value="monochrome">Monocromático</option>
                      <option value="gold">Ouro</option>
                    </select>
                  </label>

                  <label className="space-y-1 text-[10px] text-text-3">
                    <span>Cargo</span>
                    <select
                      value={liveAccount.role === 'moderator' ? 'moderator' : 'user'}
                      onChange={(e) => {
                        const nextRole = e.target.value === 'moderator' ? 'moderator' : 'user';
                        setModFeedback({ text: 'Salvando cargo...', isError: false });
                        setUserRole(currentUser.id, liveAccount.id, nextRole, {
                          targetSnapshot: liveAccount,
                          onCloudResult: (res) => {
                            if (!res.ok) {
                              setModFeedback({
                                text:
                                  res.error ||
                                  'Cargo não salvo na nuvem. Execute supabase/schema.sql no Supabase.',
                                isError: true,
                              });
                            } else {
                              setModFeedback({
                                text: 'Cargo atualizado e sincronizado.',
                                isError: false,
                              });
                              onModerationChanged?.();
                            }
                          },
                        });
                      }}
                      aria-label={`Cargo de ${liveAccount.handle}`}
                      className="w-full rounded-lg bg-surface-3 px-2.5 py-1.5 text-[11px] font-medium text-text outline-none hairline"
                    >
                      <option value="user">Usuário</option>
                      <option value="moderator">Moderador / Dev</option>
                    </select>
                  </label>
                </div>
              )}

              {/* 4 Direct Moderation Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModFeedback(null);
                    setModMode((m) => (m === 'warn' ? null : 'warn'));
                    setModReason('');
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition touch-manipulation ${
                    modMode === 'warn'
                      ? 'bg-amber-400 text-black'
                      : 'bg-surface-3 text-amber-600 dark:text-amber-200 hover:bg-amber-500/20'
                  }`}
                >
                  <AlertTriangle size={14} />
                  Aviso
                </button>

                {liveAccount.suspended && !liveAccount.banned ? (
                  <button
                    type="button"
                    onClick={() => {
                      setModMode(null);
                      setModFeedback({ text: 'Reativando conta...', isError: false });
                      setAccountSuspended(liveAccount.id, false, 'Reativado pela administração', {
                        callerUserId: currentUser.id,
                        targetSnapshot: liveAccount,
                        onCloudResult: (res) => {
                          setModFeedback({
                            text: res.ok
                              ? 'Suspensão removida. Conta reativada.'
                              : res.error || 'Erro ao sincronizar reativação.',
                            isError: !res.ok,
                          });
                          onModerationChanged?.();
                        },
                      });
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-up/20 px-3 py-2 text-xs font-semibold text-up touch-manipulation hover:bg-up/30"
                  >
                    <UserCheck size={14} />
                    Reativar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setModFeedback(null);
                      setModMode((m) => (m === 'suspend' ? null : 'suspend'));
                      setModReason('');
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition touch-manipulation ${
                      modMode === 'suspend'
                        ? 'bg-amber-500 text-black'
                        : 'bg-surface-3 text-text hover:opacity-85'
                    }`}
                  >
                    <Clock size={14} />
                    Suspender
                  </button>
                )}

                {liveAccount.banned ? (
                  <button
                    type="button"
                    onClick={() => {
                      setModMode(null);
                      setModFeedback({ text: 'Removendo banimento...', isError: false });
                      setAccountSuspended(liveAccount.id, false, 'Desbanido pela administração', {
                        callerUserId: currentUser.id,
                        targetSnapshot: liveAccount,
                        onCloudResult: (res) => {
                          setModFeedback({
                            text: res.ok
                              ? 'Banimento removido. Conta desbanida.'
                              : res.error || 'Erro ao desbanir na nuvem.',
                            isError: !res.ok,
                          });
                          onModerationChanged?.();
                        },
                      });
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-up/20 px-3 py-2 text-xs font-semibold text-up touch-manipulation hover:bg-up/30"
                  >
                    <UserCheck size={14} />
                    Desbanir
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setModFeedback(null);
                      setModMode((m) => (m === 'ban' ? null : 'ban'));
                      setModReason('');
                    }}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition touch-manipulation ${
                      modMode === 'ban'
                        ? 'bg-down text-white'
                        : 'bg-down/15 text-down hover:bg-down/25'
                    }`}
                  >
                    <Ban size={14} />
                    Banir
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setModFeedback(null);
                    setModMode((m) => (m === 'delete' ? null : 'delete'));
                    setModReason('');
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition touch-manipulation ${
                    modMode === 'delete'
                      ? 'bg-down text-white'
                      : 'bg-down/15 text-down hover:bg-down/25'
                  }`}
                >
                  <Trash2 size={14} />
                  Excluir Conta
                </button>
              </div>

              {modMode === 'warn' && (
                <div className="space-y-2.5 rounded-xl bg-surface-1 p-3 hairline">
                  <div className="flex flex-wrap gap-1.5">
                    {WARN_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setModReason(preset)}
                        className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-[11px] text-text-2 touch-manipulation hover:text-text hairline"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <input
                    value={modReason}
                    onChange={(e) => setModReason(e.target.value)}
                    placeholder="Digite o aviso oficial para o usuário..."
                    className="min-h-[42px] w-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3 hairline"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setModMode(null)}
                      className="min-h-[44px] flex-1 rounded-xl bg-surface-2 py-2 text-xs font-medium text-text-2 touch-manipulation"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={!modReason.trim()}
                      onClick={() => {
                        const msg = modReason.trim();
                        setModMode(null);
                        setModReason('');
                        setModFeedback({ text: `Enviando aviso para ${liveAccount.handle}...`, isError: false });
                        warnAccount(currentUser.id, liveAccount.id, msg, {
                          callerUserId: currentUser.id,
                          targetSnapshot: liveAccount,
                          onCloudResult: (res) => {
                            setModFeedback({
                              text: res.ok
                                ? `Aviso enviado para ${liveAccount.handle}.`
                                : res.error || 'Erro ao enviar aviso na nuvem.',
                              isError: !res.ok,
                            });
                            onModerationChanged?.();
                          },
                        });
                      }}
                      className="min-h-[44px] flex-1 rounded-xl bg-amber-400 py-2 text-xs font-bold text-black touch-manipulation disabled:opacity-40"
                    >
                      Enviar Aviso
                    </button>
                  </div>
                </div>
              )}

              {(modMode === 'suspend' || modMode === 'ban') && (
                <div className="space-y-2.5 rounded-xl bg-surface-1 p-3 hairline">
                  <p className="text-xs font-semibold text-text">
                    {modMode === 'ban'
                      ? `Banir ${liveAccount.handle} permanentemente`
                      : `Suspender ${liveAccount.handle}`}
                  </p>
                  <input
                    value={modReason}
                    onChange={(e) => setModReason(e.target.value)}
                    placeholder="Motivo (opcional)"
                    className="min-h-[42px] w-full rounded-lg bg-surface-2 px-3 py-2 text-xs text-text outline-none placeholder:text-text-3 hairline"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setModMode(null)}
                      className="min-h-[44px] flex-1 rounded-xl bg-surface-2 py-2 text-xs font-medium text-text-2 touch-manipulation"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const mode = modMode;
                        const reasonText = modReason.trim();
                        setModMode(null);
                        setModReason('');
                        if (mode === 'ban') {
                          setModFeedback({ text: `Banindo ${liveAccount.handle}...`, isError: false });
                          banAccountPermanently(
                            currentUser.id,
                            liveAccount.id,
                            reasonText || 'Banimento permanente pela administração',
                            {
                              callerUserId: currentUser.id,
                              targetSnapshot: liveAccount,
                              onCloudResult: (res) => {
                                setModFeedback({
                                  text: res.ok
                                    ? `${liveAccount.handle} foi banida.`
                                    : res.error || 'Erro ao banir na nuvem.',
                                  isError: !res.ok,
                                });
                                onModerationChanged?.();
                              },
                            }
                          );
                        } else {
                          setModFeedback({ text: `Suspendendo ${liveAccount.handle}...`, isError: false });
                          setAccountSuspended(
                            liveAccount.id,
                            true,
                            reasonText || 'Violação das diretrizes da comunidade',
                            {
                              callerUserId: currentUser.id,
                              targetSnapshot: liveAccount,
                              onCloudResult: (res) => {
                                setModFeedback({
                                  text: res.ok
                                    ? `${liveAccount.handle} foi suspensa.`
                                    : res.error || 'Erro ao suspender na nuvem.',
                                  isError: !res.ok,
                                });
                                onModerationChanged?.();
                              },
                            }
                          );
                        }
                      }}
                      className={`min-h-[44px] flex-1 rounded-xl py-2 text-xs font-bold touch-manipulation ${
                        modMode === 'ban' ? 'bg-down text-white' : 'bg-amber-500 text-black'
                      }`}
                    >
                      {modMode === 'ban' ? 'Confirmar Banimento' : 'Confirmar Suspensão'}
                    </button>
                  </div>
                </div>
              )}

              {modMode === 'delete' && (
                <div className="space-y-2.5 rounded-xl bg-down/10 p-3 hairline">
                  <p className="text-xs font-semibold text-down">
                    Excluir {liveAccount.handle} permanentemente? Todos os posts, comentários e mensagens serão removidos.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setModMode(null)}
                      className="min-h-[44px] flex-1 rounded-xl bg-surface-2 py-2 text-xs font-medium text-text touch-manipulation"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModFeedback({ text: `Excluindo ${liveAccount.handle}...`, isError: false });
                        deleteAccountPermanently(liveAccount.id, {
                          callerUserId: currentUser.id,
                          targetSnapshot: liveAccount,
                          onCloudResult: (res) => {
                            if (!res.ok) {
                              setModMode(null);
                              setModFeedback({
                                text: res.error || 'Não foi possível excluir a conta na nuvem.',
                                isError: true,
                              });
                              return;
                            }
                            onModerationChanged?.();
                            onClose();
                          },
                        });
                      }}
                      className="min-h-[44px] flex-1 rounded-xl bg-down py-2 text-xs font-bold text-white touch-manipulation"
                    >
                      Confirmar Exclusão
                    </button>
                  </div>
                </div>
              )}

              {modFeedback && (
                <div
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                    modFeedback.isError
                      ? 'bg-down/15 text-down'
                      : 'bg-up/10 text-up'
                  }`}
                >
                  {modFeedback.isError ? (
                    <AlertTriangle size={12} className="shrink-0" />
                  ) : (
                    <Check size={12} className="shrink-0" />
                  )}
                  <span>{modFeedback.text}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* User's Posts & Reels Grid */}
        <div className="mt-5 hairline-t pt-3">
          <div className="px-4 pb-2 text-xs font-semibold text-text-2">
            Posts &amp; Takes ({userPosts.length})
          </div>
          {isPrivateHidden ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center">
              <Lock size={20} className="text-text-3" />
              <p className="text-xs font-medium text-text-2">Esta conta é privada</p>
              <p className="text-[11px] text-text-3">Siga para ver fotos, vídeos e Takes.</p>
            </div>
          ) : userPosts.length === 0 ? (
            <p className="py-10 text-center text-xs text-text-3">
              Nenhuma publicação ainda.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-0.5">
              {userPosts.map((item) => {
                const imgSrc =
                  item.media?.posterUrl ||
                  (item.media?.kind !== 'video' ? item.media?.dataUrl : undefined);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      if (item.kind === 'reel') onOpenReel(item.id);
                      else onOpenPhotoPost(item);
                    }}
                    className="relative aspect-square w-full overflow-hidden bg-black text-left"
                  >
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={item.caption || 'Post'}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-contain"
                      />
                    ) : item.media?.kind === 'video' ? (
                      <video
                        src={item.media.dataUrl}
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
          )}
        </div>
      </div>

      {accounts.length > 0 && (
        <FollowListSheet
          open={followModalTab !== null}
          onClose={() => setFollowModalTab(null)}
          targetUser={liveAccount}
          initialTab={followModalTab ?? 'followers'}
          currentUser={currentUser}
          accounts={accounts}
          onToggleFollow={onToggleFollow}
          onSelectAccount={(acct) => {
            setFollowModalTab(null);
            onSelectAccount?.(acct);
          }}
        />
      )}
    </Sheet>
  );
}
