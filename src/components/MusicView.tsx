import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  Globe,
  Heart,
  ListMusic,
  ListPlus,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  getSavedTracks,
  toggleSavedTrack,
  type AuthUser,
  type MusicTrack,
} from '@/store';
import {
  MUSIC_COUNTRIES,
  MUSIC_GENRES,
  createMusicPlaylist,
  deleteMusicPlaylist,
  fetchMusicDiscovery,
  formatDuration,
  fromSavedTrack,
  getMusicPlaylists,
  getRecentPlayedTracks,
  searchMusicCatalog,
  toBioMusicTrack,
  toggleTrackInPlaylist,
} from '@/services/musicCatalog';
import type { CatalogTrack, MusicPlaylist, MusicSection } from '@/types/music';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { GlassNavIcon } from '@/components/GlassNavIcon';
import { Sheet } from '@/components/Sheet';
import { sanitizeExternalUrl } from '@/utils/format';

const MUSIC_APP_ICON = '/assets/aistudio/The_Soundwaves_of_Music_-_News_-_LogoLounge_9d7b7b12.jfif';

interface MusicViewProps {
  user: AuthUser;
  currentTrack: CatalogTrack | null;
  isPlaying: boolean;
  queue: CatalogTrack[];
  recentTracks: CatalogTrack[];
  onPlayTrack: (track: CatalogTrack, queueList?: CatalogTrack[]) => void;
  onTogglePlayPause: () => void;
  onAddToQueue: (track: CatalogTrack) => void;
  onSetBioSong: (track: MusicTrack) => void;
  onOpenNowPlaying: () => void;
}

const SECTION_TABS: Array<{ id: MusicSection; label: string }> = [
  { id: 'for_you', label: 'Tudo' },
  { id: 'top_global', label: 'Top Global' },
  { id: 'releases', label: 'Lançamentos' },
  { id: 'remixes', label: 'Remixes & Edits' },
  { id: 'covers', label: 'Covers & Versões' },
  { id: 'brazil', label: 'Brasil' },
  { id: 'world', label: 'Mundo' },
  { id: 'library', label: 'Biblioteca' },
];

const QUICK_MIXES: Array<{
  id: string;
  title: string;
  subtitle: string;
  section: MusicSection;
  country?: string;
  isLikedShortcut?: boolean;
}> = [
  { id: 'mix-liked', title: 'Músicas curtidas', subtitle: 'Sua coleção salva', section: 'library', isLikedShortcut: true },
  { id: 'mix-releases', title: 'Lançamentos 2026', subtitle: 'Novidades do mundo', section: 'releases' },
  { id: 'mix-remixes', title: 'Remixes & Sped Up', subtitle: 'Bootlegs e Edits', section: 'remixes' },
  { id: 'mix-covers', title: 'Covers & Versões', subtitle: 'Acústicos e Cópias', section: 'covers' },
  { id: 'mix-br', title: 'Top Hits Brasil', subtitle: 'Funk, Trap e Sertanejo', section: 'brazil', country: 'BR' },
  { id: 'mix-world', title: 'Top Mundo', subtitle: 'Paradas Globais', section: 'top_global', country: 'GLOBAL' },
];

function TrackCover({
  src,
  title,
  size = 48,
  roundedClass = 'rounded-xl',
}: {
  src: string;
  title: string;
  size?: number;
  roundedClass?: string;
}) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <img
        src={MUSIC_APP_ICON}
        alt={title}
        style={{ width: size, height: size }}
        className={`shrink-0 ${roundedClass} bg-[#06090F] object-cover hairline`}
      />
    );
  }
  return (
    <img
      src={src}
      alt={title}
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      style={{ width: size, height: size }}
      className={`shrink-0 ${roundedClass} bg-surface-2 object-cover hairline`}
    />
  );
}

function ShelfCoverCard({
  track,
  queueList,
  active,
  isPlaying,
  onPlayTrack,
  onTogglePlayPause,
}: {
  track: CatalogTrack;
  queueList: CatalogTrack[];
  active: boolean;
  isPlaying: boolean;
  onPlayTrack: (track: CatalogTrack, list: CatalogTrack[]) => void;
  onTogglePlayPause: () => void;
}) {
  const [broken, setBroken] = useState(false);

  return (
    <div className="group w-36 shrink-0 sm:w-40">
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-surface-2 shadow-sm hairline transition duration-200 group-hover:shadow-md">
        <button
          type="button"
          onClick={() => (active ? onTogglePlayPause() : onPlayTrack(track, queueList))}
          aria-label={active && isPlaying ? `Pausar ${track.title}` : `Tocar ${track.title}`}
          className="block h-full w-full text-left"
        >
          <img
            src={!broken && track.cover ? track.cover : MUSIC_APP_ICON}
            alt={track.title}
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-60 transition group-hover:opacity-80" />
        </button>

        <button
          type="button"
          onClick={() => (active ? onTogglePlayPause() : onPlayTrack(track, queueList))}
          aria-label={active && isPlaying ? `Pausar ${track.title}` : `Tocar ${track.title}`}
          className={`liquid-glass-accent absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full text-[#FFFFFF] shadow-lg transition ${
            active
              ? 'opacity-100 scale-100'
              : 'opacity-95 sm:opacity-0 sm:translate-y-1 sm:group-hover:opacity-100 sm:group-hover:translate-y-0'
          }`}
        >
          {active && isPlaying ? (
            <Pause size={16} strokeWidth={1.7} />
          ) : (
            <Play size={16} strokeWidth={1.7} className="translate-x-0.5" />
          )}
        </button>
      </div>

      <button
        type="button"
        onClick={() => (active ? onTogglePlayPause() : onPlayTrack(track, queueList))}
        className="mt-2 block w-full text-left"
      >
        <div className={`truncate text-xs font-bold ${active ? 'text-accent' : 'text-text'}`}>
          {track.title}
        </div>
        <div className="mt-0.5 truncate text-[11px] text-text-3">
          {track.artist}
          {track.versionTag !== 'Original' ? ` · ${track.versionTag}` : ''}
        </div>
      </button>
    </div>
  );
}

export function MusicView({
  user,
  currentTrack,
  isPlaying,
  queue,
  recentTracks,
  onPlayTrack,
  onTogglePlayPause,
  onAddToQueue,
  onSetBioSong,
  onOpenNowPlaying,
}: MusicViewProps) {
  const [section, setSection] = useState<MusicSection>('for_you');
  const [country, setCountry] = useState<string>('GLOBAL');
  const [genre, setGenre] = useState<string>('Todos');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<'all' | 'remixes' | 'covers' | 'releases'>('all');

  const [tracks, setTracks] = useState<CatalogTrack[]>([]);
  const [releasesShelf, setReleasesShelf] = useState<CatalogTrack[]>([]);
  const [remixesShelf, setRemixesShelf] = useState<CatalogTrack[]>([]);
  const [coversShelf, setCoversShelf] = useState<CatalogTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sources, setSources] = useState<string[]>([]);

  const [savedTracks, setSavedTracks] = useState<MusicTrack[]>(() => getSavedTracks());
  const [playlists, setPlaylists] = useState<MusicPlaylist[]>(() => getMusicPlaylists());
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [playlistModalTrack, setPlaylistModalTrack] = useState<CatalogTrack | null>(null);
  const [quickNewPlaylistName, setQuickNewPlaylistName] = useState('');
  const [bioToastTrackId, setBioToastTrackId] = useState<string | null>(null);
  const [queueToastTrackId, setQueueToastTrackId] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<'saved' | 'playlists' | 'recent' | 'queue'>('saved');

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 340);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const loadFeed = async (forceRefresh = false) => {
    if (section === 'library' && !debouncedQuery) return;
    setLoading(true);
    setErrorMsg('');
    try {
      if (debouncedQuery) {
        const res = await searchMusicCatalog({
          query: debouncedQuery,
          category: searchCategory,
          country: country === 'GLOBAL' ? 'BR' : country,
        });
        setTracks(res.tracks);
        setSources(res.sources);
        if (res.tracks.length === 0) {
          setErrorMsg('Nenhuma faixa encontrada para essa busca. Tente outro termo, artista ou versão.');
        }
      } else {
        const res = await fetchMusicDiscovery({
          section: forceRefresh ? section : section,
          country,
          genre,
        });
        setTracks(res.tracks);
        setSources(res.sources);
        if (res.tracks.length === 0) {
          setErrorMsg('Não foi possível carregar faixas agora. Toque em atualizar.');
        }
      }
    } catch {
      setErrorMsg('Falha de conexão com o catálogo musical.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, country, genre, debouncedQuery, searchCategory]);

  // Background fetch for Spotify-style horizontal shelves on Home
  useEffect(() => {
    if (section !== 'for_you' || debouncedQuery || genre !== 'Todos') return;
    let cancelled = false;
    const loadShelves = async () => {
      try {
        const [rel, rem, cov] = await Promise.all([
          releasesShelf.length > 0
            ? Promise.resolve(null)
            : fetchMusicDiscovery({ section: 'releases', country }),
          remixesShelf.length > 0
            ? Promise.resolve(null)
            : fetchMusicDiscovery({ section: 'remixes', country }),
          coversShelf.length > 0
            ? Promise.resolve(null)
            : fetchMusicDiscovery({ section: 'covers', country }),
        ]);
        if (cancelled) return;
        if (rel?.tracks?.length) setReleasesShelf(rel.tracks);
        if (rem?.tracks?.length) setRemixesShelf(rem.tracks);
        if (cov?.tracks?.length) setCoversShelf(cov.tracks);
      } catch {
        // Fallback derives cleanly from main feed
      }
    };
    void loadShelves();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, country, genre, debouncedQuery]);

  const savedSet = useMemo(() => new Set(savedTracks.map((s) => s.id)), [savedTracks]);

  const handleToggleSave = (track: CatalogTrack) => {
    const next = toggleSavedTrack(toBioMusicTrack(track));
    setSavedTracks(next);
  };

  const handleUseInBio = (track: CatalogTrack) => {
    onSetBioSong(toBioMusicTrack(track));
    setBioToastTrackId(track.id);
    window.setTimeout(() => setBioToastTrackId((prev) => (prev === track.id ? null : prev)), 1800);
  };

  const handleQueueTrack = (track: CatalogTrack) => {
    onAddToQueue(track);
    setQueueToastTrackId(track.id);
    window.setTimeout(() => setQueueToastTrackId((prev) => (prev === track.id ? null : prev)), 1500);
  };

  const handleShufflePlay = (list: CatalogTrack[]) => {
    if (list.length === 0) return;
    const shuffled = [...list].sort(() => Math.random() - 0.5);
    onPlayTrack(shuffled[0], shuffled);
  };

  const savedCatalogTracks = useMemo(() => savedTracks.map(fromSavedTrack), [savedTracks]);
  const fallbackRecent = useMemo(
    () => (recentTracks.length > 0 ? recentTracks : getRecentPlayedTracks()),
    [recentTracks]
  );

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId]
  );

  const featuredTrack = useMemo(() => tracks[0] ?? releasesShelf[0] ?? null, [tracks, releasesShelf]);

  const effectiveReleases = useMemo(
    () => (releasesShelf.length > 0 ? releasesShelf : tracks.slice(0, 12)),
    [releasesShelf, tracks]
  );

  const effectiveRemixes = useMemo(() => {
    if (remixesShelf.length > 0) return remixesShelf;
    const filtered = tracks.filter((t) => /remix|sped|slowed|edit|bootleg/i.test(`${t.title} ${t.versionTag}`));
    return filtered.length > 0 ? filtered : tracks.slice(4, 16);
  }, [remixesShelf, tracks]);

  const effectiveCovers = useMemo(() => {
    if (coversShelf.length > 0) return coversShelf;
    const filtered = tracks.filter((t) => /cover|acoustic|acústico|version|versão/i.test(`${t.title} ${t.versionTag}`));
    return filtered.length > 0 ? filtered : tracks.slice(8, 20);
  }, [coversShelf, tracks]);

  const renderTrackRow = (track: CatalogTrack, listContext: CatalogTrack[], index: number) => {
    const active = currentTrack?.id === track.id;
    const saved = savedSet.has(track.id);
    const bioSelected = user.bioSong?.id === track.id || bioToastTrackId === track.id;
    const addedQueue = queueToastTrackId === track.id;

    return (
      <div
        key={`${track.id}-${index}`}
        className={`group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition ${
          active ? 'bg-accent/12 hairline' : 'hover:bg-surface-2/85'
        }`}
      >
        <button
          type="button"
          onClick={() => (active ? onTogglePlayPause() : onPlayTrack(track, listContext))}
          className="relative flex shrink-0 items-center justify-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          aria-label={active && isPlaying ? `Pausar ${track.title}` : `Tocar ${track.title}`}
        >
          <TrackCover src={track.cover} title={track.title} size={48} />
          <span
            className={`absolute inset-0 flex items-center justify-center rounded-xl transition ${
              active
                ? 'bg-[#132133]/55 text-[#FFFFFF]'
                : 'bg-[#132133]/40 text-[#FFFFFF] opacity-0 group-hover:opacity-100'
            }`}
          >
            {active && isPlaying ? (
              <Pause size={18} strokeWidth={1.6} />
            ) : (
              <Play size={18} strokeWidth={1.6} className="translate-x-0.5" />
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={() => (active ? onTogglePlayPause() : onPlayTrack(track, listContext))}
          className="min-w-0 flex-1 text-left"
        >
          <div className="flex items-center gap-1.5">
            <span className={`truncate text-sm font-semibold ${active ? 'text-accent' : 'text-text'}`}>
              {track.title}
            </span>
            {track.explicit && (
              <span className="shrink-0 text-[10px] font-bold text-text-3" title="Explícito">
                E
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-text-3">
            <span className="truncate font-medium text-text-2">{track.artist}</span>
            {track.versionTag !== 'Original' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="shrink-0 font-semibold text-accent">{track.versionTag}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{track.isFullStream ? 'Completa' : 'Prévia 30s'}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0 tabular-nums">{formatDuration(track.durationSec)}</span>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => handleUseInBio(track)}
            title="Usar na música da Bio"
            aria-label={`Usar ${track.title} na Bio`}
            className={`liquid-glass-pill flex h-8 w-8 items-center justify-center rounded-full transition ${
              bioSelected ? 'text-up' : 'text-text-3 hover:text-text'
            }`}
          >
            {bioSelected ? (
              <Check size={14} strokeWidth={1.6} />
            ) : (
              <AnimatedIcon icon={Radio} size={14} />
            )}
          </button>

          <button
            type="button"
            onClick={() => handleQueueTrack(track)}
            title="Adicionar à fila"
            aria-label={`Adicionar ${track.title} à fila`}
            className={`liquid-glass-pill flex h-8 w-8 items-center justify-center rounded-full transition ${
              addedQueue ? 'text-up' : 'text-text-3 hover:text-text'
            }`}
          >
            {addedQueue ? (
              <Check size={14} strokeWidth={1.6} />
            ) : (
              <AnimatedIcon icon={ListPlus} size={15} />
            )}
          </button>

          <button
            type="button"
            onClick={() => setPlaylistModalTrack(track)}
            title="Salvar em playlist"
            aria-label={`Adicionar ${track.title} a uma playlist`}
            className="liquid-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-text-3 transition hover:text-text"
          >
            <AnimatedIcon icon={Plus} size={15} />
          </button>

          <button
            type="button"
            onClick={() => handleToggleSave(track)}
            title={saved ? 'Remover dos salvos' : 'Salvar música'}
            aria-label={saved ? `Remover ${track.title} dos salvos` : `Salvar ${track.title}`}
            className={`liquid-glass-pill flex h-8 w-8 items-center justify-center rounded-full transition ${
              saved ? 'text-accent' : 'text-text-3 hover:text-text'
            }`}
          >
            <AnimatedIcon
              icon={Bookmark}
              variant="pulse"
              active={saved}
              size={14}
              className={saved ? 'text-accent' : ''}
            />
          </button>
        </div>
      </div>
    );
  };

  const showDiscoverCatalog = section !== 'library' || Boolean(debouncedQuery);
  const showSpotifyHomeShelves = section === 'for_you' && !debouncedQuery && genre === 'Todos';
  const safeCurrentExternalUrl = sanitizeExternalUrl(currentTrack?.externalUrl || '');

  return (
    <div className="min-h-dvh pb-32 md:pb-24">
      {/* Sticky Header + Search */}
      <header className="sticky top-0 z-20 border-b border-hairline bg-bg/90 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <GlassNavIcon name="music" size={40} active={isPlaying} />
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-text">Músicas</h1>
              <p className="truncate text-[11px] text-text-3">
                Mundo todo · Lançamentos, Remixes e Covers
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {currentTrack && (
              <button
                type="button"
                onClick={onOpenNowPlaying}
                className="liquid-glass-btn flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold text-text"
              >
                <img
                  src={currentTrack.cover || MUSIC_APP_ICON}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="h-4 w-4 rounded-sm object-cover"
                />
                <span className="max-w-[96px] truncate">{currentTrack.title}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadFeed(true)}
              aria-label="Atualizar catálogo musical"
              className="liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-text-2 hover:text-text"
            >
              <AnimatedIcon icon={RefreshCw} variant="spin" size={15} />
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="mt-3 flex items-center gap-2 rounded-full bg-surface-1 px-4 py-2.5 hairline focus-within:border-accent/60">
          <Search size={16} strokeWidth={1.5} className="shrink-0 text-text-3" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Buscar música, artista, remix, sped up, cover, lançamento…"
            className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-3"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Limpar busca"
              className="shrink-0 text-text-3 hover:text-text"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          )}
        </div>

        {/* Apple Liquid Glass Filter Pills (Spotify Home Style) */}
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {SECTION_TABS.map((item) => {
            const active = section === item.id && !debouncedQuery;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedQuery('');
                  setSection(item.id);
                  if (item.id === 'brazil') setCountry('BR');
                  else if (item.id === 'top_global') setCountry('GLOBAL');
                }}
                className={`whitespace-nowrap shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'liquid-glass-light shadow-sm'
                    : 'liquid-glass-pill text-text-2 hover:text-text'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Search Mode Sub-Filter when searching */}
        {debouncedQuery && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <SlidersHorizontal size={13} strokeWidth={1.5} className="shrink-0 text-text-3" />
            {(
              [
                { id: 'all', label: 'Todas as versões' },
                { id: 'remixes', label: 'Remixes / Sped Up / Slowed' },
                { id: 'covers', label: 'Covers / Cópias / Acústicos' },
                { id: 'releases', label: 'Lançamentos' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSearchCategory(opt.id)}
                className={`whitespace-nowrap shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  searchCategory === opt.id
                    ? 'liquid-glass-accent'
                    : 'liquid-glass-pill text-text-3 hover:text-text'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <div className="space-y-6 px-4 pt-4">
        {/* Region & Genre Bar */}
        {showDiscoverCatalog && (
          <div className="space-y-2">
            {(section === 'world' || debouncedQuery) && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <Globe size={14} strokeWidth={1.5} className="shrink-0 text-accent" />
                {MUSIC_COUNTRIES.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => setCountry(c.code)}
                    className={`whitespace-nowrap shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      country === c.code
                        ? 'liquid-glass-light'
                        : 'liquid-glass-pill text-text-2 hover:text-text'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}

            {!debouncedQuery && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {MUSIC_GENRES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenre(g)}
                    className={`whitespace-nowrap shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                      genre === g
                        ? 'liquid-glass-accent font-semibold'
                        : 'liquid-glass-pill text-text-3 hover:text-text'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Spotify Home Showcase Mode ('Tudo') */}
        {showSpotifyHomeShelves && (
          <>
            {/* 1. Compact 2-Column Quick Mix Cards (like Spotify Top Grid) */}
            <section aria-label="Atalhos musicais" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {QUICK_MIXES.map((mix) => {
                const isLikedCard = Boolean(mix.isLikedShortcut);
                const coverThumb = isLikedCard
                  ? savedCatalogTracks[0]?.cover || ''
                  : mix.section === 'releases'
                    ? effectiveReleases[0]?.cover || ''
                    : mix.section === 'remixes'
                      ? effectiveRemixes[0]?.cover || ''
                      : mix.section === 'covers'
                        ? effectiveCovers[0]?.cover || ''
                        : tracks[1]?.cover || '';

                return (
                  <button
                    key={mix.id}
                    type="button"
                    onClick={() => {
                      if (mix.isLikedShortcut) {
                        setLibraryTab('saved');
                        setSection('library');
                        return;
                      }
                      if (mix.country) setCountry(mix.country);
                      setGenre('Todos');
                      setSection(mix.section);
                    }}
                    className="liquid-glass group flex items-center gap-2.5 overflow-hidden rounded-2xl p-2 text-left transition hover:brightness-[1.03] active:scale-[0.98]"
                  >
                    {isLikedCard ? (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2C647E] via-[#469EB0] to-[#A7DCE3] text-[#FFFFFF] shadow-sm">
                        <Heart size={18} strokeWidth={1.6} fill="currentColor" />
                      </div>
                    ) : (
                      <TrackCover src={coverThumb} title={mix.title} size={44} roundedClass="rounded-xl" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-text">{mix.title}</div>
                      <div className="truncate text-[10px] text-text-3">{mix.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </section>

            {/* 2. Featured Streaming Showcase Hero Banner */}
            {featuredTrack && (
              <section
                aria-label="Destaque do catálogo"
                className="relative overflow-hidden rounded-3xl shadow-lg hairline"
              >
                <img
                  src={featuredTrack.cover || MUSIC_APP_ICON}
                  alt={featuredTrack.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full scale-110 object-cover blur-2xl opacity-55"
                />
                <div className="relative flex flex-col gap-4 bg-gradient-to-r from-[#132133]/92 via-[#132133]/78 to-[#132133]/48 p-4 sm:flex-row sm:items-center sm:p-5">
                  <div className="shrink-0">
                    <TrackCover
                      src={featuredTrack.cover}
                      title={featuredTrack.title}
                      size={112}
                      roundedClass="rounded-2xl"
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-[#FFFFFF]">
                    <div className="text-[11px] font-semibold tracking-wide text-[#A7DCE3]">
                      Destaque global · {featuredTrack.isFullStream ? 'Faixa completa' : 'Prévia 30s'}
                    </div>
                    <h2 className="mt-1 truncate text-lg font-bold tracking-tight sm:text-xl">
                      {featuredTrack.title}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-white/80">
                      {featuredTrack.artist}
                      {featuredTrack.album ? ` · ${featuredTrack.album}` : ''}
                    </p>
                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          currentTrack?.id === featuredTrack.id
                            ? onTogglePlayPause()
                            : onPlayTrack(featuredTrack, tracks)
                        }
                        className="liquid-glass-accent flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-bold text-[#FFFFFF]"
                      >
                        {currentTrack?.id === featuredTrack.id && isPlaying ? (
                          <>
                            <Pause size={14} strokeWidth={1.7} />
                            <span>Pausar</span>
                          </>
                        ) : (
                          <>
                            <Play size={14} strokeWidth={1.7} className="translate-x-0.5" />
                            <span>Ouvir agora</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQueueTrack(featuredTrack)}
                        className="liquid-glass-btn flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                      >
                        <ListPlus size={14} strokeWidth={1.5} />
                        <span>+ Fila</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 3. Horizontal Shelf: Novos lançamentos para você */}
            {effectiveReleases.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-text-3">Músicas novinhas em folha lançadas agora</p>
                    <h2 className="text-base font-bold tracking-tight text-text">
                      Novos lançamentos para você
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('releases')}
                    className="liquid-glass-pill shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold text-text-2 hover:text-text"
                  >
                    Mostrar tudo
                  </button>
                </div>
                <div className="no-scrollbar flex gap-3.5 overflow-x-auto pb-1">
                  {effectiveReleases.slice(0, 12).map((trk) => (
                    <ShelfCoverCard
                      key={`rel-${trk.id}`}
                      track={trk}
                      queueList={effectiveReleases}
                      active={currentTrack?.id === trk.id}
                      isPlaying={isPlaying}
                      onPlayTrack={onPlayTrack}
                      onTogglePlayPause={onTogglePlayPause}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 4. Horizontal Shelf: Remixes, Sped Up & Bootlegs */}
            {effectiveRemixes.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-text-3">Edits virais, slowed + reverb e bootlegs</p>
                    <h2 className="text-base font-bold tracking-tight text-text">
                      Remixes, Sped Up &amp; Edits
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('remixes')}
                    className="liquid-glass-pill shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold text-text-2 hover:text-text"
                  >
                    Mostrar tudo
                  </button>
                </div>
                <div className="no-scrollbar flex gap-3.5 overflow-x-auto pb-1">
                  {effectiveRemixes.slice(0, 12).map((trk) => (
                    <ShelfCoverCard
                      key={`rem-${trk.id}`}
                      track={trk}
                      queueList={effectiveRemixes}
                      active={currentTrack?.id === trk.id}
                      isPlaying={isPlaying}
                      onPlayTrack={onPlayTrack}
                      onTogglePlayPause={onTogglePlayPause}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 5. Horizontal Shelf: Covers, Cópias & Versões */}
            {effectiveCovers.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-text-3">Acústicos, versões alternativas e tributos</p>
                    <h2 className="text-base font-bold tracking-tight text-text">
                      Covers, Cópias &amp; Versões
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('covers')}
                    className="liquid-glass-pill shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold text-text-2 hover:text-text"
                  >
                    Mostrar tudo
                  </button>
                </div>
                <div className="no-scrollbar flex gap-3.5 overflow-x-auto pb-1">
                  {effectiveCovers.slice(0, 12).map((trk) => (
                    <ShelfCoverCard
                      key={`cov-${trk.id}`}
                      track={trk}
                      queueList={effectiveCovers}
                      active={currentTrack?.id === trk.id}
                      isPlaying={isPlaying}
                      onPlayTrack={onPlayTrack}
                      onTogglePlayPause={onTogglePlayPause}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* 6. Recent Activity Shelf (if available) */}
            {fallbackRecent.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-text-3">Retome de onde parou</p>
                    <h2 className="text-base font-bold tracking-tight text-text">
                      Inspirado na sua atividade recente
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryTab('recent');
                      setSection('library');
                    }}
                    className="liquid-glass-pill shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold text-text-2 hover:text-text"
                  >
                    Mostrar tudo
                  </button>
                </div>
                <div className="no-scrollbar flex gap-3.5 overflow-x-auto pb-1">
                  {fallbackRecent.slice(0, 10).map((trk) => (
                    <ShelfCoverCard
                      key={`rec-${trk.id}`}
                      track={trk}
                      queueList={fallbackRecent}
                      active={currentTrack?.id === trk.id}
                      isPlaying={isPlaying}
                      onPlayTrack={onPlayTrack}
                      onTogglePlayPause={onTogglePlayPause}
                    />
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* Main Discover / Search Track List */}
        {showDiscoverCatalog && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-text">
                  {debouncedQuery
                    ? `Resultados para "${debouncedQuery}"`
                    : genre !== 'Todos'
                      ? `${genre} pelo Mundo`
                      : showSpotifyHomeShelves
                        ? 'Explorar Todas as Faixas'
                        : SECTION_TABS.find((s) => s.id === section)?.label || 'Músicas'}
                </h2>
                <p className="text-[11px] text-text-3">
                  {tracks.length > 0
                    ? `${tracks.length} faixas · ${sources.map((s) => (s === 'audius' ? 'Audius (Completas)' : s === 'deezer' ? 'Deezer' : 'Apple/iTunes')).join(' · ')}`
                    : 'Consultando catálogos globais…'}
                </p>
              </div>

              {tracks.length > 0 && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleShufflePlay(tracks)}
                    className="liquid-glass-btn flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold text-text"
                  >
                    <AnimatedIcon icon={Shuffle} size={13} />
                    <span>Aleatório</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(tracks[0], tracks)}
                    className="liquid-glass-accent flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[11px] font-bold text-[#FFFFFF]"
                  >
                    <Play size={13} strokeWidth={1.6} />
                    <span>Tocar tudo</span>
                  </button>
                </div>
              )}
            </div>

            {loading ? (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-3 rounded-2xl bg-surface-1/70 p-2.5 animate-pulse hairline"
                  >
                    <div className="h-12 w-12 rounded-xl bg-surface-2" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-2/3 rounded bg-surface-2" />
                      <div className="h-3 w-1/2 rounded bg-surface-2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : errorMsg && tracks.length === 0 ? (
              <div className="vk-card p-6 text-center">
                <Music size={28} strokeWidth={1.4} className="mx-auto text-text-3" />
                <p className="mt-2 text-xs text-text-2">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => void loadFeed(true)}
                  className="liquid-glass-btn mt-3 min-h-[40px] rounded-full px-4 text-xs font-semibold"
                >
                  Tentar novamente
                </button>
              </div>
            ) : (
              <div className="vk-card divide-y divide-hairline/50 p-1.5">
                {tracks.map((track, idx) => renderTrackRow(track, tracks, idx))}
              </div>
            )}
          </section>
        )}

        {/* User Library Section */}
        {section === 'library' && !debouncedQuery && (
          <section className="space-y-4">
            <div className="liquid-glass grid grid-cols-4 gap-1 rounded-full p-1">
              {(
                [
                  { id: 'saved', label: `Salvas (${savedCatalogTracks.length})` },
                  { id: 'playlists', label: `Playlists (${playlists.length})` },
                  { id: 'recent', label: `Recentes (${fallbackRecent.length})` },
                  { id: 'queue', label: `Fila (${queue.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setLibraryTab(t.id);
                    if (t.id !== 'playlists') setSelectedPlaylistId(null);
                  }}
                  className={`min-h-[38px] rounded-full px-2 text-[11px] font-semibold transition truncate ${
                    libraryTab === t.id ? 'liquid-glass-light shadow-sm' : 'text-text-2 hover:text-text'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {libraryTab === 'saved' && (
              <div className="space-y-2">
                {savedCatalogTracks.length === 0 ? (
                  <div className="vk-card p-6 text-center">
                    <Bookmark size={28} strokeWidth={1.4} className="mx-auto text-text-3" />
                    <p className="mt-2 text-xs text-text-2">
                      Suas músicas salvas aparecerão aqui. Toque no marcador em qualquer faixa para salvar.
                    </p>
                  </div>
                ) : (
                  <div className="vk-card p-1.5">
                    {savedCatalogTracks.map((t, i) => renderTrackRow(t, savedCatalogTracks, i))}
                  </div>
                )}
              </div>
            )}

            {libraryTab === 'playlists' && (
              <div className="space-y-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newPlaylistName.trim()) return;
                    setPlaylists(createMusicPlaylist(newPlaylistName));
                    setNewPlaylistName('');
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Nome da nova playlist…"
                    className="min-h-[42px] flex-1 rounded-full bg-surface-1 px-4 text-xs text-text outline-none hairline placeholder:text-text-3"
                  />
                  <button
                    type="submit"
                    disabled={!newPlaylistName.trim()}
                    className="liquid-glass-accent flex min-h-[42px] items-center gap-1.5 rounded-full px-4 text-xs font-bold text-[#FFFFFF] disabled:opacity-45"
                  >
                    <Plus size={14} strokeWidth={1.6} />
                    <span>Criar</span>
                  </button>
                </form>

                {selectedPlaylist ? (
                  <div className="space-y-3">
                    <div className="vk-card flex items-center justify-between p-3.5">
                      <div>
                        <h3 className="text-sm font-bold text-text">{selectedPlaylist.name}</h3>
                        <p className="text-[11px] text-text-3">
                          {selectedPlaylist.tracks.length} faixas
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {selectedPlaylist.tracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onPlayTrack(selectedPlaylist.tracks[0], selectedPlaylist.tracks)}
                            className="liquid-glass-accent flex min-h-[36px] items-center gap-1 rounded-full px-3.5 text-xs font-bold text-[#FFFFFF]"
                          >
                            <Play size={13} strokeWidth={1.6} />
                            <span>Tocar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId(null)}
                          className="liquid-glass-btn min-h-[36px] rounded-full px-3 text-xs font-semibold"
                        >
                          Voltar
                        </button>
                      </div>
                    </div>

                    {selectedPlaylist.tracks.length === 0 ? (
                      <p className="vk-card p-5 text-center text-xs text-text-3">
                        Playlist vazia. Toque em + em qualquer música para adicionar aqui.
                      </p>
                    ) : (
                      <div className="vk-card p-1.5">
                        {selectedPlaylist.tracks.map((t, i) => renderTrackRow(t, selectedPlaylist.tracks, i))}
                      </div>
                    )}
                  </div>
                ) : playlists.length === 0 ? (
                  <div className="vk-card p-6 text-center">
                    <ListMusic size={28} strokeWidth={1.4} className="mx-auto text-text-3" />
                    <p className="mt-2 text-xs text-text-2">
                      Crie playlists personalizadas para organizar seus lançamentos, remixes e covers favoritos.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {playlists.map((pl) => (
                      <div
                        key={pl.id}
                        className="vk-card flex items-center justify-between gap-3 p-3"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId(pl.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <TrackCover
                            src={pl.tracks[0]?.cover || ''}
                            title={pl.name}
                            size={44}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-text">{pl.name}</div>
                            <div className="text-[11px] text-text-3">
                              {pl.tracks.length} músicas
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-1">
                          {pl.tracks.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onPlayTrack(pl.tracks[0], pl.tracks)}
                              aria-label={`Tocar playlist ${pl.name}`}
                              className="liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-accent"
                            >
                              <Play size={16} strokeWidth={1.6} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPlaylists(deleteMusicPlaylist(pl.id))}
                            aria-label={`Excluir playlist ${pl.name}`}
                            className="liquid-glass-pill flex h-9 w-9 items-center justify-center rounded-full text-text-3 hover:text-down"
                          >
                            <Trash2 size={15} strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {libraryTab === 'recent' && (
              <div className="space-y-2">
                {fallbackRecent.length === 0 ? (
                  <div className="vk-card p-6 text-center text-xs text-text-2">
                    Nenhuma faixa reproduzida recentemente.
                  </div>
                ) : (
                  <div className="vk-card p-1.5">
                    {fallbackRecent.map((t, i) => renderTrackRow(t, fallbackRecent, i))}
                  </div>
                )}
              </div>
            )}

            {libraryTab === 'queue' && (
              <div className="space-y-2">
                {queue.length === 0 ? (
                  <div className="vk-card p-6 text-center text-xs text-text-2">
                    Sua fila de reprodução está vazia.
                  </div>
                ) : (
                  <div className="vk-card p-1.5">
                    {queue.map((t, i) => renderTrackRow(t, queue, i))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Attribution Notice */}
        {tracks.length > 0 && showDiscoverCatalog && (
          <footer className="flex items-center justify-between gap-2 pt-2 text-[11px] text-text-3">
            <span>Catálogo global indexado via Audius, Deezer &amp; Apple/iTunes</span>
            {safeCurrentExternalUrl && (
              <a
                href={safeCurrentExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
              >
                <span>Abrir faixa</span>
                <ExternalLink size={11} strokeWidth={1.5} />
              </a>
            )}
          </footer>
        )}
      </div>

      {/* Add to Playlist Modal */}
      <Sheet
        open={Boolean(playlistModalTrack)}
        onClose={() => setPlaylistModalTrack(null)}
        title="Adicionar à Playlist"
        maxHeight="70dvh"
        zIndexClass="z-[85]"
      >
        {playlistModalTrack && (
          <div className="space-y-4 p-4 pb-8">
            <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3 hairline">
              <TrackCover src={playlistModalTrack.cover} title={playlistModalTrack.title} size={44} />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-text">{playlistModalTrack.title}</div>
                <div className="truncate text-[11px] text-text-3">{playlistModalTrack.artist}</div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!quickNewPlaylistName.trim()) return;
                setPlaylists(createMusicPlaylist(quickNewPlaylistName, playlistModalTrack));
                setQuickNewPlaylistName('');
                setPlaylistModalTrack(null);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={quickNewPlaylistName}
                onChange={(e) => setQuickNewPlaylistName(e.target.value)}
                placeholder="Criar nova playlist com esta música…"
                className="min-h-[42px] flex-1 rounded-full bg-surface-2 px-4 text-xs text-text outline-none hairline placeholder:text-text-3"
              />
              <button
                type="submit"
                disabled={!quickNewPlaylistName.trim()}
                className="liquid-glass-accent min-h-[42px] rounded-full px-4 text-xs font-bold text-[#FFFFFF] disabled:opacity-45"
              >
                Criar
              </button>
            </form>

            {playlists.length > 0 && (
              <div className="space-y-1.5">
                {playlists.map((pl) => {
                  const has = pl.tracks.some((t) => t.id === playlistModalTrack.id);
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setPlaylists(toggleTrackInPlaylist(pl.id, playlistModalTrack))}
                      className="flex min-h-[46px] w-full items-center justify-between rounded-2xl bg-surface-2 px-3.5 text-left transition hover:bg-surface-3 hairline"
                    >
                      <div>
                        <div className="text-xs font-semibold text-text">{pl.name}</div>
                        <div className="text-[10px] text-text-3">{pl.tracks.length} músicas</div>
                      </div>
                      {has ? (
                        <Check size={16} strokeWidth={1.6} className="text-up" />
                      ) : (
                        <Plus size={16} strokeWidth={1.5} className="text-text-3" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}
