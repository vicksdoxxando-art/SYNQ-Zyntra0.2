import { useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  Disc3,
  ExternalLink,
  ListMusic,
  Music,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getSavedTracks, toggleSavedTrack, type MusicTrack } from '@/store';
import { formatDuration, toBioMusicTrack } from '@/services/musicCatalog';
import type { CatalogTrack } from '@/types/music';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { sanitizeExternalUrl } from '@/utils/format';

const MUSIC_APP_ICON = '/assets/aistudio/The_Soundwaves_of_Music_-_News_-_LogoLounge_9d7b7b12.jfif';

export type RepeatMode = 'off' | 'all' | 'one';

interface MusicPlayerOverlayProps {
  currentTrack: CatalogTrack | null;
  isPlaying: boolean;
  progressSec: number;
  durationSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  muted: boolean;
  queue: CatalogTrack[];
  nowPlayingOpen: boolean;
  hideMiniBar: boolean;
  hasNavVisible: boolean;
  dockTopOnMobile?: boolean;
  bioSongId?: string;
  onSetNowPlayingOpen: (open: boolean) => void;
  onTogglePlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleMute: () => void;
  onSelectFromQueue: (track: CatalogTrack) => void;
  onSetBioSong: (track: MusicTrack) => void;
  onCloseMiniPlayer: () => void;
}

export function SidebarMusicDock({
  currentTrack,
  isPlaying,
  progressSec,
  durationSec,
  onOpenNowPlaying,
  onTogglePlayPause,
  onNext,
  onClose,
}: {
  currentTrack: CatalogTrack | null;
  isPlaying: boolean;
  progressSec: number;
  durationSec: number;
  onOpenNowPlaying: () => void;
  onTogglePlayPause: () => void;
  onNext: () => void;
  onClose: () => void;
}) {
  const [coverBroken, setCoverBroken] = useState(false);

  if (!currentTrack) return null;

  const safeDuration = Math.max(1, durationSec || currentTrack.durationSec || 30);
  const pct = Math.min(100, Math.max(0, (progressSec / safeDuration) * 100));

  return (
    <div className="liquid-glass overflow-hidden rounded-2xl shadow-sm">
      <div className="flex items-center gap-2 px-2 py-1.5">
        <button
          type="button"
          onClick={onOpenNowPlaying}
          title="Abrir reprodutor completo"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {currentTrack.cover && !coverBroken ? (
            <img
              src={currentTrack.cover}
              alt={currentTrack.title}
              referrerPolicy="no-referrer"
              onError={() => setCoverBroken(true)}
              className="h-9 w-9 shrink-0 rounded-xl object-cover hairline"
            />
          ) : (
            <img
              src={MUSIC_APP_ICON}
              alt={currentTrack.title}
              className="h-9 w-9 shrink-0 rounded-xl object-cover hairline"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-bold text-text">{currentTrack.title}</div>
            <div className="truncate text-[10px] text-text-3">{currentTrack.artist}</div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pausar música' : 'Tocar música'}
            className="liquid-glass-accent flex h-7 w-7 items-center justify-center rounded-full text-[#FFFFFF]"
          >
            {isPlaying ? (
              <Pause size={12} strokeWidth={1.8} />
            ) : (
              <Play size={12} strokeWidth={1.8} className="translate-x-[0.5px]" />
            )}
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Próxima faixa"
            className="flex h-6 w-6 items-center justify-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text"
          >
            <SkipForward size={12} strokeWidth={1.5} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar player"
            className="flex h-6 w-6 items-center justify-center rounded-full text-text-3 hover:bg-surface-2 hover:text-text"
          >
            <X size={11} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="h-0.5 w-full bg-hairline">
        <div
          className="h-full bg-accent transition-[width] duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function MusicPlayerOverlay({
  currentTrack,
  isPlaying,
  progressSec,
  durationSec,
  shuffle,
  repeatMode,
  muted,
  queue,
  nowPlayingOpen,
  hideMiniBar,
  hasNavVisible,
  dockTopOnMobile = false,
  bioSongId,
  onSetNowPlayingOpen,
  onTogglePlayPause,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleMute,
  onSelectFromQueue,
  onSetBioSong,
  onCloseMiniPlayer,
}: MusicPlayerOverlayProps) {
  const [savedIds, setSavedIds] = useState<string[]>(() => getSavedTracks().map((t) => t.id));
  const [showQueue, setShowQueue] = useState(false);
  const [coverBroken, setCoverBroken] = useState(false);

  if (!currentTrack) return null;

  const isSaved = savedIds.includes(currentTrack.id);
  const isBio = bioSongId === currentTrack.id;
  const safeDuration = Math.max(1, durationSec || currentTrack.durationSec || 30);
  const pct = Math.min(100, Math.max(0, (progressSec / safeDuration) * 100));

  const handleToggleSave = () => {
    const next = toggleSavedTrack(toBioMusicTrack(currentTrack));
    setSavedIds(next.map((t) => t.id));
  };

  return (
    <>
      {/* Persistent Mobile Mini-Player (desktop uses SidebarMusicDock so chat/content stay 100% clear) */}
      {!hideMiniBar && !nowPlayingOpen && (
        <div
          className={`fixed left-1/2 z-35 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 transition-all duration-200 md:hidden ${
            dockTopOnMobile
              ? 'top-[calc(3.85rem+env(safe-area-inset-top))]'
              : hasNavVisible
                ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))]'
                : 'bottom-[calc(1.75rem+env(safe-area-inset-bottom))]'
          }`}
        >
          <div className="liquid-glass overflow-hidden rounded-2xl shadow-xl">
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <button
                type="button"
                onClick={() => onSetNowPlayingOpen(true)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                {currentTrack.cover && !coverBroken ? (
                  <img
                    src={currentTrack.cover}
                    alt={currentTrack.title}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverBroken(true)}
                    className="h-10 w-10 shrink-0 rounded-xl object-cover hairline"
                  />
                ) : (
                  <img
                    src={MUSIC_APP_ICON}
                    alt={currentTrack.title}
                    className="h-10 w-10 shrink-0 rounded-xl object-cover hairline"
                  />
                )}

                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-text">{currentTrack.title}</div>
                  <div className="truncate text-[10px] text-text-3">
                    {currentTrack.artist} · {currentTrack.isFullStream ? 'Completa' : '30s'}
                  </div>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Faixa anterior"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text"
                >
                  <SkipBack size={14} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlayPause}
                  aria-label={isPlaying ? 'Pausar música' : 'Tocar música'}
                  className="liquid-glass-accent flex h-9 w-9 items-center justify-center rounded-full text-[#FFFFFF]"
                >
                  {isPlaying ? (
                    <Pause size={15} strokeWidth={1.7} />
                  ) : (
                    <Play size={15} strokeWidth={1.7} className="translate-x-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Próxima faixa"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-text-2 hover:bg-surface-2 hover:text-text"
                >
                  <SkipForward size={14} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={onCloseMiniPlayer}
                  aria-label="Fechar player"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-text-3 hover:text-text"
                >
                  <X size={13} strokeWidth={1.5} />
                </button>
              </div>
            </div>

            <div className="h-0.5 w-full bg-hairline">
              <div
                className="h-full bg-accent transition-[width] duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Now Playing Sheet */}
      {nowPlayingOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reprodutor de música"
          className="fixed inset-0 z-[90] flex flex-col bg-bg/96 text-text backdrop-blur-2xl"
        >
          <header className="flex items-center justify-between px-4 pb-2 pt-[calc(0.85rem+env(safe-area-inset-top))]">
            <button
              type="button"
              onClick={() => onSetNowPlayingOpen(false)}
              aria-label="Minimizar player"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-text hairline"
            >
              <ChevronDown size={20} strokeWidth={1.5} />
            </button>

            <div className="text-center">
              <div className="text-[11px] font-semibold tracking-wide text-text-3">
                Tocando agora no SYNQ
              </div>
              <div className="text-xs font-bold text-text">
                {currentTrack.versionTag} · {currentTrack.source === 'audius' ? 'Audius' : currentTrack.source === 'deezer' ? 'Deezer' : 'Apple Music'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowQueue((v) => !v)}
              aria-label="Alternar fila de reprodução"
              className={`flex h-10 w-10 items-center justify-center rounded-full hairline transition ${
                showQueue ? 'bg-cta text-cta-text' : 'bg-surface-2 text-text'
              }`}
            >
              <ListMusic size={18} strokeWidth={1.5} />
            </button>
          </header>

          {!showQueue ? (
            <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-between px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4">
              {/* Artwork */}
              <div className="flex flex-1 items-center justify-center">
                <div className="relative aspect-square w-full max-w-[300px] overflow-hidden rounded-3xl bg-surface-2 shadow-2xl hairline">
                  {currentTrack.cover && !coverBroken ? (
                    <img
                      src={currentTrack.cover}
                      alt={currentTrack.title}
                      referrerPolicy="no-referrer"
                      onError={() => setCoverBroken(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <img
                      src={MUSIC_APP_ICON}
                      alt={currentTrack.title}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
              </div>

              {/* Track Info & Scrubber */}
              <div className="space-y-5 pt-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-xl font-bold text-text">{currentTrack.title}</h2>
                    <p className="mt-0.5 truncate text-sm text-text-2">
                      {currentTrack.artist}
                      {currentTrack.album ? ` · ${currentTrack.album}` : ''}
                    </p>
                    <p className="mt-1 text-[11px] text-text-3">
                      {currentTrack.isFullStream ? 'Áudio completo em streaming' : 'Prévia oficial de 30 segundos'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleSave}
                    aria-label={isSaved ? 'Remover dos salvos' : 'Salvar música'}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 hairline transition ${
                      isSaved ? 'text-accent' : 'text-text-2'
                    }`}
                  >
                    <AnimatedIcon icon={Bookmark} variant="pulse" active={isSaved} size={18} />
                  </button>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <input
                    type="range"
                    min={0}
                    max={safeDuration}
                    step={0.5}
                    value={Math.min(progressSec, safeDuration)}
                    onChange={(e) => onSeek(Number(e.target.value))}
                    aria-label="Progresso da faixa"
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-surface-2 accent-[#2C647E]"
                  />
                  <div className="flex items-center justify-between text-[11px] text-text-3 tabular-nums">
                    <span>{formatDuration(progressSec)}</span>
                    <span>{formatDuration(safeDuration)}</span>
                  </div>
                </div>

                {/* Transport Controls */}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label="Modo aleatório"
                    className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
                      shuffle ? 'text-accent bg-accent/12' : 'text-text-3 hover:text-text'
                    }`}
                  >
                    <Shuffle size={18} strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    onClick={onPrev}
                    aria-label="Música anterior"
                    className="liquid-glass-btn flex h-12 w-12 items-center justify-center rounded-full text-text"
                  >
                    <SkipBack size={20} strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    onClick={onTogglePlayPause}
                    aria-label={isPlaying ? 'Pausar' : 'Tocar'}
                    className="liquid-glass-accent flex h-16 w-16 items-center justify-center rounded-full text-[#FFFFFF] shadow-xl"
                  >
                    {isPlaying ? (
                      <Pause size={26} strokeWidth={1.6} />
                    ) : (
                      <Play size={26} strokeWidth={1.6} className="translate-x-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onNext}
                    aria-label="Próxima música"
                    className="liquid-glass-btn flex h-12 w-12 items-center justify-center rounded-full text-text"
                  >
                    <SkipForward size={20} strokeWidth={1.5} />
                  </button>

                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    aria-label="Repetir"
                    className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
                      repeatMode !== 'off' ? 'text-accent bg-accent/12' : 'text-text-3 hover:text-text'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 size={18} strokeWidth={1.5} />
                    ) : (
                      <Repeat size={18} strokeWidth={1.5} />
                    )}
                  </button>
                </div>

                {/* Bottom Actions */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onSetBioSong(toBioMusicTrack(currentTrack))}
                    className={`liquid-glass-btn flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold ${
                      isBio ? 'text-up' : 'text-text'
                    }`}
                  >
                    {isBio ? <Check size={14} strokeWidth={1.6} /> : <Radio size={14} strokeWidth={1.5} />}
                    <span>{isBio ? 'Na sua Bio' : 'Usar na Bio'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={muted ? 'Ativar som' : 'Silenciar'}
                    className="liquid-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-text-2"
                  >
                    {muted ? <VolumeX size={16} strokeWidth={1.5} /> : <Volume2 size={16} strokeWidth={1.5} />}
                  </button>

                  {(() => {
                    const safeUrl = sanitizeExternalUrl(currentTrack.externalUrl || '');
                    return safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="liquid-glass-btn flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-text"
                      >
                        <ExternalLink size={13} strokeWidth={1.5} />
                        <span>Original</span>
                      </a>
                    ) : null;
                  })()}
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-md flex-1 flex-col overflow-hidden px-4 pb-6 pt-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-text">Fila de Reprodução ({queue.length})</h3>
                <button
                  type="button"
                  onClick={() => setShowQueue(false)}
                  className="text-xs font-semibold text-accent"
                >
                  Voltar ao Player
                </button>
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto">
                {queue.map((item, idx) => {
                  const active = item.id === currentTrack.id;
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        onSelectFromQueue(item);
                        setShowQueue(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition ${
                        active ? 'bg-accent/15 hairline' : 'bg-surface-1 hover:bg-surface-2 hairline'
                      }`}
                    >
                      <span className="w-5 text-center text-[11px] font-semibold text-text-3 tabular-nums">
                        {idx + 1}
                      </span>
                      {item.cover ? (
                        <img
                          src={item.cover}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-accent">
                          <Music size={15} strokeWidth={1.5} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-xs font-semibold ${active ? 'text-accent' : 'text-text'}`}>
                          {item.title}
                        </div>
                        <div className="truncate text-[11px] text-text-3">{item.artist}</div>
                      </div>
                      <span className="text-[11px] text-text-3 tabular-nums">
                        {formatDuration(item.durationSec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
