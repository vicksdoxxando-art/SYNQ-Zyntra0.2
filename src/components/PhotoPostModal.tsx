import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Music,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { canModerateUsers, type AuthUser, type Post } from '@/store';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { formatCount, timeAgo } from '@/utils/format';
import { ambientPlayer } from '@/utils/audio';
import type { ReportTarget } from '@/components/ReportModal';
import { ShareModal } from '@/components/ShareModal';
import { sanitizeRenderText } from '@/utils/sanitize';

interface PhotoPostModalProps {
  post: Post | null;
  user: AuthUser;
  onClose: () => void;
  onToggleLike: (postId: string) => void;
  onToggleSave: (postId: string) => void;
  onToggleFollow: (targetUserId: string) => void;
  onOpenComments: (post: Post) => void;
  onDeletePost: (postId: string) => void;
  onReport: (target: ReportTarget) => void;
  onInspectAuthor?: (post: Post) => void;
}

export function PhotoPostModal({
  post,
  user,
  onClose,
  onToggleLike,
  onToggleSave,
  onToggleFollow,
  onOpenComments,
  onDeletePost,
  onReport,
  onInspectAuthor,
}: PhotoPostModalProps) {
  const [zoomed, setZoomed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    ambientPlayer.stop();
    setAudioPlaying(false);
  };

  useEffect(() => {
    stopAudio();
    return () => stopAudio();
  }, [post?.id]);

  if (!post) return null;

  const isLiked = post.likedByIds.includes(user.id);
  const isSaved = post.savedByIds.includes(user.id);
  const canDelete = post.authorId === user.id || canModerateUsers(user);

  const mediaUrl = post.media?.dataUrl || post.media?.posterUrl || '';

  const toggleMusic = () => {
    if (!post.music) return;
    if (audioPlaying) {
      stopAudio();
      return;
    }
    setAudioPlaying(true);
    if (post.music.previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = post.music.previewUrl;
      audioRef.current.currentTime = post.music.startSec ?? 0;
      audioRef.current.onended = () => setAudioPlaying(false);
      void audioRef.current.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95">
      <div className="relative flex h-full w-full max-w-md flex-col bg-bg md:h-[90dvh] md:max-w-2xl md:overflow-hidden md:rounded-2xl md:border md:border-hairline">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 hairline-b">
          <div
            role="button"
            tabIndex={0}
            onClick={() => onInspectAuthor?.(post)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onInspectAuthor?.(post);
              }
            }}
            className="flex min-w-0 cursor-pointer items-center gap-2.5 transition hover:opacity-90"
          >
            <Avatar name={post.authorName} src={post.authorAvatar} size={36} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-text">{sanitizeRenderText(post.authorName)}</span>
                <VerifiedBadge
                  tier={post.authorBadgeTier}
                  verified={post.authorVerified}
                  isOfficial={post.isOfficial}
                  size={14}
                  holderHandle={post.authorHandle}
                />
              </div>
              <div className="truncate text-xs text-text-3">
                {sanitizeRenderText(post.authorHandle)} · {timeAgo(post.createdAt)}
              </div>
            </div>
          </div>

          <div className="relative flex items-center gap-1">
            {post.authorId !== user.id && (
              <button
                type="button"
                onClick={() => onToggleFollow(post.authorId)}
                className={`mr-1 rounded-full px-3 py-1 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                  user.followingList.includes(post.authorId)
                    ? 'liquid-glass-btn'
                    : 'liquid-glass-light'
                }`}
              >
                {user.followingList.includes(post.authorId) ? 'Seguindo' : 'Seguir'}
              </button>
            )}

            {post.music && (
              <button
                type="button"
                onClick={toggleMusic}
                aria-label={audioPlaying ? 'Silenciar música do post' : 'Tocar música do post'}
                className="flex h-10 w-10 items-center justify-center rounded-full text-up hover:bg-surface-2"
              >
                {audioPlaying ? <Volume2 size={18} strokeWidth={1.5} /> : <VolumeX size={18} strokeWidth={1.5} />}
              </button>
            )}

            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              aria-label={zoomed ? 'Redefinir zoom' : 'Ampliar foto'}
              className="flex h-10 w-10 items-center justify-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text"
            >
              {zoomed ? <ZoomOut size={18} strokeWidth={1.5} /> : <ZoomIn size={18} strokeWidth={1.5} />}
            </button>

            <button
              type="button"
              onClick={() => setMenuOpen((m) => !m)}
              aria-label="Opções do post"
              className="flex h-10 w-10 items-center justify-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text"
            >
              <MoreHorizontal size={19} strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={() => {
                stopAudio();
                onClose();
              }}
              aria-label="Fechar visualizador"
              className="flex h-10 w-10 items-center justify-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text"
            >
              <X size={20} strokeWidth={1.5} />
            </button>

            {menuOpen && (
              <div className="absolute right-10 top-11 z-40 w-44 overflow-hidden rounded-xl bg-surface-2 shadow-2xl hairline">
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      stopAudio();
                      onDeletePost(post.id);
                      onClose();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-down hover:bg-surface-3"
                  >
                    <Trash2 size={14} strokeWidth={1.5} />
                    Excluir Post
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onReport({
                      targetType: post.kind,
                      targetId: post.id,
                      targetUserId: post.authorId,
                      targetHandle: post.authorHandle,
                      contentPreview: post.caption || post.media?.name || 'Post de mídia',
                    });
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-text hover:bg-surface-3"
                >
                  <Flag size={14} strokeWidth={1.5} />
                  Denunciar
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Media Viewport */}
        <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
          <div className="absolute inset-0 flex items-center justify-center">
            {post.media?.kind === 'video' ? (
              <video
                src={post.media.dataUrl}
                poster={post.media.posterUrl}
                controls
                autoPlay
                loop
                playsInline
                className="h-full w-full object-contain"
              />
            ) : mediaUrl ? (
              <div className="flex h-full w-full items-center justify-center overflow-auto">
                <img
                  src={mediaUrl}
                  alt={post.caption || 'Foto'}
                  referrerPolicy="no-referrer"
                  onClick={() => setZoomed((z) => !z)}
                  className={`h-full w-full cursor-zoom-in object-contain transition-transform duration-200 ${
                    zoomed ? 'scale-150 cursor-zoom-out' : 'scale-100'
                  }`}
                />
              </div>
            ) : (
              <div className="flex h-full w-full items-center justify-center px-6 text-center">
                <p className="text-base font-medium leading-relaxed text-white">
                  {sanitizeRenderText(post.caption || post.authorHandle)}
                </p>
              </div>
            )}
          </div>

          {post.music && (
            <button
              type="button"
              onClick={toggleMusic}
              className="absolute bottom-3 left-4 right-4 flex items-center justify-between gap-2 rounded-xl bg-black/75 px-3 py-2 backdrop-blur-md hairline"
            >
              <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-white">
                <Music size={13} strokeWidth={1.5} className="shrink-0 text-emerald-400" />
                <span className="truncate">
                  ♪ {post.music.title} — {post.music.artist}
                </span>
              </span>
              <span className="text-[11px] font-semibold text-emerald-400 whitespace-nowrap">
                {audioPlaying ? 'Tocando' : 'Toque para Ouvir'}
              </span>
            </button>
          )}
        </div>

        {/* Bottom Caption & Actions */}
        <div className="space-y-3 bg-bg px-4 py-3.5 hairline-t">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => onToggleLike(post.id)}
                className={`flex min-h-[36px] items-center gap-1.5 text-xs tabular-nums ${
                  isLiked ? 'text-down' : 'text-text-2 hover:text-text'
                }`}
              >
                <Heart size={20} strokeWidth={1.5} fill={isLiked ? 'currentColor' : 'none'} />
                <span>{formatCount(post.likes)}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenComments(post)}
                className="flex min-h-[36px] items-center gap-1.5 text-xs tabular-nums text-text-2 hover:text-text"
              >
                <MessageCircle size={20} strokeWidth={1.5} />
                <span>{formatCount(post.comments.length)}</span>
              </button>

              <button
                type="button"
                onClick={() => setShareOpen(true)}
                aria-label="Compartilhar"
                className="flex min-h-[36px] items-center text-text-2 hover:text-text"
              >
                <Share2 size={19} strokeWidth={1.5} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleSave(post.id)}
              aria-label="Salvar post"
              className={`flex min-h-[36px] min-w-[36px] items-center justify-center ${
                isSaved ? 'text-text' : 'text-text-2 hover:text-text'
              }`}
            >
              <Bookmark size={20} strokeWidth={1.5} fill={isSaved ? 'currentColor' : 'none'} />
            </button>
          </div>

          {post.caption && (
            <p className="text-sm leading-relaxed text-text">
              <button
                type="button"
                onClick={() => onInspectAuthor?.(post)}
                className="mr-2 font-semibold text-text hover:underline"
              >
                {sanitizeRenderText(post.authorHandle)}
              </button>
              {sanitizeRenderText(post.caption)}
            </p>
          )}
        </div>
      </div>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        post={post}
      />
    </div>
  );
}
