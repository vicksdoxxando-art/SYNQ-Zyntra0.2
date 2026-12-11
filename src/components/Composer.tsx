import { useEffect, useState } from 'react';
import { Hash, Music, Send, ShieldCheck, X } from 'lucide-react';
import {
  createPost,
  VIDEO_NICHES,
  type AuthUser,
  type MusicTrack,
  type PreparedMedia,
} from '@/store';
import { Sheet } from '@/components/Sheet';
import { Avatar } from '@/components/Avatar';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { MediaCaptureEditor } from '@/components/MediaCaptureEditor';
import { MusicPickerSheet } from '@/components/MusicPickerSheet';
import { sanitizeRenderText, sanitizeTextInput } from '@/utils/sanitize';

interface ComposerProps {
  open: boolean;
  onClose: () => void;
  user: AuthUser;
  onPosted: () => void;
  defaultKind?: 'reel' | 'post';
  defaultNiche?: string;
}

export function Composer({
  open,
  onClose,
  user,
  onPosted,
  defaultKind = 'post',
  defaultNiche = '',
}: ComposerProps) {
  const [caption, setCaption] = useState('');
  const [media, setMedia] = useState<PreparedMedia | null>(null);
  const [music, setMusic] = useState<MusicTrack | undefined>(undefined);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [kind, setKind] = useState<'reel' | 'post'>(defaultKind);
  const [niche, setNiche] = useState<string>(defaultNiche);
  const [isLandscapeVideo, setIsLandscapeVideo] = useState(false);

  useEffect(() => {
    if (open) {
      setKind(defaultKind);
      setNiche(defaultNiche);
    }
  }, [open, defaultKind, defaultNiche]);

  const resetAndClose = () => {
    setCaption('');
    setMedia(null);
    setMusic(undefined);
    setNiche(defaultNiche);
    onClose();
  };

  const submit = () => {
    const cleanCaption = sanitizeTextInput(caption, 2200);
    if (!cleanCaption.trim() && !media) return;
    createPost({
      authorId: user.id,
      authorName: user.name,
      authorHandle: user.handle,
      authorAvatar: user.avatar,
      authorVerified: Boolean(user.verified || user.isOfficial),
      authorBadgeTier: user.badgeTier,
      isOfficial: Boolean(user.isOfficial),
      caption: cleanCaption,
      media: media ?? undefined,
      music,
      kind,
      niche: niche || undefined,
      audioTrack: music
        ? `${music.title} — ${music.artist}`
        : kind === 'reel'
          ? 'Áudio Original'
          : undefined,
    });
    setCaption('');
    setMedia(null);
    setMusic(undefined);
    setNiche(defaultNiche);
    onPosted();
    onClose();
  };

  return (
    <>
      <Sheet open={open} onClose={resetAndClose} title="Novo Post" maxHeight="92vh">
        <div className="space-y-4 p-4 pb-8">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} src={user.avatar} size={40} />
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5 text-[15px] font-semibold text-text">
                <span className="truncate">{user.name}</span>
                <VerifiedBadge
                  tier={user.badgeTier}
                  verified={user.verified}
                  isOfficial={user.isOfficial}
                  size={14}
                  holderHandle={user.handle}
                />
              </div>
              <div className="text-[13px] text-text-2">{user.handle}</div>
            </div>
            <div className="ml-auto flex gap-1.5">
              {(['post', 'reel'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                    kind === k ? 'bg-cta text-cta-text' : 'bg-surface-2 text-text-2 hairline'
                  }`}
                >
                  {k === 'reel' ? 'Take' : 'Post'}
                </button>
              ))}
            </div>
          </div>

          {!media ? (
            <MediaCaptureEditor
              initialMode={kind === 'reel' ? 'reels' : 'foto'}
              confirmLabel="Continuar para legenda"
              onCancel={resetAndClose}
              onConfirm={(res) => {
                setIsLandscapeVideo(false);
                setMedia(res.media);
                if (res.music) setMusic(res.music);
                if (res.media.kind === 'video') setKind('reel');
              }}
            />
          ) : (
            <div className="space-y-3">
              <div className="relative flex items-center justify-center overflow-hidden rounded-2xl bg-black hairline">
                {media.kind === 'video' ? (
                  <video
                    src={media.dataUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    controls={!media.isBoomerang}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      setIsLandscapeVideo(v.videoWidth > v.videoHeight);
                    }}
                    style={{ filter: media.filter || undefined }}
                    data-landscape={isLandscapeVideo ? '1' : '0'}
                    className="block max-h-72 max-w-full h-auto w-auto bg-black object-contain"
                  />
                ) : (
                  <img
                    src={media.dataUrl}
                    alt="Preview"
                    className="block max-h-72 max-w-full h-auto w-auto object-contain"
                  />
                )}

                {media.kind === 'video' &&
                  media.textOverlays?.map((ov) => (
                    <div
                      key={ov.id}
                      style={{ left: `${ov.x}%`, top: `${ov.y}%`, color: ov.color }}
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-base font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]"
                    >
                      {sanitizeRenderText(ov.text)}
                    </div>
                  ))}

                <button
                  type="button"
                  onClick={() => setMedia(null)}
                  aria-label="Remover mídia"
                  className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white"
                >
                  <X size={16} />
                </button>

                <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-medium text-white">
                  <span>
                    {media.isBoomerang
                      ? 'Boomerang'
                      : media.kind === 'video'
                        ? 'Vídeo'
                        : media.kind === 'gif'
                          ? 'GIF'
                          : 'Foto'}
                  </span>
                  {media.exifStripped && (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <ShieldCheck size={11} strokeWidth={1.5} /> EXIF Removido
                    </span>
                  )}
                </div>
              </div>

              {/* Music attachment bar */}
              {music ? (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 hairline">
                  <div className="flex min-w-0 items-center gap-2">
                    <Music size={14} strokeWidth={1.5} className="shrink-0 text-up" />
                    <span className="truncate text-xs font-medium text-text">
                      ♪ {music.title} — {music.artist} ({music.durationSec}s)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMusic(undefined)}
                    aria-label="Remove music"
                    className="text-text-3 hover:text-down"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setMusicPickerOpen(true)}
                  className="liquid-glass-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold"
                >
                  <Music size={14} strokeWidth={1.5} className="text-up" />
                  Adicionar Música (15s–30s)
                </button>
              )}
            </div>
          )}

          {/* Video / Post Niche / Genre Picker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5 text-[11px] font-medium text-text-2">
              <span>Nicho / Gênero (ajuda no Explore)</span>
              {niche && (
                <button
                  type="button"
                  onClick={() => setNiche('')}
                  className="text-[11px] text-text-3 hover:text-text"
                >
                  Limpar
                </button>
              )}
            </div>
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
              {VIDEO_NICHES.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setNiche((prev) => (prev === g ? '' : g))}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition ${
                    niche === g
                      ? 'bg-cta text-cta-text'
                      : 'bg-surface-2 text-text-2 hover:text-text hairline'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder={
                kind === 'reel'
                  ? 'Escreva uma legenda ou #hashtags (ex: #funk #baile)…'
                  : 'Escreva uma legenda… Use #tags para nichos'
              }
              rows={2}
              maxLength={500}
              className="w-full resize-none rounded-xl bg-surface-2 p-3 text-sm text-text outline-none placeholder:text-text-3 focus:bg-surface-3"
            />
            <div className="flex items-center justify-between px-1">
              <span className="flex items-center gap-1 text-[12px] text-text-3">
                <Hash size={12} /> {caption.length}/500
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={submit}
            disabled={!caption.trim() && !media}
            className="liquid-glass-light flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold transition disabled:opacity-40"
          >
            <Send size={16} strokeWidth={1.5} /> Publicar
          </button>
        </div>
      </Sheet>

      <MusicPickerSheet
        open={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(track) => setMusic(track)}
        title="Pesquisar músicas"
      />
    </>
  );
}

