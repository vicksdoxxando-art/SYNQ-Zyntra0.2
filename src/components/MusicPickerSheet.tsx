import { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Music, Pause, Play, RefreshCw, Search, X } from 'lucide-react';
import {
  getSavedTracks,
  toggleSavedTrack,
  type MusicTrack,
} from '@/store';
import { Sheet } from '@/components/Sheet';

interface MusicPickerSheetProps {
  open: boolean;
  onClose: () => void;
  onSelect: (track: MusicTrack) => void;
  title?: string;
}

interface ItunesResult {
  trackId: number;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackExplicitness?: string;
}

const WAVE_BARS = [
  32, 58, 44, 76, 88, 62, 48, 92, 70, 54, 80, 96, 60, 42, 74, 86, 66, 50, 82, 68, 44, 78, 90, 56,
  38, 72, 84, 64, 46, 70,
];

async function searchItunesCatalog(term: string, limit = 18): Promise<MusicTrack[]> {
  const res = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&country=BR&limit=${limit}`
  );
  if (!res.ok) throw new Error('Falha ao buscar catálogo de músicas.');
  const data = (await res.json()) as { results?: ItunesResult[] };
  return (data.results ?? [])
    .filter((r) => Boolean(r.trackName && r.artistName && r.previewUrl))
    .map((r) => ({
      id: `itunes-${r.trackId}`,
      title: r.trackName || 'Faixa Desconhecida',
      artist: r.artistName || 'Artista Desconhecido',
      cover: (r.artworkUrl100 || '').replace('100x100bb', '300x300bb'),
      explicit: r.trackExplicitness === 'explicit',
      previewUrl: r.previewUrl,
      durationSec: 30,
    }));
}

export function MusicPickerSheet({
  open,
  onClose,
  onSelect,
  title = 'Pesquisar músicas',
}: MusicPickerSheetProps) {
  const [tab, setTab] = useState<'for_you' | 'trending' | 'saved'>('for_you');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [remoteTracks, setRemoteTracks] = useState<MusicTrack[]>([]);
  const [catalogTracks, setCatalogTracks] = useState<MusicTrack[]>([]);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [savedTracks, setSavedTracks] = useState<MusicTrack[]>(() => getSavedTracks());
  const [selectedTrack, setSelectedTrack] = useState<MusicTrack | null>(null);
  const [clipDuration, setClipDuration] = useState<15 | 30>(15);
  const [startSec, setStartSec] = useState(0);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    if (!open) {
      stopPreview();
      setSelectedTrack(null);
    } else {
      setSavedTracks(getSavedTracks());
    }
    return () => stopPreview();
  }, [open]);

  // Live catalog fetch for For You / Trending tabs
  useEffect(() => {
    if (!open || query.trim() || tab === 'saved') return;
    let cancelled = false;
    setLoading(true);
    setFetchError(false);

    const term = tab === 'trending' ? 'top brasil hits 2025' : 'brazilian pop funk trap hits';
    void searchItunesCatalog(term, 18)
      .then((tracks) => {
        if (!cancelled) setCatalogTracks(tracks);
      })
      .catch(() => {
        if (!cancelled) {
          setCatalogTracks([]);
          setFetchError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, tab, query, reloadNonce]);

  // Live iTunes Search API fetch when query changes
  useEffect(() => {
    const q = query.trim();
    if (!open || !q) {
      setRemoteTracks([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setFetchError(false);
    const timer = window.setTimeout(async () => {
      try {
        const mapped = await searchItunesCatalog(q, 18);
        if (!cancelled) setRemoteTracks(mapped);
      } catch {
        if (!cancelled) {
          setRemoteTracks([]);
          setFetchError(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const playPreview = (track: MusicTrack, snippetStart = 0) => {
    if (playingId === track.id) {
      stopPreview();
      return;
    }
    stopPreview();
    if (!track.previewUrl) return;

    setPlayingId(track.id);
    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
    audioRef.current.src = track.previewUrl;
    audioRef.current.currentTime = snippetStart;
    audioRef.current.onended = () => setPlayingId(null);
    void audioRef.current.play().catch(() => {
      setPlayingId(null);
    });
  };

  const handleToggleSave = (track: MusicTrack) => {
    setSavedTracks(toggleSavedTrack(track));
  };

  const listToDisplay: MusicTrack[] = query.trim()
    ? remoteTracks
    : tab === 'saved'
      ? savedTracks
      : catalogTracks;

  const maxStart = clipDuration === 30 ? 0 : 15;

  const confirmSnippet = () => {
    if (!selectedTrack) return;
    stopPreview();
    onSelect({
      ...selectedTrack,
      startSec: Math.min(startSec, maxStart),
      durationSec: clipDuration,
    });
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title={title} maxHeight="90vh" zIndexClass="z-[90]">
      <div className="flex flex-col" style={{ minHeight: '62vh' }}>
        {/* Search Bar */}
        <div className="px-4 pt-3 pb-2">
          <div className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5 hairline">
            <Search size={15} className="shrink-0 text-text-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Pesquisar músicas, artistas…"
              className="w-full bg-transparent text-sm text-white outline-none placeholder:text-text-3"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
                className="text-text-3 hover:text-white"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Tabs: Para você | Em alta | Salvas */}
        {!query.trim() && (
          <div className="grid grid-cols-3 px-4 pb-2 hairline-b">
            {(
              [
                { key: 'for_you', label: 'Para você' },
                { key: 'trending', label: 'Em alta' },
                { key: 'saved', label: `Salvas (${savedTracks.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`py-2 text-xs font-semibold transition ${
                  tab === t.key
                    ? 'border-b-2 border-white text-white'
                    : 'text-text-3 hover:text-text-2'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* Track List */}
        <div className="thin-scroll flex-1 overflow-y-auto px-4 py-2" style={{ maxHeight: '44vh' }}>
          {loading ? (
            <p className="py-10 text-center text-xs text-text-2">Buscando faixas reais…</p>
          ) : fetchError ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-12 text-center">
              <Music size={22} strokeWidth={1.4} className="text-[#526B7E]" />
              <p className="text-xs text-text-3">Não foi possível carregar o catálogo agora.</p>
              <button
                type="button"
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3.5 py-1.5 text-xs font-medium text-white hairline hover:bg-surface-3"
              >
                <RefreshCw size={12} strokeWidth={1.5} />
                Tentar novamente
              </button>
            </div>
          ) : listToDisplay.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <Music size={22} strokeWidth={1.4} className="text-[#526B7E]" />
              <p className="text-xs text-text-3">
                {tab === 'saved' && !query.trim()
                  ? 'Nenhuma música salva ainda. Toque no ícone de salvar em qualquer faixa.'
                  : 'Nenhuma faixa encontrada para esta busca.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {listToDisplay.map((track) => {
                const isSaved = savedTracks.some((s) => s.id === track.id);
                const isPlaying = playingId === track.id;
                const isSelected = selectedTrack?.id === track.id;

                return (
                  <div
                    key={track.id}
                    className={`flex items-center justify-between gap-3 py-2.5 transition ${
                      isSelected ? 'bg-white/[0.04] -mx-2 px-2 rounded-xl' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTrack(track);
                        setStartSec(0);
                        playPreview(track, 0);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-surface-2 hairline">
                        {track.cover ? (
                          <img
                            src={track.cover}
                            alt={track.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-text-3">
                            <Music size={18} strokeWidth={1.5} />
                          </div>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
                          {isPlaying ? <Pause size={14} /> : <Play size={14} fill="currentColor" />}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-white">
                            {track.title}
                          </span>
                          {track.explicit && (
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] bg-white/20 text-[9px] font-bold text-white">
                              E
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-text-2">{track.artist}</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleSave(track)}
                      aria-label={isSaved ? 'Remover de Salvas' : 'Salvar faixa'}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                        isSaved ? 'text-up' : 'text-text-3 hover:text-white'
                      }`}
                    >
                      <Bookmark size={16} fill={isSaved ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom 15s-30s Clip Scrubber Bar */}
        {selectedTrack && (
          <div className="space-y-3 bg-surface-2 p-4 hairline-t">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  {selectedTrack.title}
                </div>
                <div className="truncate text-[11px] text-text-2">
                  {selectedTrack.artist} · {startSec}s – {startSec + clipDuration}s
                </div>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-surface-3 p-1 hairline">
                {([15, 30] as const).map((dur) => (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => {
                      setClipDuration(dur);
                      if (dur === 30) setStartSec(0);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      clipDuration === dur ? 'bg-white text-black' : 'text-text-2 hover:text-white'
                    }`}
                  >
                    {dur}s
                  </button>
                ))}
              </div>
            </div>

            {/* Waveform Scrubber */}
            <div className="relative flex h-12 items-center gap-[3px] rounded-xl bg-surface-1 px-3 hairline">
              {WAVE_BARS.map((h, i) => {
                const secPos = i;
                const inWindow = secPos >= startSec && secPos < startSec + clipDuration;
                return (
                  <div
                    key={i}
                    className={`flex-1 rounded-full transition-colors ${
                      inWindow ? 'bg-up' : 'bg-white/20'
                    }`}
                    style={{ height: `${Math.max(18, h * 0.36)}px` }}
                  />
                );
              })}
              <input
                type="range"
                min={0}
                max={maxStart}
                step={1}
                value={Math.min(startSec, maxStart)}
                disabled={maxStart === 0}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setStartSec(val);
                  if (audioRef.current && selectedTrack.previewUrl) {
                    audioRef.current.currentTime = val;
                  }
                }}
                aria-label="Segundo inicial do trecho"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </div>

            <button
              type="button"
              onClick={confirmSnippet}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-white py-2.5 text-sm font-semibold text-black"
            >
              <Check size={16} />
              Confirmar ({clipDuration}s)
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
