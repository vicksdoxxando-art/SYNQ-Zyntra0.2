import { useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Lock,
  MessageCircle,
  Music2,
  Pause,
  Play,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  canSendDirectMessage,
  isFounderUser,
  type AuthUser,
  type Post,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { FollowListSheet } from '@/components/FollowListSheet';
import { PLATFORM_META, PlatformIcon } from '@/components/BrandIcons';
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
  zIndexClass?: string;
}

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
  zIndexClass = 'z-[65]',
}: UserProfileSheetProps) {
  const [playingBioSong, setPlayingBioSong] = useState(false);
  const [followModalTab, setFollowModalTab] = useState<'followers' | 'following' | null>(null);
  const [dmNotice, setDmNotice] = useState('');
  const [pendingExternalUrl, setPendingExternalUrl] = useState<string | null>(null);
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
    } else {
      setFollowModalTab(null);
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
    return Boolean(found && !found.suspended);
  }).length;
  const followingCount = Array.from(new Set(liveAccount.followingList || [])).filter((id) => {
    const found = accountMap.get(id);
    return Boolean(found && !found.suspended);
  }).length;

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
  const spotifyConn = (liveAccount.connections || []).find((c) => c.platform === 'spotify');
  const showSpotifyCard = Boolean(
    spotifyConn?.connected &&
      liveAccount.spotifyActivity?.active &&
      liveAccount.spotifyActivity?.title
  );
  const activeGames = (liveAccount.connections || []).filter(
    (c) => c.platform !== 'spotify' && c.connected && c.playingNow && c.currentGame?.trim()
  );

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

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={liveAccount.handle}
      maxHeight="90vh"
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
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#111114] via-transparent to-transparent" />
        </div>

        <div className="px-4">
          <div className="-mt-10 relative z-10 w-fit">
            <Avatar name={liveAccount.name} src={liveAccount.avatar} size={76} ring={Boolean(liveAccount.isOfficial)} />
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <h2 className="text-lg font-bold text-white">{liveAccount.name}</h2>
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
            <button
              type="button"
              onClick={() => accounts.length > 0 && setFollowModalTab('followers')}
              className="tabular-nums hover:text-white transition"
            >
              <strong className="text-white">{formatCount(followerCount)}</strong> seguidores
            </button>
            <button
              type="button"
              onClick={() => accounts.length > 0 && setFollowModalTab('following')}
              className="tabular-nums hover:text-white transition"
            >
              <strong className="text-white">{formatCount(followingCount)}</strong> seguindo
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
                  className="flex-1 rounded-lg bg-surface-3 py-1.5 text-[11px] text-white"
                >
                  Cancelar
                </button>
                <a
                  href={pendingExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setPendingExternalUrl(null)}
                  className="flex-1 rounded-lg bg-white py-1.5 text-center text-[11px] font-semibold text-black"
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
                    <span className="text-white">{conn.username || 'Vinculado'}</span>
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
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#1ED760]">
                    <PlatformIcon platform="spotify" size={11} />
                    Ouvindo no Spotify
                  </div>
                  <div className="truncate text-xs font-semibold text-white">
                    {liveAccount.spotifyActivity.title}
                  </div>
                  <div className="truncate text-[11px] text-text-3">
                    {liveAccount.spotifyActivity.artist}
                  </div>
                </div>
              </div>
              {liveAccount.spotifyActivity.externalUrl && (
                <a
                  href={liveAccount.spotifyActivity.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir no Spotify"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-3 text-white hover:bg-white hover:text-black"
                >
                  <ExternalLink size={13} />
                </a>
              )}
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
                    <div className="truncate text-xs font-semibold text-white">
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

          {liveAccount.bioSong && (
            <div className="mt-3 flex items-center justify-between gap-2.5 rounded-xl bg-surface-2 px-3 py-2 hairline">
              <div className="flex min-w-0 items-center gap-2.5">
                <Music2 size={14} className="shrink-0 text-up" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white">
                    {liveAccount.bioSong.title}
                  </div>
                  <div className="truncate text-[11px] text-text-3">{liveAccount.bioSong.artist}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleBioSong}
                aria-label={playingBioSong ? 'Pausar música da bio' : 'Tocar música da bio'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black"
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
                  ? 'bg-surface-2 text-white hairline hover:bg-surface-3'
                  : 'bg-white text-black'
              }`}
            >
              {isFollowing ? <UserCheck size={14} /> : <UserPlus size={14} />}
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
                dmCheck.allowed ? 'text-white hover:bg-surface-3' : 'text-text-3 opacity-70'
              }`}
            >
              <MessageCircle size={14} />
              Mensagem
            </button>
          </div>
          {dmNotice && (
            <p className="mt-2 rounded-xl bg-down/10 px-3 py-2 text-[11px] text-down">
              {dmNotice}
            </p>
          )}
        </div>

        {/* User's Posts & Reels Grid */}
        <div className="mt-5 hairline-t pt-3">
          <div className="px-4 pb-2 text-xs font-semibold text-text-2">
            Posts &amp; Reels ({userPosts.length})
          </div>
          {isPrivateHidden ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center">
              <Lock size={20} className="text-text-3" />
              <p className="text-xs font-medium text-text-2">Esta conta é privada</p>
              <p className="text-[11px] text-text-3">Siga para ver fotos, vídeos e Reels.</p>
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
                    className="relative aspect-square overflow-hidden bg-surface-1 text-left"
                  >
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={item.caption || 'Post'}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : item.media?.kind === 'video' ? (
                      <video
                        src={item.media.dataUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="h-full w-full object-cover"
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
