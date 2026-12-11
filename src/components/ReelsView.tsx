import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Film,
  Flag,
  Heart,
  Maximize2,
  MessageCircle,
  Minimize2,
  Music,
  Pause,
  Play,
  Plus,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  canModerateUsers,
  readPostMediaFromVault,
  resolveBadgeTier,
  type AuthUser,
  type Post,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { isUsableVideoUrl } from '@/components/VaultVideo';
import { formatCount } from '@/utils/format';
import { ambientPlayer } from '@/utils/audio';
import type { ReportTarget } from '@/components/ReportModal';
import { ShareModal } from '@/components/ShareModal';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { sanitizeRenderText } from '@/utils/sanitize';

interface ReelsViewProps {
  user: AuthUser;
  accounts?: AuthUser[];
  reels: Post[];
  initialReelId?: string | null;
  onToggleLike: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onToggleFollow: (targetUserId: string) => void;
  onOpenComments: (post: Post) => void;
  onOpenComposer: () => void;
  onDeletePost: (postId: string) => void;
  onReport: (target: ReportTarget) => void;
  onInspectAuthor?: (post: Post) => void;
}

interface ReelCardProps {
  reel: Post;
  user: AuthUser;
  accounts?: AuthUser[];
  isActive: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onToggleSave: () => void;
  onToggleFollow: () => void;
  onOpenComments: () => void;
  onDelete: () => void;
  onReport: () => void;
  onShare: () => void;
  onInspectAuthor?: () => void;
}

function ReelCard({
  reel,
  user,
  accounts,
  isActive,
  muted,
  onToggleMute,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onOpenComments,
  onDelete,
  onReport,
  onShare,
  onInspectAuthor,
}: ReelCardProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ambientVideoRef = useRef<HTMLVideoElement>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const [paused, setPaused] = useState(() => user.settings?.autoPlayReels === false);
  const [vaultVideoUrl, setVaultVideoUrl] = useState<string | null>(null);
  const [isLandscape, setIsLandscape] = useState(false);
  const [fillLandscape, setFillLandscape] = useState(false);

  const media = reel.media;
  const resolvedVideoSrc =
    media?.kind === 'video'
      ? isUsableVideoUrl(media.dataUrl)
        ? media.dataUrl
        : isUsableVideoUrl(vaultVideoUrl ?? undefined)
          ? vaultVideoUrl
          : null
      : null;

  useEffect(() => {
    if (media?.kind !== 'video' || isUsableVideoUrl(media.dataUrl)) {
      setVaultVideoUrl(null);
      return;
    }
    let cancelled = false;
    void readPostMediaFromVault(reel.id).then((stored) => {
      if (!cancelled && isUsableVideoUrl(stored ?? undefined)) {
        setVaultVideoUrl(stored);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reel.id, media?.kind, media?.dataUrl]);

  useEffect(() => {
    const vid = videoRef.current;
    const amb = ambientVideoRef.current;
    if (!vid || !resolvedVideoSrc) return;
    if (isActive && !paused) {
      const playPromise = vid.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          vid.muted = true;
          void vid.play().catch(() => {});
        });
      }
      if (amb) {
        if (Math.abs(amb.currentTime - vid.currentTime) > 0.35) {
          amb.currentTime = vid.currentTime;
        }
        void amb.play().catch(() => {});
      }
    } else {
      vid.pause();
      amb?.pause();
    }
  }, [isActive, paused, resolvedVideoSrc, isLandscape, fillLandscape]);

  // Play attached music track when reel is active, unmuted, and playing
  useEffect(() => {
    const stopMusic = () => {
      if (musicAudioRef.current) {
        musicAudioRef.current.pause();
        musicAudioRef.current.currentTime = 0;
      }
      ambientPlayer.stop();
    };

    if (!reel.music || !isActive || paused || muted) {
      stopMusic();
      return;
    }

    if (reel.music.previewUrl) {
      if (!musicAudioRef.current) musicAudioRef.current = new Audio();
      musicAudioRef.current.src = reel.music.previewUrl;
      musicAudioRef.current.currentTime = reel.music.startSec ?? 0;
      musicAudioRef.current.loop = true;
      void musicAudioRef.current.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }

    return stopMusic;
  }, [reel.music?.id, isActive, paused, muted]);

  const togglePlay = () => setPaused((p) => !p);
  const isLiked = reel.likedByIds.includes(user.id);
  const isSaved = reel.savedByIds.includes(user.id);
  const canDelete = reel.authorId === user.id || canModerateUsers(user);

  return (
    <div className="relative flex h-full w-full snap-start items-center justify-center overflow-hidden bg-black">
      {media?.kind === 'video' ? (
        resolvedVideoSrc ? (
          <>
            {isLandscape && !fillLandscape && (
              <video
                ref={ambientVideoRef}
                src={resolvedVideoSrc}
                poster={media.posterUrl}
                autoPlay={isActive && !paused}
                loop
                muted
                playsInline
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl brightness-75"
              />
            )}
            <video
              ref={videoRef}
              src={resolvedVideoSrc}
              poster={media.posterUrl}
              autoPlay={isActive}
              loop
              muted={muted || Boolean(reel.music)}
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setIsLandscape(v.videoWidth > v.videoHeight);
              }}
              onClick={togglePlay}
              data-landscape={isLandscape ? '1' : '0'}
              className={`relative z-[1] h-full w-full cursor-pointer ${
                isLandscape
                  ? fillLandscape
                    ? 'bg-black object-cover'
                    : 'bg-transparent object-contain'
                  : 'bg-black object-cover'
              }`}
            />
            {isLandscape && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFillLandscape((prev) => !prev);
                }}
                aria-label={fillLandscape ? 'Ajustar vídeo na tela' : 'Preencher tela com vídeo'}
                className="absolute right-3 top-14 z-20 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md hairline transition hover:bg-black/80"
              >
                {fillLandscape ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                <span>{fillLandscape ? 'Ajustar' : 'Preencher'}</span>
              </button>
            )}
          </>
        ) : media.posterUrl ? (
          <img
            src={media.posterUrl}
            alt={sanitizeRenderText(reel.caption) || 'Capa do Take'}
            referrerPolicy="no-referrer"
            onClick={togglePlay}
            className="h-full w-full cursor-pointer bg-black object-contain"
          />
        ) : (
          <div
            onClick={togglePlay}
            className="flex h-full w-full items-center justify-center bg-[#131317] px-8 text-center"
          >
            <p className="text-sm text-white/60">Carregando vídeo…</p>
          </div>
        )
      ) : media?.dataUrl && media.dataUrl !== '__vault__' ? (
        <img
          src={media.dataUrl}
          alt={sanitizeRenderText(reel.caption) || 'Take visual'}
          referrerPolicy="no-referrer"
          onClick={togglePlay}
          className="h-full w-full cursor-pointer bg-black object-contain"
        />
      ) : (
        <div
          onClick={togglePlay}
          className="flex h-full w-full items-center justify-center bg-[#131317] px-8 text-center"
        >
          <p className="text-lg font-medium text-white">{sanitizeRenderText(reel.caption)}</p>
        </div>
      )}

      {media?.textOverlays?.map((ov) => (
        <span
          key={ov.id}
          style={{ left: `${ov.x}%`, top: `${ov.y}%`, color: ov.color }}
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-black/50 px-3 py-1 text-base font-bold shadow"
        >
          {sanitizeRenderText(ov.text)}
        </span>
      ))}

      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/70 to-transparent" />

      {paused && media?.kind === 'video' && (
        <button
          onClick={togglePlay}
          aria-label="Retomar take"
          className="absolute left-1/2 top-1/2 z-20 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md transition"
        >
          <Play size={28} fill="currentColor" className="ml-0.5" />
        </button>
      )}

      {(media?.kind === 'video' || reel.music) && (
        <button
          onClick={onToggleMute}
          aria-label={muted ? 'Ativar áudio' : 'Silenciar áudio'}
          className="absolute right-4 top-16 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md transition hover:bg-black/70"
        >
          <AnimatedIcon icon={muted ? VolumeX : Volume2} size={18} />
        </button>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-60 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

      <div className="absolute inset-x-0 bottom-4 z-20 flex items-end justify-between gap-3 px-4">
        <div className="min-w-0 flex-1 space-y-2 pb-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="button"
              tabIndex={0}
              onClick={() => onInspectAuthor?.()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onInspectAuthor?.();
                }
              }}
              className="flex min-w-0 cursor-pointer items-center gap-2.5 text-left transition hover:opacity-90"
            >
              {(() => {
                const liveAuthor = accounts?.find((a) => a.id === reel.authorId);
                const authorName = liveAuthor?.name || reel.authorName;
                const authorHandle = liveAuthor?.handle || reel.authorHandle;
                const authorAvatar = liveAuthor?.avatar || reel.authorAvatar;
                const authorVerified = liveAuthor ? liveAuthor.verified : reel.authorVerified;
                const authorBadgeTier = liveAuthor ? resolveBadgeTier(liveAuthor) : reel.authorBadgeTier;
                return (
                  <>
                    <Avatar name={authorName} src={authorAvatar} size={38} ring />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-white">
                          {sanitizeRenderText(authorName)}
                        </span>
                        <VerifiedBadge
                          tier={authorBadgeTier}
                          verified={authorVerified}
                          isOfficial={reel.isOfficial}
                          size={14}
                          holderHandle={authorHandle}
                        />
                      </div>
                      <div className="truncate text-xs text-white/75">
                        {sanitizeRenderText(authorHandle)}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            {reel.authorId !== user.id && (
              <button
                type="button"
                onClick={onToggleFollow}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold backdrop-blur-sm transition whitespace-nowrap shrink-0 ${
                  user.followingList.includes(reel.authorId)
                    ? 'bg-black/45 text-white/90 ring-1 ring-white/25 hover:bg-black/65'
                    : 'bg-white text-black hover:bg-white/90'
                }`}
              >
                {user.followingList.includes(reel.authorId) ? 'Seguindo' : 'Seguir'}
              </button>
            )}
          </div>

          {reel.caption && (
            <p className="line-clamp-2 text-[13px] leading-snug text-white/95">{sanitizeRenderText(reel.caption)}</p>
          )}

          <div className="flex items-center gap-2 text-xs text-white/80">
            <Music size={13} strokeWidth={1.5} className="shrink-0 text-up" />
            <span className="truncate">
              {reel.music
                ? `${sanitizeRenderText(reel.music.title)} — ${sanitizeRenderText(reel.music.artist)}`
                : sanitizeRenderText(reel.audioTrack) || 'Áudio Original'}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-center gap-3.5 pb-1">
          <button
            onClick={onToggleLike}
            className="flex flex-col items-center gap-1 text-white transition active:scale-90"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm">
              <AnimatedIcon
                icon={Heart}
                variant="pulse"
                active={isLiked}
                size={21}
                className={isLiked ? 'text-down' : 'text-white'}
                fill={isLiked ? 'currentColor' : 'none'}
              />
            </span>
            <span className="text-[11px] font-medium tabular-nums">{formatCount(reel.likes)}</span>
          </button>

          <button
            onClick={onOpenComments}
            className="flex flex-col items-center gap-1 text-white transition active:scale-90"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm">
              <AnimatedIcon icon={MessageCircle} size={21} />
            </span>
            <span className="text-[11px] font-medium tabular-nums">{formatCount(reel.comments.length)}</span>
          </button>

          <button
            onClick={onToggleSave}
            aria-label="Salvar take"
            className="flex flex-col items-center gap-1 text-white transition active:scale-90"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-sm">
              <AnimatedIcon
                icon={Bookmark}
                variant="pulse"
                active={isSaved}
                size={20}
                fill={isSaved ? 'currentColor' : 'none'}
              />
            </span>
            <span className="text-[11px] font-medium">Salvar</span>
          </button>

          {media?.kind === 'video' && (
            <button
              onClick={togglePlay}
              aria-label={paused ? 'Reproduzir take' : 'Pausar take'}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm"
            >
              <AnimatedIcon
                icon={paused ? Play : Pause}
                size={18}
                fill={paused ? 'currentColor' : 'none'}
              />
            </button>
          )}

          <button
            onClick={onReport}
            aria-label="Denunciar take"
            title="Denunciar"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white/85 backdrop-blur-sm hover:text-down"
          >
            <AnimatedIcon icon={Flag} size={16} />
          </button>

          {canDelete && (
            <button
              onClick={onDelete}
              aria-label="Excluir take"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-down backdrop-blur-sm"
            >
              <AnimatedIcon icon={Trash2} size={16} />
            </button>
          )}

          <button
            onClick={onShare}
            aria-label="Compartilhar take"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm"
          >
            <AnimatedIcon icon={Share2} variant="send" size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function ReelsView({
  user,
  accounts,
  reels,
  initialReelId,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onOpenComments,
  onOpenComposer,
  onDeletePost,
  onReport,
  onInspectAuthor,
}: ReelsViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(() => Boolean(user.settings?.startVideosMuted));
  const [sharingPost, setSharingPost] = useState<Post | null>(null);

  useEffect(() => {
    if (!initialReelId || !containerRef.current) return;
    const idx = reels.findIndex((r) => r.id === initialReelId);
    if (idx >= 0) {
      setActiveIndex(idx);
      const child = containerRef.current.children[idx] as HTMLElement | undefined;
      child?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
    }
  }, [initialReelId, reels.length]);

  const onScroll = () => {
    const el = containerRef.current;
    if (!el || el.clientHeight === 0) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < reels.length) {
      setActiveIndex(idx);
    }
  };

  return (
    <div className="relative h-[calc(100dvh-64px)] md:h-dvh w-full bg-[#0B0B0D]">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-3.5">
        <span className="text-base font-bold tracking-tight text-white drop-shadow">Takes</span>
        <button
          onClick={onOpenComposer}
          className="pointer-events-auto flex h-9 items-center gap-1.5 rounded-full bg-black/55 px-3 text-xs font-medium text-white backdrop-blur-md ring-1 ring-white/20 hover:bg-black/75"
        >
          <AnimatedIcon icon={Plus} size={14} />
          Criar
        </button>
      </div>

      {reels.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
          <Film size={28} strokeWidth={1.5} className="text-white/60" />
          <p className="text-sm font-semibold text-white">Nenhum Take ainda</p>
          <p className="max-w-xs text-xs text-white/60">
            Grave com sua câmera, faça um Boomerang ou envie um vídeo da sua galeria.
          </p>
          <button
            onClick={onOpenComposer}
            className="mt-1 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-[#132133]"
          >
            Criar Take
          </button>
        </div>
      ) : (
        <div
          ref={containerRef}
          onScroll={onScroll}
          className="no-scrollbar h-full w-full snap-y snap-mandatory overflow-y-scroll"
        >
          {reels.map((reel, idx) => (
            <div key={reel.id} className="h-full w-full snap-start">
              <ReelCard
                reel={reel}
                user={user}
                accounts={accounts}
                isActive={idx === activeIndex}
                muted={muted}
                onToggleMute={() => setMuted((m) => !m)}
                onToggleLike={() => onToggleLike(reel.id)}
                onToggleSave={() => onToggleSave(reel.id)}
                onToggleFollow={() => onToggleFollow(reel.authorId)}
                onOpenComments={() => onOpenComments(reel)}
                onDelete={() => onDeletePost(reel.id)}
                onShare={() => setSharingPost(reel)}
                onInspectAuthor={() => onInspectAuthor?.(reel)}
                onReport={() =>
                  onReport({
                    targetType: 'reel',
                    targetId: reel.id,
                    targetUserId: reel.authorId,
                    targetHandle: reel.authorHandle,
                    contentPreview: reel.caption || reel.audioTrack || 'Take Vertical',
                  })
                }
              />
            </div>
          ))}
        </div>
      )}

      <ShareModal
        open={Boolean(sharingPost)}
        onClose={() => setSharingPost(null)}
        post={sharingPost}
      />
    </div>
  );
}
