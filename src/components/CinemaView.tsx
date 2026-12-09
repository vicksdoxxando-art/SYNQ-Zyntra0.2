import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Film,
  Home,
  Languages,
  Layers,
  Lock,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { canAccessCinemaTab, type AuthUser, updateUserSettings } from '@/store';
import { fetchDirectCinemaCatalogFallback } from '@/services/cinemaClientFallback';
import {
  sanitizeRenderText,
  sanitizeStrictHttpsAddonUrl,
} from '@/utils/sanitize';
import {
  ADDON_PRESET_TAGS,
  type AddonQueryReport,
  type LocalAddonEntry,
  type LocalAddonStream,
  type StremioCatalogSection,
  type StremioItemMetaDetails,
  fetchAddonCatalogGenreOrSearch,
  fetchStremioBoardCatalogs,
  fetchStremioItemMeta,
  getAddonConfigureUrl,
  hydrateLocalAddonsFromCloud,
  inspectAndBuildLocalAddon,
  matchesAddonGenreFilter,
  queryAllLocalAddonsForItem,
  readLocalAddonDisclaimerAccepted,
  readLocalAddons,
  removePlaylistCacheForAddon,
  resolveExternalIdsForItem,
  saveLocalAddonDisclaimerAccepted,
  saveLocalAddons,
} from '@/services/cinemaAddons';
import { AiCinemaPoster } from '@/components/AiCinemaPoster';
import { CinemaTrailerFrame } from '@/components/CinemaTrailerFrame';

export type CinemaCategory = 'Filme' | 'Série' | 'Anime' | 'Ao Vivo';

export interface CinemaWatchOffer {
  provider: string;
  type: 'free' | 'ads' | 'stream' | 'rent';
  url: string;
}

export interface CinemaCandidate {
  id: string;
  sourceAddonId?: string;
  sourceAddonName?: string;
  sourceCatalogType?: string;
  sourceRawId?: string;
  title: string;
  originalTitle?: string;
  imdbId?: string;
  tmdbId?: string;
  category: CinemaCategory;
  releaseYear: number;
  genre: string;
  synopsisPtBr: string;
  trailerYoutubeId: string;
  directVideoUrl?: string;
  isFullStream?: boolean;
  isLiveChannel?: boolean;
  liveChannelGroup?: string;
  coverImageUrl?: string;
  backdropUrl?: string;
  watchOffers?: CinemaWatchOffer[];
  dubbedPtBr?: boolean;
  languageLabel?: string;
  aiScore: number;
  aiVerdictPtBr: string;
  posterSpec: {
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    motif: 'cyber' | 'cosmic' | 'noir' | 'crimson' | 'mecha' | 'fantasy';
    taglinePtBr: string;
    badgeLabelPtBr: string;
  };
  voterIds: string[];
  votesCount: number;
}

export interface CinemaState {
  roundNumber: number;
  roundStartedAt: number;
  roundEndsAt: number;
  curating: boolean;
  lastCuratedAt: number;
  aiCuratorNotePtBr: string;
  nowScreening: CinemaCandidate | null;
  screeningStartedAt: number;
  watchPartyRoomId: string;
  candidates: CinemaCandidate[];
  history: Array<{
    roundNumber: number;
    winnerId: string;
    winnerTitle: string;
    category: CinemaCategory;
    trailerYoutubeId: string;
    endedAt: number;
    votes: number;
  }>;
}

interface CinemaViewProps {
  user: AuthUser;
  onOpenWatchParty: (
    roomId: string,
    title: string,
    initialVideoUrl?: string,
    isPublicRoom?: boolean
  ) => void;
}

type ViewMode = 'board' | 'discover' | 'library';
type ModalStreamMode = 'youtube' | 'mp4' | 'local_addon';

const OFFICIAL_CINEMETA_MANIFEST = 'https://v3-cinemeta.strem.io/manifest.json';

function readInitialSavedCinema(user: AuthUser): CinemaCandidate[] {
  const map = new Map<string, CinemaCandidate>();
  const addItems = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const entry of raw) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof (entry as CinemaCandidate).id === 'string' &&
        typeof (entry as CinemaCandidate).title === 'string'
      ) {
        map.set((entry as CinemaCandidate).id, entry as CinemaCandidate);
      }
    }
  };
  addItems(user.settings?.savedCinemaItems);
  try {
    const rawLocal = localStorage.getItem(`synq_cinema_saved_${user.id}`);
    if (rawLocal) addItems(JSON.parse(rawLocal));
  } catch {
    // ignore storage errors
  }
  return Array.from(map.values());
}

interface CatalogRowProps {
  title: string;
  subtitle?: string;
  items: CinemaCandidate[];
  savedIds: Set<string>;
  onSelect: (item: CinemaCandidate) => void;
  onToggleSave: (item: CinemaCandidate) => void;
  onSeeAll?: () => void;
}

function StremioCatalogRow({
  title,
  subtitle,
  items,
  savedIds,
  onSelect,
  onToggleSave,
  onSeeAll,
}: CatalogRowProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  if (items.length === 0) return null;

  const scrollByDir = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.72), behavior: 'smooth' });
  };

  return (
    <section className="group/row relative space-y-2.5">
      <div className="flex items-end justify-between gap-3 px-4 md:px-6">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold tracking-tight text-white sm:text-lg">
            {title}
          </h2>
          {subtitle && <p className="truncate text-[11px] text-text-3">{subtitle}</p>}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="text-xs font-semibold text-up transition hover:text-white"
            >
              Ver tudo
            </button>
          )}
          <div className="hidden items-center gap-1.5 md:flex">
            <button
              type="button"
              aria-label={`Rolar ${title} para a esquerda`}
              onClick={() => scrollByDir(-1)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-white/80 hairline transition hover:bg-surface-3 hover:text-white"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              aria-label={`Rolar ${title} para a direita`}
              onClick={() => scrollByDir(1)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-white/80 hairline transition hover:bg-surface-3 hover:text-white"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar flex flex-nowrap gap-2.5 overflow-x-auto scroll-smooth snap-x px-4 pb-1 sm:gap-3 md:px-6"
      >
        {items.map((item) => {
          const isSaved = savedIds.has(item.id);
          return (
            <article
              key={item.id}
              className="w-[136px] shrink-0 snap-start space-y-1.5 sm:w-[156px] md:w-[172px]"
            >
              <AiCinemaPoster item={item} compact onClick={() => onSelect(item)} />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-surface-2 px-2 text-[11px] font-semibold text-white hairline touch-manipulation transition hover:bg-white hover:text-black"
                >
                  <Play size={11} fill="currentColor" />
                  <span>Assistir</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleSave(item)}
                  title={isSaved ? 'Salvo na Biblioteca' : 'Salvar na Biblioteca'}
                  aria-label={isSaved ? `Remover ${item.title} da Biblioteca` : `Salvar ${item.title}`}
                  className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl hairline touch-manipulation transition ${
                    isSaved
                      ? 'bg-up text-black'
                      : 'bg-surface-1 text-text-2 hover:bg-surface-2 hover:text-white'
                  }`}
                >
                  {isSaved ? <Check size={13} /> : <Bookmark size={13} />}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function CinemaView({ user, onOpenWatchParty }: CinemaViewProps) {
  if (!canAccessCinemaTab(user)) {
    return (
      <div className="flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-1 text-text-2 hairline">
          <Lock size={26} />
        </div>
        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-[11px] font-semibold text-up hairline">
          <Film size={12} />
          <span>Em breve</span>
        </div>
        <h1 className="mt-3 text-xl font-bold tracking-tight text-white">
          Cinema SYNQ — Em breve
        </h1>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-text-3">
          A aba de Cinema e Watch Party está em fase interna de ajustes para desenvolvedores e administração. Em breve será liberada para toda a comunidade.
        </p>
      </div>
    );
  }

  return <CinemaWorkspace user={user} onOpenWatchParty={onOpenWatchParty} />;
}

function CinemaWorkspace({ user, onOpenWatchParty }: CinemaViewProps) {
  const [localAddons, setLocalAddons] = useState<LocalAddonEntry[]>(() => readLocalAddons());
  const [addonDisclaimerAccepted, setAddonDisclaimerAccepted] = useState<boolean>(() =>
    readLocalAddonDisclaimerAccepted()
  );
  const [addonManagerOpen, setAddonManagerOpen] = useState(false);
  const [addonUrlInput, setAddonUrlInput] = useState('');
  const [addonBusy, setAddonBusy] = useState(false);
  const [addonError, setAddonError] = useState('');
  const [addonSuccessMessage, setAddonSuccessMessage] = useState('');
  const [installingCinemeta, setInstallingCinemeta] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('board');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CinemaCategory>('all');
  const [genreFilter, setGenreFilter] = useState<string>('Todos');
  const [addonSourceFilter, setAddonSourceFilter] = useState<string>('all');

  const [boardSections, setBoardSections] = useState<StremioCatalogSection[]>([]);
  const [addonItems, setAddonItems] = useState<CinemaCandidate[]>([]);
  const [availableGenres, setAvailableGenres] = useState<string[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(false);

  const [genreFetchedItems, setGenreFetchedItems] = useState<CinemaCandidate[]>([]);
  const [loadingGenreItems, setLoadingGenreItems] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [searchResults, setSearchResults] = useState<CinemaCandidate[]>([]);
  const [loadingSearch, setLoadingSearch] = useState(false);

  const [savedItems, setSavedItems] = useState<CinemaCandidate[]>(() =>
    readInitialSavedCinema(user)
  );
  const [saveNotice, setSaveNotice] = useState('');

  const [heroSlideIdx, setHeroSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  // Modal & playback state
  const [previewItem, setPreviewItem] = useState<CinemaCandidate | null>(null);
  const [itemMeta, setItemMeta] = useState<StremioItemMetaDetails | null>(null);
  const [loadingItemMeta, setLoadingItemMeta] = useState(false);
  const [modalStreamMode, setModalStreamMode] = useState<ModalStreamMode>('youtube');
  const [episodeSeason, setEpisodeSeason] = useState(1);
  const [episodeNumber, setEpisodeNumber] = useState(1);
  const [localStreams, setLocalStreams] = useState<LocalAddonStream[]>([]);
  const [selectedLocalStream, setSelectedLocalStream] = useState<LocalAddonStream | null>(null);
  const [localRenderOverride, setLocalRenderOverride] = useState<'auto' | 'video' | 'iframe'>('auto');
  const [loadingLocalStreams, setLoadingLocalStreams] = useState(false);
  const [hasP2pOnlyStreams, setHasP2pOnlyStreams] = useState(false);
  const [addonStreamDiagnostic, setAddonStreamDiagnostic] = useState('');
  const [authFailedAddons, setAuthFailedAddons] = useState<
    Array<{ id: string; name: string; manifestUrl: string; configureUrl: string | null; status?: number }>
  >([]);
  const [addonReports, setAddonReports] = useState<AddonQueryReport[]>([]);
  const [editingAddonId, setEditingAddonId] = useState<string | null>(null);
  const [editingAddonUrl, setEditingAddonUrl] = useState('');
  const [updatingAddonBusy, setUpdatingAddonBusy] = useState(false);
  const [modalOnlyPtBrStreams, setModalOnlyPtBrStreams] = useState(false);

  const userPinnedStreamModeRef = useRef(false);
  const legacyHydratedRef = useRef<Set<string>>(new Set());
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Hardware Back support closes modals first
  useEffect(() => {
    if (!previewItem && !addonManagerOpen) return;
    const onBack = (ev: Event) => {
      ev.preventDefault();
      if (addonManagerOpen) {
        setAddonManagerOpen(false);
        return;
      }
      setPreviewItem(null);
    };
    window.addEventListener('synq:back', onBack);
    return () => window.removeEventListener('synq:back', onBack);
  }, [previewItem, addonManagerOpen]);

  useEffect(() => {
    setSavedItems(readInitialSavedCinema(user));
  }, [user.id]);

  // Hydrate cloud-synced addons
  useEffect(() => {
    let cancelled = false;
    void hydrateLocalAddonsFromCloud().then((merged) => {
      if (!cancelled && merged.length > 0) {
        setLocalAddons(merged);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  // Hydrate legacy addons missing catalog/prefix metadata
  useEffect(() => {
    if (localAddons.length === 0) return;
    const needsHydration = localAddons.filter(
      (a) =>
        a.kind === 'stremio' &&
        a.catalogs.length === 0 &&
        a.idPrefixes.length === 0 &&
        !legacyHydratedRef.current.has(a.manifestUrl)
    );
    if (needsHydration.length === 0) return;
    let cancelled = false;
    void Promise.allSettled(
      needsHydration.map(async (oldEntry) => {
        legacyHydratedRef.current.add(oldEntry.manifestUrl);
        const res = await inspectAndBuildLocalAddon(oldEntry.manifestUrl);
        return res.entry ? { ...res.entry, id: oldEntry.id, addedAt: oldEntry.addedAt } : null;
      })
    ).then((results) => {
      if (cancelled) return;
      const updates = new Map<string, LocalAddonEntry>();
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          updates.set(r.value.manifestUrl, r.value);
        }
      }
      if (updates.size === 0) return;
      setLocalAddons((prev) => {
        const next = prev.map((a) => updates.get(a.manifestUrl) ?? a);
        saveLocalAddons(next);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [localAddons]);

  // Load Stremio Board catalogs, categories & genres exclusively when user has installed addons
  useEffect(() => {
    if (localAddons.length === 0) {
      setBoardSections([]);
      setAddonItems([]);
      setAvailableGenres([]);
      setLoadingBoard(false);
      setGenreFilter('Todos');
      setAddonSourceFilter('all');
      return;
    }

    let cancelled = false;
    setLoadingBoard(true);
    void fetchStremioBoardCatalogs(localAddons)
      .then((board) => {
        if (cancelled) return;
        setBoardSections(board.sections);
        setAddonItems(board.allItems);
        setAvailableGenres(board.genres);
      })
      .finally(() => {
        if (!cancelled) setLoadingBoard(false);
      });

    return () => {
      cancelled = true;
    };
  }, [localAddons]);

  // Fetch genre-specific catalog entries from installed addons when user picks a genre in Discover
  useEffect(() => {
    if (localAddons.length === 0 || viewMode !== 'discover' || genreFilter === 'Todos') {
      setGenreFetchedItems([]);
      setLoadingGenreItems(false);
      return;
    }

    let cancelled = false;
    setLoadingGenreItems(true);
    void fetchAddonCatalogGenreOrSearch(localAddons, {
      genre: genreFilter,
      category: categoryFilter,
    })
      .then((items) => {
        if (!cancelled) setGenreFetchedItems(items);
      })
      .finally(() => {
        if (!cancelled) setLoadingGenreItems(false);
      });

    return () => {
      cancelled = true;
    };
  }, [localAddons, viewMode, genreFilter, categoryFilter]);

  // Live search strictly scoped to installed addons (with on-demand search bridge only if addons have 0 searchable catalogs)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2 || localAddons.length === 0) {
      setSearchResults([]);
      setLoadingSearch(false);
      return;
    }

    let cancelled = false;
    setLoadingSearch(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        const localMatches = addonItems.filter((item) => {
          const hay = `${item.title} ${item.originalTitle || ''} ${item.genre} ${item.sourceAddonName || ''}`.toLowerCase();
          return hay.includes(q.toLowerCase());
        });

        const hasSearchableCatalog = localAddons.some((a) =>
          a.catalogs.some((c) => c.supportsSearch)
        );

        const remoteMatches = hasSearchableCatalog
          ? await fetchAddonCatalogGenreOrSearch(localAddons, {
              query: q,
              category: categoryFilter,
            })
          : [];

        let merged = [...localMatches, ...remoteMatches];

        // If user only installed stream-only addons (e.g., Torrentio / LAT-ADD without searchable catalog),
        // resolve metadata on demand ONLY for this explicit query so they can still open & play it via their addon.
        if (merged.length === 0 && !hasSearchableCatalog) {
          const fallback = await fetchDirectCinemaCatalogFallback({
            query: q,
            category: categoryFilter === 'all' ? 'all' : categoryFilter,
            page: 1,
          });
          merged = fallback.items;
        }

        const deduped: CinemaCandidate[] = [];
        const seen = new Set<string>();
        for (const item of merged) {
          const key = `${item.id}::${item.title.toLowerCase()}`;
          if (seen.has(key)) continue;
          seen.add(key);
          deduped.push(item);
        }

        if (!cancelled) {
          setSearchResults(deduped);
          setLoadingSearch(false);
        }
      })();
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, localAddons, addonItems, categoryFilter]);

  // Fetch /meta/{type}/{id}.json when Watch Modal opens
  useEffect(() => {
    if (!previewItem) {
      setItemMeta(null);
      setLoadingItemMeta(false);
      return;
    }

    let cancelled = false;
    setLoadingItemMeta(true);
    setItemMeta(null);

    void fetchStremioItemMeta(localAddons, previewItem)
      .then((meta) => {
        if (cancelled || !meta) return;
        setItemMeta(meta);
        setPreviewItem((cur) => {
          if (!cur || cur.id !== previewItem.id) return cur;
          return {
            ...cur,
            imdbId: cur.imdbId || meta.imdbId,
            tmdbId: cur.tmdbId || meta.tmdbId,
            synopsisPtBr: meta.description || cur.synopsisPtBr,
            backdropUrl: cur.backdropUrl || meta.backdropUrl,
            coverImageUrl: cur.coverImageUrl || meta.coverImageUrl,
            trailerYoutubeId: cur.trailerYoutubeId || meta.trailerYoutubeId || '',
            genre:
              meta.genres && meta.genres.length > 0
                ? meta.genres.slice(0, 3).join(' · ')
                : cur.genre,
          };
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingItemMeta(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewItem?.id, localAddons]);

  // Query all installed addons for playable streams of selected title & episode
  useEffect(() => {
    if (!previewItem || localAddons.length === 0) {
      setLocalStreams([]);
      setSelectedLocalStream(null);
      setHasP2pOnlyStreams(false);
      setAddonStreamDiagnostic('');
      setAuthFailedAddons([]);
      setAddonReports([]);
      setLoadingLocalStreams(false);
      return;
    }

    let cancelled = false;
    setLoadingLocalStreams(true);
    setHasP2pOnlyStreams(false);
    setAddonStreamDiagnostic('');
    setAuthFailedAddons([]);
    setAddonReports([]);

    void (async () => {
      const resolvedIds = await resolveExternalIdsForItem(previewItem);
      const result = await queryAllLocalAddonsForItem({
        addons: localAddons,
        item: previewItem,
        season: episodeSeason,
        episode: episodeNumber,
        resolvedIds,
      });

      if (cancelled) return;
      const { streams, hasP2pOnlyStreams: p2pOnly, diagnosticMessagePtBr } = result;
      setLocalStreams(streams);
      setHasP2pOnlyStreams(p2pOnly);
      setAddonStreamDiagnostic(diagnosticMessagePtBr || '');
      setAuthFailedAddons(result.authFailedAddons || []);
      setAddonReports(result.addonReports || []);

      const firstPlayable = streams.find((c) => c.playbackMode !== 'external') ?? streams[0] ?? null;
      setSelectedLocalStream((prev) =>
        prev &&
        streams.some(
          (c) =>
            (c.url && c.url === prev.url) ||
            (c.infoHash && c.infoHash === prev.infoHash) ||
            (c.magnetUri && c.magnetUri === prev.magnetUri) ||
            (c.ytId && c.ytId === prev.ytId) ||
            (c.externalUrl && c.externalUrl === prev.externalUrl)
        )
          ? prev
          : firstPlayable
      );

      if (firstPlayable && firstPlayable.playbackMode !== 'external' && !userPinnedStreamModeRef.current) {
        setModalStreamMode('local_addon');
      }
    })().finally(() => {
      if (!cancelled) setLoadingLocalStreams(false);
    });

    return () => {
      cancelled = true;
    };
  }, [
    previewItem?.id,
    previewItem?.imdbId,
    previewItem?.tmdbId,
    previewItem?.title,
    previewItem?.category,
    episodeSeason,
    episodeNumber,
    localAddons,
  ]);

  const savedIds = useMemo(() => new Set(savedItems.map((s) => s.id)), [savedItems]);

  const toggleSaveItem = useCallback(
    (item: CinemaCandidate) => {
      setSavedItems((prev) => {
        const exists = prev.some((x) => x.id === item.id);
        const next = exists ? prev.filter((x) => x.id !== item.id) : [item, ...prev];
        try {
          localStorage.setItem(`synq_cinema_saved_${user.id}`, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        try {
          updateUserSettings(user.id, {
            savedCinemaItems: next as unknown as Array<Record<string, unknown>>,
          });
        } catch {
          // ignore cloud sync error
        }
        setSaveNotice(
          exists
            ? `"${item.title}" removido da Biblioteca.`
            : `"${item.title}" salvo na Biblioteca!`
        );
        window.setTimeout(() => setSaveNotice(''), 2400);
        return next;
      });
    },
    [user.id]
  );

  const installAddonFromUrl = async (rawUrl: string, closeManagerOnSuccess = false) => {
    setAddonError('');
    setAddonSuccessMessage('');
    const validUrl = sanitizeStrictHttpsAddonUrl(rawUrl);
    if (!validUrl) {
      setAddonError(
        'URL inválida. Use um endereço https:// ou stremio:// válido (manifest.json, .m3u/.m3u8 ou .json).'
      );
      return false;
    }

    const result = await inspectAndBuildLocalAddon(rawUrl);
    if (result.error || !result.entry) {
      setAddonError(result.error || 'Não foi possível validar este addon.');
      return false;
    }

    const entry = result.entry;
    setLocalAddons((prev) => {
      const next = [entry, ...prev.filter((a) => a.manifestUrl !== entry.manifestUrl)];
      saveLocalAddons(next);
      return next;
    });
    setAddonSuccessMessage(
      previewItem
        ? `"${entry.name}" instalado! Buscando fontes para "${previewItem.title}"…`
        : `"${entry.name}" instalado! Catálogo e gêneros atualizados.`
    );
    if (previewItem && closeManagerOnSuccess) {
      userPinnedStreamModeRef.current = false;
      window.setTimeout(() => setAddonManagerOpen(false), 320);
    }
    return true;
  };

  const handleInstallLocalAddon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addonDisclaimerAccepted) {
      setAddonError('Marque o aceite de responsabilidade antes de instalar o addon.');
      return;
    }
    setAddonBusy(true);
    try {
      const ok = await installAddonFromUrl(addonUrlInput, true);
      if (ok) {
        setAddonUrlInput('');
      }
    } finally {
      setAddonBusy(false);
    }
  };

  const handleInstallBaseCatalog = async () => {
    setInstallingCinemeta(true);
    setAddonError('');
    try {
      if (!addonDisclaimerAccepted) {
        saveLocalAddonDisclaimerAccepted();
        setAddonDisclaimerAccepted(true);
      }
      await installAddonFromUrl(OFFICIAL_CINEMETA_MANIFEST, false);
    } finally {
      setInstallingCinemeta(false);
    }
  };

  const handleRemoveLocalAddon = (id: string) => {
    removePlaylistCacheForAddon(id);
    if (addonSourceFilter === id) setAddonSourceFilter('all');
    if (editingAddonId === id) {
      setEditingAddonId(null);
      setEditingAddonUrl('');
      setAddonError('');
    }
    setLocalAddons((prev) => {
      const next = prev.filter((a) => a.id !== id);
      saveLocalAddons(next);
      return next;
    });
  };

  const handleUpdateAddonManifestUrl = async (addonId: string, nextRawUrl: string) => {
    setAddonError('');
    setAddonSuccessMessage('');
    const valid = sanitizeStrictHttpsAddonUrl(nextRawUrl);
    if (!valid) {
      setAddonError(
        'URL inválida. Cole o novo link manifest.json ou stremio:// gerado na página /configure.'
      );
      return;
    }
    const unchangedAuthFailed = authFailedAddons.find(
      (af) => af.id === addonId && af.manifestUrl === valid
    );
    if (unchangedAuthFailed) {
      setAddonError(
        `Este ainda é o link sem token. Abra /configure de "${unchangedAuthFailed.name}", configure sua conta e cole o NOVO link manifest.json gerado.`
      );
      return;
    }
    setUpdatingAddonBusy(true);
    try {
      const result = await inspectAndBuildLocalAddon(nextRawUrl);
      if (result.error || !result.entry) {
        setAddonError(result.error || 'Não foi possível validar o novo link deste addon.');
        return;
      }
      const updated = result.entry;
      setLocalAddons((prev) => {
        const next = prev.map((a) =>
          a.id === addonId
            ? {
                ...updated,
                id: a.id,
                tags: a.tags && a.tags.length > 0 ? a.tags : updated.tags,
                addedAt: a.addedAt,
              }
            : a
        );
        saveLocalAddons(next);
        return next;
      });
      setEditingAddonId(null);
      setEditingAddonUrl('');
      setAddonSuccessMessage(`"${updated.name}" atualizado com sucesso!`);
    } finally {
      setUpdatingAddonBusy(false);
    }
  };

  const handleToggleAddonTag = (addonId: string, tag: string) => {
    setLocalAddons((prev) => {
      const next = prev.map((a) => {
        if (a.id !== addonId) return a;
        const current = a.tags || [];
        const updatedTags = current.includes(tag)
          ? current.filter((t) => t !== tag)
          : [...current, tag];
        return { ...a, tags: updatedTags };
      });
      saveLocalAddons(next);
      return next;
    });
  };

  const openWatchModal = (item: CinemaCandidate) => {
    userPinnedStreamModeRef.current = false;
    setEpisodeSeason(1);
    setEpisodeNumber(1);
    setLocalStreams([]);
    setSelectedLocalStream(null);
    setHasP2pOnlyStreams(false);
    setAddonStreamDiagnostic('');
    setAuthFailedAddons([]);
    setAddonReports([]);
    setEditingAddonId(null);
    setEditingAddonUrl('');
    setAddonError('');
    setLocalRenderOverride('auto');
    setModalOnlyPtBrStreams(false);

    if (item.isLiveChannel || item.category === 'Ao Vivo' || item.directVideoUrl) {
      setModalStreamMode('mp4');
    } else {
      setModalStreamMode('youtube');
    }
    setPreviewItem(item);
  };

  // Hero slides built strictly from installed addon catalog items (never hardcoded)
  const heroSlides = useMemo(() => {
    const seen = new Set<string>();
    const out: CinemaCandidate[] = [];
    for (const item of addonItems) {
      if (!item.backdropUrl && !item.coverImageUrl && !item.imdbId) continue;
      const key = `${item.title.toLowerCase()}::${item.category}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 8) break;
    }
    return out;
  }, [addonItems]);

  const safeHeroIdx = heroSlides.length > 0 ? heroSlideIdx % heroSlides.length : 0;
  const heroItem: CinemaCandidate | null = heroSlides[safeHeroIdx] ?? null;
  const heroSaved = heroItem ? savedIds.has(heroItem.id) : false;
  const previewSaved = previewItem ? savedIds.has(previewItem.id) : false;

  useEffect(() => {
    if (heroSlides.length <= 1 || heroPaused || Boolean(previewItem) || viewMode !== 'board') return;
    const timer = window.setInterval(() => {
      setHeroSlideIdx((prev) => (prev + 1) % heroSlides.length);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [heroSlides.length, heroPaused, previewItem, viewMode]);

  // Available categories dynamically present across installed addons
  const availableCategories = useMemo<CinemaCategory[]>(() => {
    const present = new Set<CinemaCategory>();
    for (const s of boardSections) present.add(s.category);
    for (const item of addonItems) present.add(item.category);
    const ordered: CinemaCategory[] = ['Filme', 'Série', 'Anime', 'Ao Vivo'];
    return ordered.filter((c) => present.has(c));
  }, [boardSections, addonItems]);

  // Filtered Discover catalog items (combining loaded catalog items + live genre-fetched items)
  const discoverItems = useMemo(() => {
    const merged = [...genreFetchedItems, ...addonItems];
    const deduped: CinemaCandidate[] = [];
    const seen = new Set<string>();
    for (const item of merged) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (categoryFilter !== 'all' && item.category !== categoryFilter) continue;
      if (addonSourceFilter !== 'all' && item.sourceAddonId !== addonSourceFilter) continue;
      if (genreFilter !== 'Todos' && !matchesAddonGenreFilter(item, genreFilter)) continue;
      deduped.push(item);
    }
    return deduped;
  }, [addonItems, genreFetchedItems, categoryFilter, addonSourceFilter, genreFilter]);

  // Episode metadata for Series / Anime modal
  const seasonsFromMeta = useMemo(() => {
    if (!itemMeta?.episodes || itemMeta.episodes.length === 0) return [];
    const set = new Set<number>();
    for (const ep of itemMeta.episodes) {
      if (ep.season >= 1) set.add(ep.season);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [itemMeta]);

  const episodesInSelectedSeason = useMemo(() => {
    if (!itemMeta?.episodes || itemMeta.episodes.length === 0) return [];
    const list = itemMeta.episodes.filter((ep) => ep.season === episodeSeason);
    if (list.length > 0) return list.sort((a, b) => a.episode - b.episode);
    return itemMeta.episodes.slice(0, 50);
  }, [itemMeta, episodeSeason]);

  const activeLocalIsVideo =
    modalStreamMode === 'local_addon' &&
    Boolean(selectedLocalStream?.url) &&
    (localRenderOverride === 'video' ||
      (localRenderOverride === 'auto' &&
        (selectedLocalStream?.playbackMode === 'video' || selectedLocalStream?.playbackMode === 'hls')));

  const activeLocalVideoUrl = activeLocalIsVideo ? selectedLocalStream?.url : undefined;
  const activeLocalIsHls = activeLocalIsVideo && selectedLocalStream?.playbackMode === 'hls';
  const activeLocalSubtitles = activeLocalIsVideo ? selectedLocalStream?.subtitles : undefined;
  const activeLocalIframeUrl =
    modalStreamMode === 'local_addon' && Boolean(selectedLocalStream?.url) && !activeLocalIsVideo
      ? selectedLocalStream?.url
      : undefined;
  const activeLocalYoutubeId =
    modalStreamMode === 'local_addon' && !selectedLocalStream?.url
      ? selectedLocalStream?.ytId
      : undefined;
  const activeLocalP2pMagnet =
    modalStreamMode === 'local_addon' && selectedLocalStream?.playbackMode === 'p2p'
      ? selectedLocalStream.magnetUri
      : undefined;
  const activeLocalP2pInfoHash =
    modalStreamMode === 'local_addon' && selectedLocalStream?.playbackMode === 'p2p'
      ? selectedLocalStream.infoHash
      : undefined;
  const activeLocalP2pFileIdx =
    modalStreamMode === 'local_addon' && selectedLocalStream?.playbackMode === 'p2p'
      ? selectedLocalStream.fileIdx
      : undefined;
  const activeLocalP2pTrackers =
    modalStreamMode === 'local_addon' && selectedLocalStream?.playbackMode === 'p2p'
      ? selectedLocalStream.trackers
      : undefined;

  const hasAnyPtBrStreamInModal = localStreams.some((ls) => Boolean(ls.isDubbedPtBr));
  const modalDisplayedStreams =
    modalOnlyPtBrStreams && hasAnyPtBrStreamInModal
      ? localStreams.filter((ls) => Boolean(ls.isDubbedPtBr))
      : localStreams;

  const handleCycleAddonSource = () => {
    const playable = modalDisplayedStreams.filter((s) => s.playbackMode !== 'external');
    if (playable.length <= 1) {
      userPinnedStreamModeRef.current = true;
      setModalStreamMode(previewItem?.trailerYoutubeId ? 'youtube' : 'mp4');
      return;
    }
    const curIdx = selectedLocalStream
      ? playable.findIndex((s) => s.id === selectedLocalStream.id)
      : -1;
    const nextStream = playable[(curIdx + 1) % playable.length];
    if (nextStream) {
      userPinnedStreamModeRef.current = true;
      setSelectedLocalStream(nextStream);
      setLocalRenderOverride('auto');
      setModalStreamMode('local_addon');
    }
  };

  const isSearching = localAddons.length > 0 && searchQuery.trim().length >= 2;
  const catalogAddons = localAddons.filter(
    (a) => a.catalogs.length > 0 || a.kind === 'm3u' || a.kind === 'json'
  );

  const openDiscoverWithFilters = (opts: {
    category?: 'all' | CinemaCategory;
    genre?: string;
    addonId?: string;
  }) => {
    if (opts.category !== undefined) setCategoryFilter(opts.category);
    if (opts.genre !== undefined) setGenreFilter(opts.genre);
    if (opts.addonId !== undefined) setAddonSourceFilter(opts.addonId);
    setSearchQuery('');
    setViewMode('discover');
  };

  return (
    <div className="min-h-dvh bg-[#0B0B0D] pb-24 text-text md:pb-12">
      {/* Stremio-Style Minimal Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0B0B0D]/85 px-4 py-2.5 backdrop-blur-xl md:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={() => {
                setViewMode('board');
                setCategoryFilter('all');
                setGenreFilter('Todos');
                setAddonSourceFilter('all');
                setSearchQuery('');
              }}
              className="flex shrink-0 items-center gap-2"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-up text-xs font-black text-black shadow">
                S
              </span>
              <span className="text-sm font-black tracking-wider text-white sm:text-base">
                CINEMA
              </span>
            </button>

            <nav aria-label="Navegação do Cinema" className="no-scrollbar flex items-center gap-2 overflow-x-auto sm:gap-3">
              <button
                type="button"
                onClick={() => {
                  setViewMode('board');
                  setSearchQuery('');
                }}
                className={`flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition sm:text-sm ${
                  viewMode === 'board' && !isSearching
                    ? 'bg-white/[0.08] text-white'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Home size={14} />
                <span>Início</span>
              </button>

              {localAddons.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('discover');
                    setSearchQuery('');
                  }}
                  className={`flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition sm:text-sm ${
                    viewMode === 'discover' && !isSearching
                      ? 'bg-white/[0.08] text-white'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Compass size={14} />
                  <span>Descobrir</span>
                </button>
              )}

              {(savedItems.length > 0 || localAddons.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('library');
                    setSearchQuery('');
                  }}
                  className={`flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition sm:text-sm ${
                    viewMode === 'library' && !isSearching
                      ? 'bg-white/[0.08] text-up'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Bookmark size={14} />
                  <span>Biblioteca{savedItems.length > 0 ? ` (${savedItems.length})` : ''}</span>
                </button>
              )}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {localAddons.length > 0 && (
              searchExpanded || searchQuery ? (
                <div className="flex w-44 items-center gap-1.5 rounded-full bg-surface-1/90 px-3 py-1.5 hairline focus-within:border-white/40 sm:w-64">
                  <Search size={14} className="shrink-0 text-text-3" />
                  <input
                    ref={searchInputRef}
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar nos seus addons…"
                    className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-3"
                  />
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchExpanded(false);
                    }}
                    className="text-text-3 hover:text-white"
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label="Buscar nos addons"
                  onClick={() => setSearchExpanded(true)}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white"
                >
                  <Search size={17} />
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setAddonManagerOpen(true)}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition hairline ${
                localAddons.length > 0
                  ? 'bg-surface-2 text-up hover:bg-surface-3'
                  : 'bg-up text-black font-bold hover:opacity-90'
              }`}
            >
              <Package size={14} />
              <span>Addons{localAddons.length > 0 ? ` (${localAddons.length})` : ''}</span>
            </button>
          </div>
        </div>
      </header>

      {saveNotice && (
        <div className="mx-4 mt-3 rounded-xl bg-up/15 px-3.5 py-2 text-xs font-medium text-up hairline md:mx-6">
          {saveNotice}
        </div>
      )}

      {/* VIEW: BIBLIOTECA (works even with 0 addons if user has previously saved titles) */}
      {viewMode === 'library' && !isSearching && (
        <section className="mx-auto max-w-7xl space-y-5 px-4 pt-6 md:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Sua Biblioteca</h1>
              <p className="text-xs text-text-3">
                Títulos salvos na sua conta para assistir com seus addons instalados.
              </p>
            </div>
            {localAddons.length === 0 && (
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className="rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold text-white hairline hover:bg-surface-3"
              >
                Voltar e adicionar addons
              </button>
            )}
          </div>

          {savedItems.length === 0 ? (
            <div className="rounded-2xl bg-surface-1 p-10 text-center hairline">
              <Bookmark size={28} className="mx-auto mb-3 text-text-3" />
              <p className="text-sm font-semibold text-white">Sua Biblioteca está vazia</p>
              <p className="mt-1 text-xs text-text-3">
                Salve filmes, séries ou animes de qualquer catálogo para encontrá-los rapidamente aqui.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
              {savedItems.map((item) => (
                <article key={`lib-${item.id}`} className="space-y-1.5">
                  <AiCinemaPoster item={item} compact onClick={() => openWatchModal(item)} />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openWatchModal(item)}
                      className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-surface-2 px-2 text-[11px] font-semibold text-white hairline transition hover:bg-white hover:text-black"
                    >
                      <Play size={11} fill="currentColor" />
                      <span>Assistir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSaveItem(item)}
                      aria-label={`Remover ${item.title}`}
                      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl bg-surface-1 text-text-3 hairline hover:text-down"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* EMPTY START: STREMIO-LIKE CLEAN CANVAS WHEN ZERO ADDONS ARE INSTALLED */}
      {localAddons.length === 0 && viewMode !== 'library' && (
        <section className="mx-auto flex min-h-[calc(100dvh-10rem)] max-w-2xl flex-col items-center justify-center px-4 py-12">
          <div className="w-full space-y-6 rounded-3xl bg-[#121216] p-6 shadow-2xl hairline sm:p-8">
            <div className="space-y-2 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-up/15 text-up hairline">
                <Package size={22} />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                Seu Cinema começa pelos seus Addons
              </h1>
              <p className="mx-auto max-w-lg text-xs leading-relaxed text-text-2 sm:text-sm">
                Como no Stremio, esta tela inicia totalmente vazia. Instale seus addons abaixo para
                liberar automaticamente catálogos, categorias, gêneros, busca e reprodução direto no app.
              </p>
            </div>

            <form onSubmit={(e) => void handleInstallLocalAddon(e)} className="space-y-3">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-surface-1 p-3.5 text-xs leading-relaxed text-text-2 hairline">
                <input
                  type="checkbox"
                  checked={addonDisclaimerAccepted}
                  onChange={(e) => {
                    if (e.target.checked) {
                      saveLocalAddonDisclaimerAccepted();
                      setAddonDisclaimerAccepted(true);
                      setAddonError('');
                    }
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#00D18F]"
                />
                <span>
                  As fontes externas rodam diretamente no seu navegador via HTTPS/WebTorrent, sem proxy ou
                  hospedagem pelos servidores da SYNQ. Você é responsável pelos links adicionados.
                </span>
              </label>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={addonUrlInput}
                  onChange={(e) => setAddonUrlInput(e.target.value)}
                  disabled={addonBusy}
                  placeholder="https://.../manifest.json, stremio://..., .m3u8 ou .json"
                  className="min-h-[44px] flex-1 rounded-xl bg-surface-2 px-4 text-xs text-white outline-none placeholder:text-text-3 hairline focus:border-white/30"
                />
                <button
                  type="submit"
                  disabled={addonBusy || !addonUrlInput.trim()}
                  className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-up px-5 text-xs font-bold text-black transition hover:opacity-90 disabled:opacity-40"
                >
                  <Plus size={15} />
                  <span>{addonBusy ? 'Conectando…' : 'Instalar Addon'}</span>
                </button>
              </div>

              {addonError && <p className="text-xs text-down">{addonError}</p>}
              {addonSuccessMessage && (
                <p className="text-xs font-medium text-up">{addonSuccessMessage}</p>
              )}
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-4 text-[11px] text-text-3">
              <span>Compatível com Stremio manifest.json · stremio:// · M3U / HLS · JSON HTTPS</span>
              {savedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewMode('library')}
                  className="font-semibold text-up hover:underline"
                >
                  Abrir Biblioteca ({savedItems.length})
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* SEARCH RESULTS (ONLY FROM INSTALLED ADDONS) */}
      {localAddons.length > 0 && isSearching && (
        <section className="mx-auto max-w-7xl space-y-4 px-4 pt-6 md:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold text-white">
                Resultados para &ldquo;{searchQuery.trim()}&rdquo;
              </h1>
              <p className="text-xs text-text-3">
                {loadingSearch
                  ? 'Consultando os catálogos dos seus addons instalados…'
                  : `${searchResults.length} título(s) encontrado(s)`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="rounded-xl bg-surface-2 px-3 py-1.5 text-xs font-semibold text-white hairline hover:bg-surface-3"
            >
              Limpar busca
            </button>
          </div>

          {loadingSearch && searchResults.length === 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={`sr-skel-${idx}`} className="aspect-[2/3] animate-pulse rounded-2xl bg-surface-1" />
              ))}
            </div>
          ) : searchResults.length === 0 ? (
            <div className="rounded-2xl bg-surface-1 p-8 text-center text-xs text-text-3 hairline">
              Nenhum resultado encontrado para &ldquo;{searchQuery.trim()}&rdquo;. Tente outro termo ou adicione um addon de catálogo como o Cinemeta.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
              {searchResults.map((item) => {
                const isSaved = savedIds.has(item.id);
                return (
                  <article key={`search-${item.id}`} className="space-y-1.5">
                    <AiCinemaPoster item={item} compact onClick={() => openWatchModal(item)} />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openWatchModal(item)}
                        className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-surface-2 px-2 text-[11px] font-semibold text-white hairline transition hover:bg-white hover:text-black"
                      >
                        <Play size={11} fill="currentColor" />
                        <span>Assistir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSaveItem(item)}
                        className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl hairline ${
                          isSaved ? 'bg-up text-black' : 'bg-surface-1 text-text-2 hover:text-white'
                        }`}
                      >
                        {isSaved ? <Check size={13} /> : <Bookmark size={13} />}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* STREAM-ONLY ADDONS INSTALLED (NO BUILT-IN CATALOGS YET) */}
      {localAddons.length > 0 &&
        !isSearching &&
        viewMode !== 'library' &&
        !loadingBoard &&
        boardSections.length === 0 && (
          <section className="mx-auto flex min-h-[calc(100dvh-11rem)] max-w-2xl flex-col items-center justify-center px-4 py-12">
            <div className="w-full space-y-5 rounded-3xl bg-[#121216] p-6 text-center shadow-2xl hairline sm:p-8">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-up hairline">
                <Layers size={22} />
              </div>
              <div className="space-y-2">
                <h1 className="text-xl font-bold text-white">
                  {localAddons.length === 1
                    ? `"${localAddons[0].name}" está ativo (sem catálogo próprio)`
                    : `${localAddons.length} addons de stream ativos`}
                </h1>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-text-2 sm:text-sm">
                  Os addons instalados fornecem apenas fontes de vídeo e não possuem vitrine de filmes ou séries.
                  Conecte um catálogo oficial em 1 clique para exibir capas, gêneros e episódios:
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={installingCinemeta}
                  onClick={() => void handleInstallBaseCatalog()}
                  className="flex min-h-[42px] items-center gap-2 rounded-xl bg-up px-4 text-xs font-bold text-black transition hover:opacity-90 disabled:opacity-50"
                >
                  <Plus size={15} />
                  <span>
                    {installingCinemeta
                      ? 'Instalando catálogo…'
                      : 'Adicionar Catálogo Base (Cinemeta)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSearchExpanded(true);
                    window.setTimeout(() => searchInputRef.current?.focus(), 60);
                  }}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-surface-2 px-4 text-xs font-semibold text-white hairline hover:bg-surface-3"
                >
                  <Search size={14} />
                  <span>Buscar Título</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAddonManagerOpen(true)}
                  className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-surface-1 px-4 text-xs font-semibold text-text-2 hairline hover:text-white"
                >
                  <Package size={14} />
                  <span>Gerenciar Addons</span>
                </button>
              </div>
            </div>
          </section>
        )}

      {/* STREMIO BOARD HOME (ONLY FROM USER'S INSTALLED ADDONS) */}
      {localAddons.length > 0 &&
        !isSearching &&
        viewMode === 'board' &&
        (loadingBoard || boardSections.length > 0) && (
          <div className="space-y-7">
            {/* Hero Spotlight from Installed Addons */}
            {heroItem && (
              <section
                onMouseEnter={() => setHeroPaused(true)}
                onMouseLeave={() => setHeroPaused(false)}
                className="relative h-[56vh] min-h-[380px] max-h-[580px] w-full overflow-hidden bg-black"
              >
                <img
                  src={heroItem.backdropUrl || heroItem.coverImageUrl}
                  alt={heroItem.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover object-center opacity-75"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/45 to-black/35" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0B0D]/95 via-[#0B0B0D]/45 to-transparent" />

                {heroSlides.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Destaque anterior"
                      onClick={() =>
                        setHeroSlideIdx((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)
                      }
                      className="hidden sm:flex absolute left-4 top-1/2 z-20 h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md hairline transition hover:bg-black/85"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      aria-label="Próximo destaque"
                      onClick={() => setHeroSlideIdx((prev) => (prev + 1) % heroSlides.length)}
                      className="hidden sm:flex absolute right-4 top-1/2 z-20 h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md hairline transition hover:bg-black/85"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </>
                )}

                <div className="relative z-10 flex h-full flex-col justify-end px-4 pb-8 md:px-10 md:pb-12">
                  <div className="max-w-xl space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-white/80">
                      <span className="font-bold text-up">{heroItem.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{heroItem.releaseYear}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{heroItem.genre}</span>
                      {heroItem.sourceAddonName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-text-2">{heroItem.sourceAddonName}</span>
                        </>
                      )}
                    </div>

                    <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
                      {heroItem.title}
                    </h1>

                    <p className="line-clamp-2 text-xs leading-relaxed text-white/80 sm:text-sm">
                      {heroItem.synopsisPtBr}
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openWatchModal(heroItem)}
                        className="flex min-h-[42px] items-center gap-2 rounded-xl bg-white px-5 text-xs font-bold text-black transition hover:bg-up sm:text-sm"
                      >
                        <Play size={15} fill="currentColor" />
                        <span>Assistir</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleSaveItem(heroItem)}
                        className={`flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold backdrop-blur-md hairline transition ${
                          heroSaved
                            ? 'bg-up text-black font-bold'
                            : 'bg-black/60 text-white hover:bg-white/15'
                        }`}
                      >
                        {heroSaved ? <Check size={14} /> : <Bookmark size={14} />}
                        <span>{heroSaved ? 'Salvo' : '+ Biblioteca'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Dynamic Category & Genre Jump Strip extracted strictly from installed addons */}
            {(availableCategories.length > 0 || availableGenres.length > 0) && (
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto px-4 md:px-6">
                <button
                  type="button"
                  onClick={() =>
                    openDiscoverWithFilters({ category: 'all', genre: 'Todos', addonId: 'all' })
                  }
                  className="min-h-[36px] shrink-0 rounded-xl bg-surface-2 px-3.5 text-xs font-semibold text-white hairline transition hover:bg-surface-3"
                >
                  Explorar Catálogo
                </button>

                {availableCategories.map((cat) => (
                  <button
                    key={`jump-cat-${cat}`}
                    type="button"
                    onClick={() =>
                      openDiscoverWithFilters({ category: cat, genre: 'Todos', addonId: 'all' })
                    }
                    className="min-h-[36px] shrink-0 rounded-xl bg-surface-1 px-3.5 text-xs font-medium text-text-2 hairline transition hover:bg-surface-2 hover:text-white"
                  >
                    {cat === 'Filme'
                      ? 'Filmes'
                      : cat === 'Série'
                        ? 'Séries'
                        : cat === 'Anime'
                          ? 'Animes'
                          : 'Ao Vivo'}
                  </button>
                ))}

                {availableGenres.slice(0, 12).map((genre) => (
                  <button
                    key={`jump-gen-${genre}`}
                    type="button"
                    onClick={() =>
                      openDiscoverWithFilters({ category: 'all', genre, addonId: 'all' })
                    }
                    className="min-h-[36px] shrink-0 rounded-xl bg-surface-1 px-3 text-xs font-medium text-text-3 hairline transition hover:bg-surface-2 hover:text-up"
                  >
                    {genre}
                  </button>
                ))}
              </div>
            )}

            {/* Loading Skeletons while Addon Catalogs load */}
            {loadingBoard && boardSections.length === 0 && (
              <div className="space-y-6 px-4 pt-4 md:px-6">
                {Array.from({ length: 2 }).map((_, rowIdx) => (
                  <div key={`b-skel-row-${rowIdx}`} className="space-y-3">
                    <div className="h-5 w-48 animate-pulse rounded bg-surface-2" />
                    <div className="flex gap-3 overflow-hidden">
                      {Array.from({ length: 7 }).map((__, colIdx) => (
                        <div
                          key={`b-skel-${rowIdx}-${colIdx}`}
                          className="aspect-[2/3] w-[148px] shrink-0 animate-pulse rounded-2xl bg-surface-1"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Dynamic Catalog Rows from Installed Addons */}
            <div className="space-y-7">
              {boardSections.map((sec) => (
                <StremioCatalogRow
                  key={sec.id}
                  title={sec.title}
                  subtitle={`${sec.items.length} títulos · ${sec.category}`}
                  items={sec.items}
                  savedIds={savedIds}
                  onSelect={(item) => openWatchModal(item)}
                  onToggleSave={toggleSaveItem}
                  onSeeAll={() =>
                    openDiscoverWithFilters({
                      category: sec.category,
                      genre: 'Todos',
                      addonId: sec.addonId,
                    })
                  }
                />
              ))}
            </div>
          </div>
        )}

      {/* STREMIO DISCOVER VIEW: CATEGORIES, GENRES & ADDON SOURCE GRID */}
      {localAddons.length > 0 && !isSearching && viewMode === 'discover' && (
        <section className="mx-auto max-w-7xl space-y-5 px-4 pt-6 md:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Descobrir</h1>
              <p className="text-xs text-text-3">
                Filtre por categoria, gênero e addon instalado.
              </p>
            </div>

            {catalogAddons.length > 1 && (
              <select
                value={addonSourceFilter}
                onChange={(e) => setAddonSourceFilter(e.target.value)}
                aria-label="Filtrar por addon"
                className="min-h-[38px] rounded-xl bg-surface-1 px-3 text-xs font-semibold text-white outline-none hairline"
              >
                <option value="all" className="bg-[#121216]">
                  Todos os Addons ({catalogAddons.length})
                </option>
                {catalogAddons.map((a) => (
                  <option key={a.id} value={a.id} className="bg-[#121216]">
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Category Filter Tabs */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            {(['all', ...availableCategories] as const).map((cat) => {
              const active = categoryFilter === cat;
              const label =
                cat === 'all'
                  ? 'Todos'
                  : cat === 'Filme'
                    ? 'Filmes'
                    : cat === 'Série'
                      ? 'Séries'
                      : cat === 'Anime'
                        ? 'Animes'
                        : 'Ao Vivo';
              return (
                <button
                  key={`disc-cat-${cat}`}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`min-h-[36px] shrink-0 rounded-xl px-3.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-up text-black font-bold'
                      : 'bg-surface-1 text-text-2 hairline hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Dynamic Genres Bar */}
          {availableGenres.length > 0 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setGenreFilter('Todos')}
                className={`min-h-[32px] shrink-0 rounded-lg px-3 text-[11px] font-semibold transition ${
                  genreFilter === 'Todos'
                    ? 'bg-white text-black font-bold'
                    : 'bg-surface-1 text-text-3 hairline hover:text-white'
                }`}
              >
                Todos os Gêneros
              </button>
              {availableGenres.map((genre) => {
                const active = genreFilter === genre;
                return (
                  <button
                    key={`disc-gen-${genre}`}
                    type="button"
                    onClick={() => setGenreFilter(genre)}
                    className={`min-h-[32px] shrink-0 rounded-lg px-3 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-white text-black font-bold'
                        : 'bg-surface-1 text-text-2 hairline hover:text-white'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          )}

          {(loadingBoard || loadingGenreItems) && discoverItems.length === 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={`disc-skel-${idx}`}
                  className="aspect-[2/3] animate-pulse rounded-2xl bg-surface-1"
                />
              ))}
            </div>
          ) : discoverItems.length === 0 ? (
            <div className="rounded-2xl bg-surface-1 p-8 text-center text-xs text-text-3 hairline">
              Nenhum título encontrado para esse filtro. Experimente selecionar outro gênero ou categoria.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
              {discoverItems.map((item) => {
                const isSaved = savedIds.has(item.id);
                return (
                  <article key={`disc-item-${item.id}`} className="space-y-1.5">
                    <AiCinemaPoster item={item} compact onClick={() => openWatchModal(item)} />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openWatchModal(item)}
                        className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl bg-surface-2 px-2 text-[11px] font-semibold text-white hairline transition hover:bg-white hover:text-black"
                      >
                        <Play size={11} fill="currentColor" />
                        <span>Assistir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSaveItem(item)}
                        className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl hairline ${
                          isSaved ? 'bg-up text-black' : 'bg-surface-1 text-text-2 hover:text-white'
                        }`}
                      >
                        {isSaved ? <Check size={13} /> : <Bookmark size={13} />}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* DETAIL & PLAYER MODAL */}
      {previewItem && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center overflow-y-auto bg-black/88 p-3 backdrop-blur-sm sm:p-5"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="my-auto w-full max-w-4xl overflow-hidden rounded-2xl bg-[#121216] shadow-2xl hairline"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Modal Header (clean unboxed metadata separated by middle dot) */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 hairline-b">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-white sm:text-base">
                  {previewItem.title}
                </h2>
                <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-text-3">
                  <span>{previewItem.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{previewItem.releaseYear}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{previewItem.genre}</span>
                  {itemMeta?.runtime && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{itemMeta.runtime}</span>
                    </>
                  )}
                  {itemMeta?.imdbRating && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-0.5 text-amber-300">
                        <Star size={10} fill="currentColor" />
                        {itemMeta.imdbRating}
                      </span>
                    </>
                  )}
                  {previewItem.sourceAddonName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-up">{previewItem.sourceAddonName}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleSaveItem(previewItem)}
                  className={`flex min-h-[36px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold touch-manipulation transition ${
                    previewSaved
                      ? 'bg-up text-black'
                      : 'bg-surface-2 text-white hairline hover:bg-surface-3'
                  }`}
                >
                  {previewSaved ? <Check size={14} /> : <Bookmark size={14} />}
                  <span>{previewSaved ? 'Salvo' : 'Salvar'}</span>
                </button>

                <button
                  type="button"
                  aria-label="Fechar player"
                  onClick={() => setPreviewItem(null)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-2 touch-manipulation hover:bg-white/10 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Player Stage */}
            <CinemaTrailerFrame
              key={`modal-${previewItem.id}-${modalStreamMode}-${selectedLocalStream?.id || 'none'}-${localRenderOverride}-${episodeSeason}-${episodeNumber}-${previewItem.trailerYoutubeId || previewItem.directVideoUrl || previewItem.imdbId || 'art'}`}
              addonUrl={activeLocalIframeUrl}
              youtubeId={
                activeLocalYoutubeId ||
                (modalStreamMode === 'youtube' ? previewItem.trailerYoutubeId : undefined)
              }
              imdbId={previewItem.imdbId}
              videoUrl={
                activeLocalVideoUrl ||
                (modalStreamMode === 'mp4'
                  ? previewItem.directVideoUrl
                  : !activeLocalIframeUrl &&
                      !activeLocalYoutubeId &&
                      !activeLocalP2pMagnet &&
                      !activeLocalP2pInfoHash &&
                      !previewItem.trailerYoutubeId
                    ? previewItem.directVideoUrl
                    : undefined)
              }
              isHlsStream={activeLocalIsHls}
              p2pMagnetUri={activeLocalP2pMagnet}
              p2pInfoHash={activeLocalP2pInfoHash}
              p2pFileIdx={activeLocalP2pFileIdx}
              p2pTrackers={activeLocalP2pTrackers}
              subtitles={activeLocalSubtitles}
              title={previewItem.title}
              autoPlay
              initialMuted={false}
              showControls
              backdropUrl={previewItem.backdropUrl}
              coverImageUrl={previewItem.coverImageUrl}
              onRequestSwitchServer={
                modalStreamMode === 'local_addon' ? handleCycleAddonSource : undefined
              }
              className="aspect-video w-full"
            />

            {/* Stream Sources, Episodes, Metadata & Watch Party */}
            <div className="space-y-4 p-4 sm:p-5">
              {/* Stream Selection Strip */}
              <div className="space-y-2.5 rounded-2xl bg-surface-1 p-3 hairline">
                <div className="flex flex-wrap items-center gap-1.5">
                  {previewItem.trailerYoutubeId && (
                    <button
                      type="button"
                      onClick={() => {
                        userPinnedStreamModeRef.current = true;
                        setModalStreamMode('youtube');
                      }}
                      className={`min-h-[34px] rounded-xl px-3 text-[11px] font-semibold transition ${
                        modalStreamMode === 'youtube'
                          ? 'bg-white text-black font-bold'
                          : 'bg-surface-2 text-text-2 hairline hover:text-white'
                      }`}
                    >
                      Trailer Oficial YouTube
                    </button>
                  )}

                  {previewItem.directVideoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        userPinnedStreamModeRef.current = true;
                        setModalStreamMode('mp4');
                      }}
                      className={`min-h-[34px] rounded-xl px-3 text-[11px] font-semibold transition ${
                        modalStreamMode === 'mp4'
                          ? 'bg-up text-black font-bold'
                          : 'bg-surface-2 text-text-2 hairline hover:text-white'
                      }`}
                    >
                      Stream Direto
                    </button>
                  )}

                  {hasAnyPtBrStreamInModal && localStreams.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setModalOnlyPtBrStreams((v) => !v)}
                      className={`flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 text-[11px] font-bold transition ${
                        modalOnlyPtBrStreams
                          ? 'bg-up text-black'
                          : 'bg-surface-2 text-up hairline hover:bg-surface-3'
                      }`}
                    >
                      <Languages size={12} />
                      <span>{modalOnlyPtBrStreams ? 'Só PT-BR ✓' : 'Filtrar PT-BR'}</span>
                    </button>
                  )}

                  {modalDisplayedStreams.map((ls) =>
                    ls.externalUrl && !ls.url && !ls.ytId ? (
                      <a
                        key={ls.id}
                        href={ls.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] max-w-[240px] items-center gap-1.5 truncate rounded-xl bg-surface-2 px-3 text-[11px] font-semibold text-white hairline hover:text-up"
                      >
                        {ls.isDubbedPtBr && (
                          <span className="shrink-0 font-black text-up">PT-BR</span>
                        )}
                        <span className="truncate">
                          {ls.addonName}: {ls.title}
                        </span>
                        <ExternalLink size={11} className="shrink-0" />
                      </a>
                    ) : (
                      <button
                        key={ls.id}
                        type="button"
                        onClick={() => {
                          userPinnedStreamModeRef.current = true;
                          setSelectedLocalStream(ls);
                          setLocalRenderOverride('auto');
                          setModalStreamMode('local_addon');
                        }}
                        className={`inline-flex min-h-[34px] max-w-[250px] items-center gap-1.5 truncate rounded-xl px-3 text-[11px] font-semibold transition ${
                          modalStreamMode === 'local_addon' && selectedLocalStream?.id === ls.id
                            ? 'bg-up text-black font-bold'
                            : 'bg-surface-2 text-text-2 hairline hover:text-white'
                        }`}
                      >
                        {ls.isDubbedPtBr && (
                          <span className="shrink-0 font-black">
                            PT-BR
                          </span>
                        )}
                        {ls.playbackMode === 'p2p' && (
                          <span className="shrink-0 text-[10px] font-bold opacity-80">P2P</span>
                        )}
                        <span className="truncate">
                          {ls.addonName}: {ls.title}
                        </span>
                      </button>
                    )
                  )}

                  {modalStreamMode === 'local_addon' && selectedLocalStream?.url && (
                    <button
                      type="button"
                      onClick={() =>
                        setLocalRenderOverride((cur) =>
                          cur === 'video' || (cur === 'auto' && activeLocalIsVideo)
                            ? 'iframe'
                            : 'video'
                        )
                      }
                      className="min-h-[34px] rounded-xl bg-surface-2 px-2.5 text-[11px] font-semibold text-text-2 hairline hover:text-white"
                    >
                      {activeLocalIsVideo ? 'Modo: Player HLS/MP4' : 'Modo: Embed'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setAddonManagerOpen(true)}
                    className="flex min-h-[34px] items-center gap-1.5 rounded-xl bg-surface-2 px-3 text-[11px] font-semibold text-up hairline hover:bg-surface-3"
                  >
                    <Package size={12} />
                    <span>
                      {loadingLocalStreams
                        ? 'Buscando fontes…'
                        : `Addons (${localAddons.length})`}
                    </span>
                  </button>
                </div>

                {loadingLocalStreams && localAddons.length > 0 && (
                  <p className="text-[11px] text-up">
                    Consultando seus addons para este título…
                  </p>
                )}

                {!loadingLocalStreams && localAddons.length > 0 && localStreams.length === 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-text-3">
                      {addonStreamDiagnostic ||
                        'Nenhuma fonte reproduzível encontrada nos addons conectados para este título/episódio.'}
                    </p>

                    {addonReports.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {addonReports.map((rep) => {
                          const statusLabel =
                            rep.outcome === 'auth'
                              ? `Exige conta/token (HTTP ${rep.httpStatus || 401})`
                              : rep.outcome === 'catalog_only'
                                ? 'Apenas catálogo'
                                : rep.outcome === 'cors'
                                  ? 'Bloqueado (CORS/offline)'
                                  : rep.outcome === 'http_blocked'
                                    ? 'Só HTTP inseguro'
                                    : rep.outcome === 'p2p_invalid'
                                      ? 'Torrent inválido'
                                      : rep.outcome === 'not_found'
                                        ? 'Não encontrado (404)'
                                        : rep.outcome === 'no_id'
                                          ? 'Sem ID IMDb/TMDB'
                                          : '0 fontes neste título';
                          const toneClass =
                            rep.outcome === 'auth'
                              ? 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                              : rep.outcome === 'cors' || rep.outcome === 'http_blocked'
                                ? 'bg-down/10 text-down border-down/25'
                                : 'bg-surface-2 text-text-3 border-white/10';
                          return (
                            <div
                              key={`rep-${rep.id}`}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] ${toneClass}`}
                            >
                              <span className="font-semibold text-white/90">{rep.name}</span>
                              <span>· {statusLabel}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {authFailedAddons.length > 0 && (
                      <div className="space-y-2 rounded-xl bg-amber-500/10 p-3 text-[11px] text-amber-100 hairline">
                        <div className="flex flex-wrap items-center gap-2">
                          {authFailedAddons.map((af) => (
                            <div key={`cfg-${af.id}`} className="flex flex-wrap items-center gap-1.5">
                              {af.configureUrl && (
                                <a
                                  href={af.configureUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-bold text-black hover:bg-amber-300"
                                >
                                  <ExternalLink size={11} />
                                  <span>Abrir /configure de {af.name}</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAddonId(af.id);
                                  setEditingAddonUrl(af.manifestUrl);
                                  setAddonError('');
                                }}
                                className="inline-flex min-h-[30px] items-center rounded-lg bg-surface-2 px-2.5 text-[11px] font-semibold text-white hairline hover:bg-surface-3"
                              >
                                Atualizar Link manifest.json
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveLocalAddon(af.id)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-down/15 px-2.5 text-[11px] font-semibold text-down hover:bg-down/25"
                              >
                                <Trash2 size={11} />
                                <span>Remover</span>
                              </button>
                            </div>
                          ))}
                        </div>

                        {editingAddonId && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <input
                              value={editingAddonUrl}
                              onChange={(e) => setEditingAddonUrl(e.target.value)}
                              placeholder="Cole o novo link .../manifest.json gerado após /configure"
                              className="min-w-[200px] flex-1 rounded-lg bg-black/50 px-3 py-1.5 text-[11px] text-white outline-none hairline placeholder:text-text-3"
                            />
                            <button
                              type="button"
                              disabled={updatingAddonBusy || !editingAddonUrl.trim()}
                              onClick={() =>
                                void handleUpdateAddonManifestUrl(editingAddonId, editingAddonUrl)
                              }
                              className="min-h-[30px] rounded-lg bg-up px-3 text-[11px] font-bold text-black disabled:opacity-45"
                            >
                              {updatingAddonBusy ? 'Salvando…' : 'Salvar e Recarregar'}
                            </button>
                          </div>
                        )}
                        {addonError && <p className="text-[11px] text-down">{addonError}</p>}
                      </div>
                    )}
                  </div>
                )}

                {hasP2pOnlyStreams && localStreams.length === 0 && (
                  <p className="text-[11px] text-amber-300/90">
                    Torrent sem hash/magnet válido neste retorno. Tente outro addon ou fonte.
                  </p>
                )}

                {/* Season & Episode Selector for Series / Anime */}
                {(previewItem.category === 'Série' || previewItem.category === 'Anime') && (
                  <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label className="flex items-center gap-1.5 text-text-3">
                        <span>Temporada</span>
                        <select
                          value={episodeSeason}
                          onChange={(e) => {
                            const nextS = Number(e.target.value) || 1;
                            setEpisodeSeason(nextS);
                            setEpisodeNumber(1);
                          }}
                          className="h-8 rounded-lg bg-surface-2 px-2.5 text-xs font-semibold text-white outline-none hairline"
                        >
                          {(seasonsFromMeta.length > 0
                            ? seasonsFromMeta
                            : Array.from({ length: 15 }, (_, idx) => idx + 1)
                          ).map((s) => (
                            <option key={s} value={s} className="bg-[#121216] text-white">
                              T{s}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex items-center gap-1.5 text-text-3">
                        <span>Episódio</span>
                        <select
                          value={episodeNumber}
                          onChange={(e) => setEpisodeNumber(Number(e.target.value) || 1)}
                          className="h-8 max-w-[240px] rounded-lg bg-surface-2 px-2.5 text-xs font-semibold text-white outline-none hairline"
                        >
                          {(episodesInSelectedSeason.length > 0
                            ? episodesInSelectedSeason.map((ep) => ({
                                num: ep.episode,
                                label: `Ep ${ep.episode} · ${ep.title}`,
                              }))
                            : Array.from({ length: 40 }, (_, idx) => ({
                                num: idx + 1,
                                label: `Ep ${idx + 1}`,
                              }))
                          ).map((ep) => (
                            <option key={ep.num} value={ep.num} className="bg-[#121216] text-white">
                              {ep.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      {loadingItemMeta && (
                        <span className="text-[11px] text-text-3">Carregando episódios…</span>
                      )}
                    </div>

                    {episodesInSelectedSeason.length > 0 && (
                      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                        {episodesInSelectedSeason.map((ep) => {
                          const active = ep.episode === episodeNumber;
                          return (
                            <button
                              key={`ep-card-${ep.id}`}
                              type="button"
                              onClick={() => setEpisodeNumber(ep.episode)}
                              className={`flex w-[180px] shrink-0 items-center gap-2 rounded-xl p-2 text-left transition hairline ${
                                active
                                  ? 'bg-up text-black'
                                  : 'bg-surface-2 text-white hover:bg-surface-3'
                              }`}
                            >
                              {ep.thumbnail ? (
                                <img
                                  src={ep.thumbnail}
                                  alt={ep.title}
                                  referrerPolicy="no-referrer"
                                  className="h-10 w-16 shrink-0 rounded-lg object-cover bg-black"
                                />
                              ) : (
                                <div className="flex h-10 w-12 shrink-0 items-center justify-center rounded-lg bg-black/30 text-[11px] font-bold">
                                  E{ep.episode}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-[10px] font-bold opacity-80">
                                  T{ep.season} · Ep {ep.episode}
                                </div>
                                <div className="truncate text-[11px] font-semibold">{ep.title}</div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs leading-relaxed text-text-2 sm:text-sm">
                  {previewItem.synopsisPtBr}
                </p>
                {itemMeta?.cast && itemMeta.cast.length > 0 && (
                  <p className="text-[11px] text-text-3">
                    <span className="font-semibold text-white/80">Elenco:</span>{' '}
                    {itemMeta.cast.join(', ')}
                  </p>
                )}
              </div>

              {/* Action Row */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewItem;
                    const chosenUrl =
                      selectedLocalStream?.url ||
                      target.directVideoUrl ||
                      (selectedLocalStream?.ytId
                        ? `https://www.youtube.com/watch?v=${selectedLocalStream.ytId}`
                        : target.trailerYoutubeId
                          ? `https://www.youtube.com/watch?v=${target.trailerYoutubeId}`
                          : undefined);
                    setPreviewItem(null);
                    onOpenWatchParty(
                      'cinema',
                      `SYNQ Cinema · ${target.title}`,
                      chosenUrl,
                      true
                    );
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-surface-2 px-4 text-xs font-semibold text-white hairline touch-manipulation transition hover:bg-surface-3"
                >
                  <Users size={14} className="text-up" />
                  <span>Watch Party SYNQ</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CLIENT-ONLY STREMIO / M3U / JSON ADDON MANAGER MODAL */}
      {addonManagerOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setAddonManagerOpen(false)}
        >
          <div
            className="w-full max-w-lg space-y-4 rounded-2xl bg-[#121216] p-5 shadow-2xl hairline"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 hairline-b">
              <div className="flex items-center gap-2">
                <Package size={16} className="text-up" />
                <h2 className="text-sm font-bold text-white">Gerenciar Addons</h2>
              </div>
              <button
                type="button"
                aria-label="Fechar gerenciador de addons"
                onClick={() => setAddonManagerOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-text-2 hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            {!addonDisclaimerAccepted && (
              <div className="space-y-2.5 rounded-xl bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100 hairline">
                <div className="flex items-center gap-1.5 font-bold text-amber-300">
                  <ShieldAlert size={14} />
                  Termo de Responsabilidade Local
                </div>
                <p className="text-[11px] text-amber-100/90">
                  Addons <strong>Stremio</strong> (<code>manifest.json</code>, <code>stremio://</code>),
                  listas <strong>M3U / M3U8</strong> e feeds <strong>JSON</strong> rodam exclusivamente no seu
                  navegador via <strong>https://</strong>, sem proxy pelos servidores da SYNQ.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    saveLocalAddonDisclaimerAccepted();
                    setAddonDisclaimerAccepted(true);
                    setAddonError('');
                  }}
                  className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-up px-3 text-[11px] font-bold text-black"
                >
                  <Check size={13} />
                  <span>Li e assumo a responsabilidade</span>
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleInstallLocalAddon(e)} className="space-y-2.5">
              <label className="block text-xs font-semibold text-text-2">
                Instalar via URL (manifest.json, stremio://, .m3u/.m3u8 ou .json)
              </label>
              <div className="flex gap-2">
                <input
                  value={addonUrlInput}
                  onChange={(e) => setAddonUrlInput(e.target.value)}
                  disabled={!addonDisclaimerAccepted || addonBusy}
                  placeholder="https://addon.com/manifest.json"
                  className="flex-1 rounded-xl bg-surface-2 px-3.5 py-2.5 text-xs text-white outline-none placeholder:text-text-3 hairline disabled:opacity-45"
                />
                <button
                  type="submit"
                  disabled={!addonDisclaimerAccepted || addonBusy || !addonUrlInput.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-up px-4 text-xs font-bold text-black disabled:opacity-40"
                >
                  <Plus size={14} />
                  <span>{addonBusy ? 'Detectando…' : 'Instalar'}</span>
                </button>
              </div>
              {addonError && <p className="text-[11px] text-down">{addonError}</p>}
              {addonSuccessMessage && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-up/15 px-3 py-2 text-[11px] font-semibold text-up hairline">
                  <span>{addonSuccessMessage}</span>
                  <Check size={13} className="shrink-0" />
                </div>
              )}
            </form>

            {localAddons.length > 0 && !localAddons.some((a) => a.catalogs.length > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-1 px-3 py-2.5 text-[11px] text-text-2 hairline">
                <span>Seus addons não têm catálogo visual?</span>
                <button
                  type="button"
                  disabled={installingCinemeta}
                  onClick={() => void handleInstallBaseCatalog()}
                  className="inline-flex items-center gap-1 rounded-lg bg-up px-2.5 py-1 text-[11px] font-bold text-black disabled:opacity-50"
                >
                  <Film size={12} />
                  <span>{installingCinemeta ? 'Instalando…' : 'Instalar Cinemeta'}</span>
                </button>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-text-2">
                <span>Addons Instalados ({localAddons.length})</span>
                {localAddons.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLocalAddons((prev) => [...prev])}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-up hover:underline"
                  >
                    <RefreshCw size={11} />
                    <span>Recarregar</span>
                  </button>
                )}
              </div>

              {localAddons.length === 0 ? (
                <p className="rounded-xl bg-surface-1 px-3 py-5 text-center text-[11px] text-text-3 hairline">
                  Nenhum addon instalado. Cole o link acima para começar.
                </p>
              ) : (
                <div className="max-h-64 space-y-2.5 overflow-y-auto">
                  {localAddons.map((addon) => {
                    const configureHref =
                      addon.kind === 'stremio' ? getAddonConfigureUrl(addon.manifestUrl) : null;
                    const isEditing = editingAddonId === addon.id;
                    const capabilities: string[] = [];
                    if (addon.catalogs.length > 0) {
                      capabilities.push(`Catálogo (${addon.catalogs.length})`);
                    }
                    if (addon.hasStreamResource) capabilities.push('Stream');
                    if (addon.hasMetaResource) capabilities.push('Meta');

                    return (
                      <div
                        key={addon.id}
                        className="space-y-2 rounded-xl bg-surface-1 px-3 py-2.5 hairline"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="truncate font-semibold text-white">
                                {sanitizeRenderText(addon.name)}
                              </span>
                              <span className="text-[10px] font-bold uppercase text-up">
                                {addon.kind === 'm3u'
                                  ? 'M3U/HLS'
                                  : addon.kind === 'json'
                                    ? 'JSON'
                                    : 'STREMIO'}
                              </span>
                              {capabilities.length > 0 && (
                                <span className="text-[10px] text-text-3">
                                  · {capabilities.join(' · ')}
                                </span>
                              )}
                              {addon.configurationRequired && (
                                <span className="text-[10px] font-semibold text-amber-300">
                                  · Requer /configure
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10px] text-text-3">
                              {addon.manifestUrl}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {configureHref && (
                              <a
                                href={configureHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-surface-2 px-2 text-[10px] font-semibold text-amber-300 hairline hover:bg-surface-3"
                              >
                                <ExternalLink size={11} />
                                <span>/configure</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingAddonId(null);
                                  setEditingAddonUrl('');
                                } else {
                                  setEditingAddonId(addon.id);
                                  setEditingAddonUrl(addon.manifestUrl);
                                }
                              }}
                              className="h-8 rounded-lg bg-surface-2 px-2 text-[10px] font-semibold text-text-2 hairline hover:text-white"
                            >
                              {isEditing ? 'Cancelar' : 'Editar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveLocalAddon(addon.id)}
                              aria-label={`Remover addon ${addon.name}`}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-3 hover:bg-down/15 hover:text-down"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        {isEditing && (
                          <div className="flex gap-2">
                            <input
                              value={editingAddonUrl}
                              onChange={(e) => setEditingAddonUrl(e.target.value)}
                              placeholder="Cole o link manifest.json gerado em /configure"
                              className="flex-1 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[11px] text-white outline-none hairline placeholder:text-text-3"
                            />
                            <button
                              type="button"
                              disabled={updatingAddonBusy || !editingAddonUrl.trim()}
                              onClick={() =>
                                void handleUpdateAddonManifestUrl(addon.id, editingAddonUrl)
                              }
                              className="rounded-lg bg-up px-3 text-[11px] font-bold text-black disabled:opacity-45"
                            >
                              {updatingAddonBusy ? 'Salvando…' : 'Salvar'}
                            </button>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1">
                          {ADDON_PRESET_TAGS.map((tag) => {
                            const active = (addon.tags || []).includes(tag);
                            return (
                              <button
                                key={`${addon.id}-${tag}`}
                                type="button"
                                onClick={() => handleToggleAddonTag(addon.id, tag)}
                                className={`rounded-lg px-2 py-0.5 text-[10px] font-semibold transition ${
                                  active
                                    ? 'bg-up text-black font-bold'
                                    : 'bg-surface-2 text-text-3 hover:text-white'
                                }`}
                              >
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
