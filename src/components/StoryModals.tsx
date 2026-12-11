import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Flag,
  Heart,
  Image as ImageIcon,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Plus,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addHighlight,
  addStory,
  canModerateUsers,
  deleteHighlight,
  deleteStory,
  markStoryViewed,
  prepareFile,
  removeStoryFromHighlight,
  type AuthUser,
  type MusicTrack,
  type PreparedMedia,
  type StoryItem,
} from '@/store';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { Sheet } from '@/components/Sheet';
import { MusicPickerSheet } from '@/components/MusicPickerSheet';
import { MediaCaptureEditor } from '@/components/MediaCaptureEditor';
import { ShareModal } from '@/components/ShareModal';
import { timeAgo } from '@/utils/format';
import { ambientPlayer } from '@/utils/audio';
import {
  sanitizeRenderText,
  sanitizeSingleLineInput,
  sanitizeTextInput,
} from '@/utils/sanitize';
import type { ReportTarget } from '@/components/ReportModal';

interface StoryViewerProps {
  open: boolean;
  title?: string;
  highlightId?: string | null;
  items: StoryItem[];
  initialIndex?: number;
  currentUser: AuthUser;
  onClose: () => void;
  onViewed?: () => void;
  onDeleted?: () => void;
  onReply?: (story: StoryItem, text: string) => void;
  onReport?: (target: ReportTarget) => void;
  onInspectAuthor?: (story: StoryItem) => void;
}

export function StoryViewerModal({
  open,
  title,
  highlightId,
  items,
  initialIndex = 0,
  currentUser,
  onClose,
  onViewed,
  onDeleted,
  onReply,
  onReport,
  onInspectAuthor,
}: StoryViewerProps) {
  const [index, setIndex] = useState(initialIndex);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [liked, setLiked] = useState(false);
  const [reply, setReply] = useState('');
  const [replySent, setReplySent] = useState(false);
  const [isLandscapeVideo, setIsLandscapeVideo] = useState(false);
  const [sharingStory, setSharingStory] = useState<StoryItem | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (open) {
      setIndex(Math.min(initialIndex, Math.max(0, items.length - 1)));
      setProgress(0);
      setPaused(false);
      setMenuOpen(false);
      setLiked(false);
      setReply('');
      setReplySent(false);
      setIsLandscapeVideo(false);
      setSharingStory(null);
    } else {
      audioRef.current?.pause();
      ambientPlayer.stop();
    }
  }, [open, initialIndex, items.length]);

  const current = items[index];

  useEffect(() => {
    if (!open || !current) return;
    if (!current.viewedByIds.includes(currentUser.id)) {
      markStoryViewed(current.id, currentUser.id);
      onViewed?.();
    }
    setProgress(0);
    setLiked(false);
    setIsLandscapeVideo(false);
  }, [open, index, current?.id]);

  // Play attached MusicPicker track if present
  useEffect(() => {
    audioRef.current?.pause();
    ambientPlayer.stop();
    if (!open || !current?.music || paused || muted || menuOpen || sharingStory) return;

    if (current.music.previewUrl) {
      if (!audioRef.current) audioRef.current = new Audio();
      audioRef.current.src = current.music.previewUrl;
      audioRef.current.currentTime = current.music.startSec ?? 0;
      void audioRef.current.play().catch(() => ambientPlayer.start('bio'));
    } else {
      ambientPlayer.start('bio');
    }

    return () => {
      audioRef.current?.pause();
      ambientPlayer.stop();
    };
  }, [open, index, current?.id, paused, muted, menuOpen, sharingStory]);

  useEffect(() => {
    if (!open || !current || paused || menuOpen || sharingStory) return;
    const duration =
      current.music?.durationSec
        ? current.music.durationSec * 1000
        : current.media.kind === 'video'
          ? 6000
          : 4800;
    const tickMs = 50;
    const step = (tickMs / duration) * 100;

    const timer = window.setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 100 : Math.min(100, prev + step)));
    }, tickMs);

    return () => clearInterval(timer);
  }, [open, index, current?.id, paused, menuOpen, sharingStory]);

  useEffect(() => {
    if (!open || !current || progress < 100) return;
    if (index < items.length - 1) {
      setProgress(0);
      setIndex((i) => i + 1);
    } else {
      onClose();
    }
  }, [open, current?.id, progress, index, items.length, onClose]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (paused || menuOpen || sharingStory) vid.pause();
    else void vid.play().catch(() => {});
  }, [paused, menuOpen, sharingStory, index]);

  if (!open || !current) return null;

  const canModify = current.authorId === currentUser.id || canModerateUsers(currentUser);
  const safeTitle = sanitizeRenderText(title || current.authorName);
  const safeCaption = sanitizeRenderText(current.caption);

  const prev = () => {
    if (index > 0) setIndex((i) => i - 1);
    else setProgress(0);
  };

  const next = () => {
    if (index < items.length - 1) setIndex((i) => i + 1);
    else onClose();
  };

  const sendReply = () => {
    const cleanReply = sanitizeTextInput(reply, 500);
    if (!cleanReply) return;
    onReply?.(current, cleanReply);
    setReply('');
    setReplySent(true);
    window.setTimeout(() => setReplySent(false), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95">
      <div className="relative flex h-full w-full max-w-md flex-col overflow-hidden bg-[#0B0B0D] md:h-[90dvh] md:w-full md:max-w-xl md:rounded-2xl md:border md:border-white/10">
        {/* Top Progress Bars & Controls */}
        <div className="absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/85 via-black/40 to-transparent px-3 pt-3 pb-6">
          <div className="mb-3 flex gap-1.5">
            {items.map((item, i) => {
              const fill = i < index ? 100 : i === index ? progress : 0;
              return (
                <div key={item.id} className="h-[2.5px] flex-1 overflow-hidden rounded-full bg-white/25">
                  <div
                    className="h-full bg-white transition-[width] duration-75 ease-linear"
                    style={{ width: `${fill}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setPaused(true);
                onInspectAuthor?.(current);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setPaused(true);
                  onInspectAuthor?.(current);
                }
              }}
              className="flex min-w-0 cursor-pointer items-center gap-2.5 transition hover:opacity-90"
            >
              <Avatar name={current.authorName} src={current.authorAvatar} size={34} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-white">
                    {safeTitle}
                  </span>
                  <VerifiedBadge
                    tier={current.authorBadgeTier}
                    verified={current.authorVerified}
                    size={14}
                    holderHandle={current.authorHandle}
                  />
                </div>
                <div className="truncate text-[11px] text-white/70">
                  {sanitizeRenderText(current.authorHandle)} · {timeAgo(current.createdAt)}
                  {!highlightId ? ' · Expira em 24h' : ''}
                </div>
              </div>
            </div>

            <div className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Reproduzir momento' : 'Pausar momento'}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/70"
              >
                {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} />}
              </button>

              {(current.media.kind === 'video' || current.music) && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? 'Ativar som do momento' : 'Silenciar momento'}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/70"
                >
                  {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              )}

              <button
                type="button"
                onClick={() => setMenuOpen((m) => !m)}
                aria-label="Opções do momento"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/70"
              >
                <MoreHorizontal size={17} />
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar momento"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/70"
              >
                <X size={18} />
              </button>

              {menuOpen && (
                <div className="absolute right-8 top-11 z-40 w-52 overflow-hidden rounded-xl bg-surface-2 shadow-2xl hairline">
                  <div className="flex items-center gap-2 px-3.5 py-2.5 text-xs text-text-2 hairline-b">
                    <Eye size={14} />
                    <span>Visto por {current.viewedByIds.length}</span>
                  </div>

                  {canModify && highlightId && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          removeStoryFromHighlight(highlightId, current.id);
                          onDeleted?.();
                          if (items.length <= 1) onClose();
                          else setIndex((i) => Math.max(0, i - 1));
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-text hover:bg-surface-3"
                      >
                        <Trash2 size={14} strokeWidth={1.5} className="text-down" />
                        Remover do Destaque
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          deleteHighlight(highlightId);
                          onDeleted?.();
                          onClose();
                        }}
                        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-down hover:bg-surface-3"
                      >
                        <Trash2 size={14} strokeWidth={1.5} />
                        Excluir Destaque
                      </button>
                    </>
                  )}

                  {canModify && !highlightId && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        deleteStory(current.id);
                        onDeleted?.();
                        if (items.length <= 1) onClose();
                        else setIndex((i) => Math.max(0, i - 1));
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-down hover:bg-surface-3"
                    >
                      <Trash2 size={14} strokeWidth={1.5} />
                      Excluir Momento
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onReport?.({
                        targetType: 'story',
                        targetId: current.id,
                        targetUserId: current.authorId,
                        targetHandle: current.authorHandle,
                        contentPreview: safeCaption || current.media.name || 'Mídia do Momento',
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

          {/* Attached Music Pill inside Momento */}
          {current.music && (
            <div className="mt-2.5 inline-flex max-w-full items-center gap-2 rounded-full bg-black/55 px-3 py-1 backdrop-blur-md hairline">
              <Music size={12} strokeWidth={1.5} className="shrink-0 text-up" />
              <span className="truncate text-[11px] font-medium text-white">
                {sanitizeRenderText(current.music.title)} — {sanitizeRenderText(current.music.artist)} ({current.music.durationSec}s)
              </span>
            </div>
          )}
        </div>

        {/* Media Canvas */}
        <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
          <div className="absolute inset-0 flex items-center justify-center">
            {current.media.kind === 'video' ? (
              <video
                ref={videoRef}
                key={current.id}
                src={current.media.dataUrl}
                poster={current.media.posterUrl}
                autoPlay
                loop
                muted={muted}
                playsInline
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  setIsLandscapeVideo(v.videoWidth > v.videoHeight);
                }}
                style={{ filter: current.media.filter || undefined }}
                data-landscape={isLandscapeVideo ? '1' : '0'}
                className="h-full w-full object-contain"
              />
            ) : (
              <img
                src={current.media.dataUrl}
                alt={safeCaption || 'Momento'}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain"
              />
            )}
          </div>

          {current.media.kind === 'video' &&
            current.media.textOverlays?.map((ov) => (
              <div
                key={ov.id}
                style={{ left: `${ov.x}%`, top: `${ov.y}%`, color: ov.color }}
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 text-lg font-bold drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]"
              >
                {sanitizeRenderText(ov.text)}
              </div>
            ))}

          <button
            type="button"
            onClick={prev}
            aria-label="Momento anterior"
            className="absolute inset-y-20 left-0 z-20 w-1/3 cursor-pointer"
          />
          <button
            type="button"
            onClick={next}
            aria-label="Próximo momento"
            className="absolute inset-y-20 right-0 z-20 w-2/3 cursor-pointer"
          />

          {index > 0 && (
            <button
              type="button"
              onClick={prev}
              aria-label="Anterior"
              className="absolute left-2 top-1/2 z-30 -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white/80 hover:text-white"
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {index < items.length - 1 && (
            <button
              type="button"
              onClick={next}
              aria-label="Próximo"
              className="absolute right-2 top-1/2 z-30 -translate-y-1/2 rounded-full bg-black/40 p-1.5 text-white/80 hover:text-white"
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>

        {/* Bottom Caption + Reply / Heart / Share Bar */}
        <div className="absolute inset-x-0 bottom-0 z-30 space-y-3 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pt-12 pb-5">
          {safeCaption && (
            <p className="text-sm leading-relaxed text-white">{safeCaption}</p>
          )}

          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-2 rounded-full bg-white/10 px-4 py-2 backdrop-blur-md hairline">
              <input
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
                onKeyDown={(e) => e.key === 'Enter' && sendReply()}
                placeholder={replySent ? 'Resposta enviada!' : 'Responder…'}
                className="w-full bg-transparent text-xs text-white outline-none placeholder:text-white/60"
              />
              {reply.trim() && (
                <button
                  type="button"
                  onClick={sendReply}
                  aria-label="Enviar resposta"
                  className="text-white"
                >
                  <Send size={14} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLiked((l) => !l)}
              aria-label="Curtir momento"
              className={`flex h-10 w-10 items-center justify-center rounded-full bg-white/10 backdrop-blur-md ${
                liked ? 'text-down' : 'text-white'
              }`}
            >
              <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
            </button>

            <button
              type="button"
              onClick={() => {
                setPaused(true);
                setSharingStory(current);
              }}
              aria-label="Compartilhar momento"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
            >
              <Share2 size={17} />
            </button>
          </div>
        </div>
      </div>

      <ShareModal
        open={Boolean(sharingStory)}
        story={sharingStory}
        onClose={() => {
          setSharingStory(null);
          setPaused(false);
        }}
      />
    </div>
  );
}

interface StoryComposerSheetProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onCreated: () => void;
}

export function StoryComposerSheet({ open, onClose, user, onCreated }: StoryComposerSheetProps) {
  const [media, setMedia] = useState<PreparedMedia | null>(null);
  const [caption, setCaption] = useState('');
  const [music, setMusic] = useState<MusicTrack | undefined>(undefined);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);

  const submit = () => {
    if (!media) return;
    addStory({
      authorId: user.id,
      authorName: user.name,
      authorHandle: user.handle,
      authorAvatar: user.avatar,
      authorVerified: Boolean(user.verified || user.isOfficial),
      authorBadgeTier: user.badgeTier,
      caption: sanitizeTextInput(caption, 500),
      media,
      music,
    });
    setMedia(null);
    setCaption('');
    setMusic(undefined);
    onCreated();
    onClose();
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Adicionar ao Momento" maxHeight="92vh">
        <div className="space-y-4 p-4 pb-8">
          {!media ? (
            <MediaCaptureEditor
              initialMode="foto"
              confirmLabel="Continuar para Momento"
              onCancel={onClose}
              onConfirm={(res) => {
                setMedia(res.media);
                if (res.music) setMusic(res.music);
              }}
            />
          ) : (
            <>
              <div className="relative flex items-center justify-center overflow-hidden rounded-xl bg-black hairline">
                {media.kind === 'video' ? (
                  <video
                    src={media.dataUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    style={{ filter: media.filter || undefined }}
                    className="block max-h-72 max-w-full h-auto w-auto bg-black object-contain"
                  />
                ) : (
                  <img
                    src={media.dataUrl}
                    alt="Prévia do momento"
                    className="block max-h-72 max-w-full h-auto w-auto object-contain"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setMedia(null)}
                  aria-label="Remover mídia do momento"
                  className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white"
                >
                  <X size={16} />
                </button>
                {media.exifStripped && (
                  <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
                    <ShieldCheck size={12} strokeWidth={1.5} /> EXIF Removido
                  </span>
                )}
              </div>

              {music ? (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 p-2.5 hairline">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src={music.cover}
                      alt={sanitizeRenderText(music.title)}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-text">
                        {sanitizeRenderText(music.title)}
                      </div>
                      <div className="truncate text-[11px] text-text-2">
                        {sanitizeRenderText(music.artist)} · {music.durationSec}s
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMusic(undefined)}
                    aria-label="Remover música"
                    className="text-text-3 hover:text-down"
                  >
                    <X size={15} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  className="liquid-glass-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold"
                >
                  <Music size={14} strokeWidth={1.5} className="text-up" />
                  Adicionar Música (Pesquisar músicas)
                </button>
              )}

              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Escreva uma legenda para seu momento…"
                maxLength={140}
                className="w-full rounded-xl bg-surface-2 px-4 py-3 text-sm text-text outline-none placeholder:text-text-3"
              />

              <button
                type="button"
                onClick={submit}
                className="liquid-glass-light flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold"
              >
                <Plus size={16} strokeWidth={1.5} />
                Compartilhar no Momento
              </button>
            </>
          )}
        </div>
      </Sheet>

      <MusicPickerSheet
        open={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setMusic(track)}
        title="Música do Momento"
      />
    </>
  );
}

interface HighlightComposerSheetProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onCreated: () => void;
}

export function HighlightComposerSheet({ open, onClose, user, onCreated }: HighlightComposerSheetProps) {
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [items, setItems] = useState<Array<{ media: PreparedMedia; caption: string }>>([]);
  const [coverIdx, setCoverIdx] = useState(0);
  const [music, setMusic] = useState<MusicTrack | undefined>(undefined);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setBusy(true);
    try {
      const selected = Array.from(fileList).slice(0, 15);
      const preparedList: Array<{ media: PreparedMedia; caption: string }> = [];
      for (const file of selected) {
        const prepared = await prepareFile(file);
        preparedList.push({ media: prepared, caption: '' });
      }
      setItems((prev) => [...prev, ...preparedList].slice(0, 20));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeItem = (idx: number) => {
    setItems((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setCoverIdx((c) => (c >= next.length ? Math.max(0, next.length - 1) : c));
      return next;
    });
  };

  const submit = () => {
    const cleanTitle = sanitizeSingleLineInput(title, 50);
    if (!cleanTitle || items.length === 0) return;
    const cleanCaption = sanitizeTextInput(caption, 500);
    const coverMedia = items[coverIdx]?.media ?? items[0].media;
    addHighlight({
      title: cleanTitle,
      coverUrl: coverMedia.posterUrl || coverMedia.dataUrl,
      caption: cleanCaption,
      music,
      items: items.map((entry) => ({
        media: entry.media,
        caption: cleanCaption,
        music,
      })),
      user,
    });
    setTitle('');
    setCaption('');
    setItems([]);
    setCoverIdx(0);
    setMusic(undefined);
    onCreated();
    onClose();
  };

  const activePreview = items[coverIdx]?.media ?? items[0]?.media ?? null;

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Novo Destaque" maxHeight="92vh">
        <div className="space-y-4 p-4 pb-8">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-text-2">Nome do Destaque</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Estúdio, Viagens, 2026"
              maxLength={24}
              className="w-full rounded-xl bg-surface-2 px-4 py-3 text-sm text-text outline-none placeholder:text-text-3"
            />
          </div>

          {activePreview ? (
            <div className="space-y-2.5">
              <div className="relative flex items-center justify-center overflow-hidden rounded-xl bg-black hairline">
                {activePreview.kind === 'video' ? (
                  <video src={activePreview.dataUrl} controls className="block max-h-56 max-w-full h-auto w-auto object-contain" />
                ) : (
                  <img src={activePreview.dataUrl} alt="Capa do destaque" className="block max-h-56 max-w-full h-auto w-auto object-contain" />
                )}
                <span className="absolute left-2 top-2 rounded-full bg-black/75 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                  {items.length} {items.length === 1 ? 'mídia selecionada' : 'mídias selecionadas'} · Capa #{coverIdx + 1}
                </span>
              </div>

              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                {items.map((entry, idx) => {
                  const thumb = entry.media.posterUrl || entry.media.dataUrl;
                  const isCover = idx === coverIdx;
                  return (
                    <div
                      key={`${entry.media.name}-${idx}`}
                      className={`relative h-16 w-14 shrink-0 overflow-hidden rounded-xl bg-black ${
                        isCover ? 'ring-2 ring-up' : 'hairline'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setCoverIdx(idx)}
                        title="Usar como capa do destaque"
                        className="flex h-full w-full items-center justify-center"
                      >
                        {entry.media.kind === 'video' && !entry.media.posterUrl ? (
                          <video src={entry.media.dataUrl} muted playsInline className="h-full w-full object-contain" />
                        ) : (
                          <img src={thumb} alt={`Mídia ${idx + 1}`} className="h-full w-full object-contain" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        aria-label={`Remover mídia ${idx + 1}`}
                        className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/80 text-white hover:bg-down"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                  aria-label="Adicionar mais fotos ou vídeos"
                  className="flex h-16 w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-hairline bg-surface-2 text-text-2 hover:bg-surface-3 hover:text-text"
                >
                  <Plus size={16} />
                  <span className="text-[9px] font-semibold">Mais</span>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
              className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-hairline bg-surface-2 py-10 text-text-2 transition hover:bg-surface-3"
            >
              <ImageIcon size={22} />
              <span className="text-sm font-medium text-text">
                {busy ? 'Carregando…' : 'Selecionar fotos e vídeos para o destaque'}
              </span>
              <span className="text-[11px] text-text-3">Você pode escolher várias fotos e vídeos de uma vez</span>
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            multiple
            className="hidden"
            onChange={onFiles}
          />

          {music ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 p-2.5 hairline">
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src={music.cover}
                  alt={sanitizeRenderText(music.title)}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-lg object-cover"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-text">
                    {sanitizeRenderText(music.title)}
                  </div>
                  <div className="truncate text-[11px] text-text-2">
                    {sanitizeRenderText(music.artist)} · {music.durationSec}s
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMusic(undefined)}
                aria-label="Remover música do destaque"
                className="text-text-3 hover:text-down"
              >
                <X size={15} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMusicPickerOpen(true)}
              className="liquid-glass-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold"
            >
              <Music size={14} strokeWidth={1.5} className="text-up" />
              Adicionar Música ao Destaque
            </button>
          )}

          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Nota ou legenda opcional…"
            maxLength={120}
            className="w-full rounded-xl bg-surface-2 px-4 py-3 text-sm text-text outline-none placeholder:text-text-3"
          />

          <button
            type="button"
            onClick={submit}
            disabled={!title.trim() || items.length === 0 || busy}
            className="liquid-glass-light flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold disabled:opacity-40"
          >
            Salvar Destaque
          </button>
        </div>
      </Sheet>

      <MusicPickerSheet
        open={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setMusic(track)}
        title="Música do Destaque"
      />
    </>
  );
}
