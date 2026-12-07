import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  ExternalLink,
  Info,
  Languages,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Tv,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { type AuthUser, updateUserSettings } from '@/store';
import { getAuthToken } from '@/services/cloudSync';
import { fetchDirectCinemaCatalogFallback } from '@/services/cinemaClientFallback';
import { sanitizeExternalUrl } from '@/utils/format';
import {
  sanitizeRenderText,
  sanitizeStrictHttpsAddonUrl,
} from '@/utils/sanitize';
import {
  ADDON_PRESET_TAGS,
  type AddonQueryReport,
  type LocalAddonEntry,
  type LocalAddonStream,
  fetchUserAddonsCatalogPreview,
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

interface CatalogRowState {
  items: CinemaCandidate[];
  totalCount: number;
  hasNextPage: boolean;
  cursor?: string;
  page: number;
  loading: boolean;
  loadingMore: boolean;
}

const INITIAL_ROW_STATE: CatalogRowState = {
  items: [],
  totalCount: 0,
  hasNextPage: true,
  cursor: undefined,
  page: 1,
  loading: true,
  loadingMore: false,
};

function readInitialSavedCinema(user: AuthUser): CinemaCandidate[] {
  const map = new Map<string, CinemaCandidate>();
  const addItems = (raw: unknown) => {
    if (!Array.isArray(raw)) return;
    for (const entry of raw) {
      if (entry && typeof entry === 'object' && typeof (entry as CinemaCandidate).id === 'string' && typeof (entry as CinemaCandidate).title === 'string') {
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

async function readJsonSafe<T>(
  res: Response
): Promise<{ data: (T & { error?: string }) | null; isHtml: boolean }> {
  try {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const raw = await res.text();
    const trimmed = raw.trim();
    if (!trimmed) return { data: null, isHtml: ct.includes('text/html') };
    if (ct.includes('text/html') || /^<!doctype\s+html|^<html[\s>]/i.test(trimmed)) {
      return { data: null, isHtml: true };
    }
    return { data: JSON.parse(trimmed) as T & { error?: string }, isHtml: false };
  } catch {
    return { data: null, isHtml: false };
  }
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatOfferLabel(type: CinemaWatchOffer['type']): string {
  if (type === 'free') return 'Grátis';
  if (type === 'ads') return 'Grátis c/ Anúncios';
  if (type === 'rent') return 'Aluguel';
  return 'Catálogo';
}

type ModalStreamMode = 'youtube' | 'mp4' | 'local_addon';

interface HorizontalRowProps {
  title: string;
  subtitle?: string;
  items: CinemaCandidate[];
  loading?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSelect: (item: CinemaCandidate) => void;
  isVotingRow?: boolean;
  userId: string;
  votingId: string | null;
  savedIds: Set<string>;
  onToggleSave: (item: CinemaCandidate) => void;
  onVote?: (id: string) => void;
  maxVotesInRound?: number;
}

function HorizontalCinemaRow({
  title,
  subtitle,
  items,
  loading,
  hasMore,
  loadingMore,
  onLoadMore,
  onSelect,
  isVotingRow = false,
  userId,
  votingId,
  savedIds,
  onToggleSave,
  onVote,
  maxVotesInRound = 0,
}: HorizontalRowProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByDir = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.72), behavior: 'smooth' });
  };

  if (!loading && items.length === 0) return null;

  return (
    <section className="group/row relative space-y-2.5">
      <div className="flex items-end justify-between gap-3 px-4 md:px-6">
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-tight text-white sm:text-lg">{title}</h2>
          {subtitle && <p className="truncate text-[11px] text-text-3">{subtitle}</p>}
        </div>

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

      <div
        ref={scrollerRef}
        className="no-scrollbar flex flex-nowrap gap-2.5 overflow-x-auto scroll-smooth snap-x px-4 pb-1 sm:gap-3 md:px-6"
      >
        {loading && items.length === 0
          ? Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={`skel-${idx}`}
                className="aspect-[2/3] w-[136px] shrink-0 animate-pulse rounded-2xl bg-surface-1 sm:w-[156px] md:w-[172px]"
              />
            ))
          : items.map((item) => {
              const userVoted = item.voterIds.includes(userId);
              const isSaved = savedIds.has(item.id);
              const isLeader = isVotingRow && maxVotesInRound > 0 && item.votesCount === maxVotesInRound;

              return (
                <article
                  key={item.id}
                  className="w-[136px] shrink-0 snap-start space-y-1.5 sm:w-[156px] md:w-[172px]"
                >
                  <div className="relative">
                    <AiCinemaPoster item={item} compact onClick={() => onSelect(item)} />
                    {isLeader && (
                      <span className="pointer-events-none absolute left-2 top-8 z-10 rounded bg-up px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-black shadow">
                        Líder
                      </span>
                    )}
                  </div>

                  {isVotingRow && onVote ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={votingId !== null}
                        onClick={() => onVote(item.id)}
                        className={`flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-xl px-2 text-[11px] font-bold touch-manipulation transition ${
                          userVoted
                            ? 'bg-up text-black'
                            : 'bg-surface-2 text-white hairline hover:bg-surface-3'
                        } disabled:opacity-50`}
                      >
                        {userVoted ? <Check size={12} /> : <Vote size={12} />}
                        <span>{userVoted ? 'Votado' : 'Votar'}</span>
                        <span className="font-mono tabular-nums">· {item.votesCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleSave(item)}
                        aria-label={isSaved ? 'Remover dos salvos' : 'Salvar filme'}
                        title={isSaved ? 'Salvo na sua lista' : 'Salvar na sua lista'}
                        className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl hairline touch-manipulation transition ${
                          isSaved ? 'bg-up text-black' : 'bg-surface-1 text-text-2 hover:text-white'
                        }`}
                      >
                        {isSaved ? <Check size={13} /> : <Bookmark size={13} />}
                      </button>
                    </div>
                  ) : (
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
                        title={isSaved ? 'Salvo na Minha Lista' : 'Salvar na Minha Lista'}
                        aria-label={isSaved ? `Remover ${item.title} dos salvos` : `Salvar ${item.title}`}
                        className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl hairline touch-manipulation transition ${
                          isSaved
                            ? 'bg-up text-black'
                            : 'bg-surface-1 text-text-2 hover:bg-surface-2 hover:text-white'
                        }`}
                      >
                        {isSaved ? <Check size={13} /> : <Bookmark size={13} />}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}

        {hasMore && onLoadMore && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
            className="flex aspect-[2/3] w-[124px] shrink-0 snap-start flex-col items-center justify-center gap-2 rounded-2xl bg-surface-1 px-3 text-center text-xs font-bold text-text-2 hairline touch-manipulation transition hover:bg-surface-2 hover:text-white disabled:opacity-50 sm:w-[140px]"
          >
            <RefreshCw size={18} className={loadingMore ? 'animate-spin text-up' : 'text-up'} />
            <span>{loadingMore ? 'Carregando…' : 'Carregar mais'}</span>
          </button>
        )}
      </div>
    </section>
  );
}

export function CinemaView({ user, onOpenWatchParty }: CinemaViewProps) {
  const [cinemaState, setCinemaState] = useState<CinemaState | null>(null);
  const [curating, setCurating] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [nominatingId, setNominatingId] = useState<string | null>(null);
  const [resolvingTrailerId, setResolvingTrailerId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [previewItem, setPreviewItem] = useState<CinemaCandidate | null>(null);
  const [modalStreamMode, setModalStreamMode] = useState<ModalStreamMode>('youtube');
  const [episodeSeason, setEpisodeSeason] = useState(1);
  const [episodeNumber, setEpisodeNumber] = useState(1);
  const [localAddons, setLocalAddons] = useState<LocalAddonEntry[]>(() => readLocalAddons());
  const [addonManagerOpen, setAddonManagerOpen] = useState(false);
  const [addonDisclaimerAccepted, setAddonDisclaimerAccepted] = useState<boolean>(() =>
    readLocalAddonDisclaimerAccepted()
  );
  const [addonUrlInput, setAddonUrlInput] = useState('');
  const [addonBusy, setAddonBusy] = useState(false);
  const [addonError, setAddonError] = useState('');
  const [addonSuccessMessage, setAddonSuccessMessage] = useState('');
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
  const [userAddonsCatalog, setUserAddonsCatalog] = useState<CinemaCandidate[]>([]);
  const [loadingUserAddonsCatalog, setLoadingUserAddonsCatalog] = useState(false);
  const [addonLangFilter, setAddonLangFilter] = useState<'all' | 'ptbr' | 'orig'>('all');
  const [addonGenreFilter, setAddonGenreFilter] = useState<string>('Todos');
  const [addonSourceFilter, setAddonSourceFilter] = useState<string>('all');
  const [modalOnlyPtBrStreams, setModalOnlyPtBrStreams] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [savedItems, setSavedItems] = useState<CinemaCandidate[]>(() =>
    readInitialSavedCinema(user)
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'Grátis' | 'Meus Addons' | CinemaCategory>('all');
  const [preferDubbedPtBr, setPreferDubbedPtBr] = useState(true);
  const [heroSlideIdx, setHeroSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const [liveRow, setLiveRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [freeRow, setFreeRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [moviesRow, setMoviesRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [seriesRow, setSeriesRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [animesRow, setAnimesRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [searchRow, setSearchRow] = useState<CatalogRowState>({ ...INITIAL_ROW_STATE, loading: false });

  const recoveredIdsRef = useRef<Set<string>>(new Set());
  const legacyHydratedRef = useRef<Set<string>>(new Set());
  const userPinnedStreamModeRef = useRef(false);
  const myListSectionRef = useRef<HTMLDivElement | null>(null);
  const myAddonsSectionRef = useRef<HTMLDivElement | null>(null);

  // Hardware Back support closes Cinema modals instead of leaving the page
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

  const savedIds = new Set(savedItems.map((s) => s.id));

  const toggleSaveItem = (item: CinemaCandidate) => {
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
          ? `"${item.title}" removido da sua lista.`
          : `"${item.title}" salvo na sua lista!`
      );
      window.setTimeout(() => setSaveNotice(''), 2600);
      return next;
    });
  };

  const buildAuthHeaders = (): HeadersInit => {
    const token = getAuthToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  };

  const fetchCinemaState = async (silent = false) => {
    try {
      const res = await fetch('/api/cinema/state', { headers: buildAuthHeaders() });
      const { data, isHtml } = await readJsonSafe<{ state?: CinemaState }>(res);
      if (isHtml) return;
      if (!res.ok || !data?.state) {
        if (!silent) {
          setError(data?.error || `Não foi possível carregar o Cinema IA (HTTP ${res.status}).`);
        }
        return;
      }
      setError('');
      setCinemaState(data.state);
    } catch {
      if (!silent) setError('Sem conexão com o servidor do SYNQ Cinema.');
    }
  };

  const loadCategoryStrip = async (
    category: 'all' | 'Grátis' | CinemaCategory,
    setState: React.Dispatch<React.SetStateAction<CatalogRowState>>,
    opts: { q?: string; page: number; cursor?: string; append: boolean; dubbedFirst?: boolean }
  ) => {
    setState((prev) => ({
      ...prev,
      loading: !opts.append,
      loadingMore: opts.append,
    }));

    try {
      const params = new URLSearchParams({
        category,
        page: String(opts.page),
      });
      if (opts.q?.trim()) params.set('q', opts.q.trim());
      if (opts.cursor) params.set('cursor', opts.cursor);

      let items: CinemaCandidate[] = [];
      let totalCount = 0;
      let hasNextPage = false;
      let nextCursor: string | undefined;

      try {
        const res = await fetch(`/api/cinema/catalog?${params.toString()}`);
        const { data, isHtml } = await readJsonSafe<{
          items?: CinemaCandidate[];
          totalCount?: number;
          hasNextPage?: boolean;
          nextCursor?: string;
        }>(res);

        if (res.ok && !isHtml && data && Array.isArray(data.items)) {
          items = data.items;
          totalCount = data.totalCount || items.length;
          hasNextPage = Boolean(data.hasNextPage);
          nextCursor = data.nextCursor;
        } else {
          const fb = await fetchDirectCinemaCatalogFallback({
            query: opts.q,
            category,
            page: opts.page,
          });
          items = fb.items;
          totalCount = fb.totalCount;
          hasNextPage = fb.hasNextPage;
        }
      } catch {
        const fb = await fetchDirectCinemaCatalogFallback({
          query: opts.q,
          category,
          page: opts.page,
        });
        items = fb.items;
        totalCount = fb.totalCount;
        hasNextPage = fb.hasNextPage;
      }

      if (opts.dubbedFirst ?? preferDubbedPtBr) {
        items = [...items].sort((a, b) => Number(Boolean(b.dubbedPtBr)) - Number(Boolean(a.dubbedPtBr)));
      }

      setState((prev) => {
        const seen = new Set(opts.append ? prev.items.map((x) => x.id) : []);
        const nextItems = opts.append
          ? [...prev.items, ...items.filter((x) => !seen.has(x.id))]
          : items;
        return {
          items: nextItems,
          totalCount: totalCount || prev.totalCount,
          hasNextPage,
          cursor: nextCursor,
          page: opts.page,
          loading: false,
          loadingMore: false,
        };
      });
    } catch {
      setState((prev) => ({ ...prev, loading: false, loadingMore: false }));
    }
  };

  useEffect(() => {
    void fetchCinemaState(false);
    const pollTimer = window.setInterval(() => {
      void fetchCinemaState(true);
    }, 20_000);
    return () => window.clearInterval(pollTimer);
  }, []);

  useEffect(() => {
    void loadCategoryStrip('Ao Vivo', setLiveRow, { page: 1, append: false, dubbedFirst: true });
    void loadCategoryStrip('Grátis', setFreeRow, { page: 1, append: false, dubbedFirst: preferDubbedPtBr });
    void loadCategoryStrip('Filme', setMoviesRow, { page: 1, append: false, dubbedFirst: preferDubbedPtBr });
    void loadCategoryStrip('Série', setSeriesRow, { page: 1, append: false, dubbedFirst: preferDubbedPtBr });
    void loadCategoryStrip('Anime', setAnimesRow, { page: 1, append: false, dubbedFirst: preferDubbedPtBr });
  }, [preferDubbedPtBr]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchRow((prev) => ({ ...prev, items: [], loading: false }));
      return;
    }
    const timer = window.setTimeout(() => {
      const apiCat = categoryFilter === 'Meus Addons' ? 'all' : categoryFilter;
      void loadCategoryStrip(apiCat, setSearchRow, {
        q: trimmed,
        page: 1,
        append: false,
        dubbedFirst: preferDubbedPtBr,
      });
    }, 360);
    return () => window.clearTimeout(timer);
  }, [searchQuery, categoryFilter, preferDubbedPtBr]);

  useEffect(() => {
    const clock = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    if (!cinemaState || cinemaState.candidates.length === 0 || advancing) return;
    if (nowMs >= cinemaState.roundEndsAt) {
      void fetchCinemaState(true);
    }
  }, [nowMs, cinemaState?.roundEndsAt, advancing]);

  const patchItemEverywhere = useCallback((enriched: CinemaCandidate) => {
    const patchList = (list: CinemaCandidate[]) =>
      list.map((c) => (c.id === enriched.id ? enriched : c));
    setLiveRow((p) => ({ ...p, items: patchList(p.items) }));
    setFreeRow((p) => ({ ...p, items: patchList(p.items) }));
    setMoviesRow((p) => ({ ...p, items: patchList(p.items) }));
    setSeriesRow((p) => ({ ...p, items: patchList(p.items) }));
    setAnimesRow((p) => ({ ...p, items: patchList(p.items) }));
    setSearchRow((p) => ({ ...p, items: patchList(p.items) }));
    setSavedItems((p) => patchList(p));
    setCinemaState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        nowScreening:
          prev.nowScreening?.id === enriched.id ? { ...prev.nowScreening, ...enriched } : prev.nowScreening,
        candidates: prev.candidates.map((c) => (c.id === enriched.id ? { ...c, ...enriched } : c)),
      };
    });
  }, []);

  const resolveStreamForItem = useCallback(
    async (
      item: CinemaCandidate,
      options?: { forceDub?: boolean; mode?: 'trailer' | 'full'; forceReplace?: boolean }
    ) => {
      setResolvingTrailerId(item.id);
      try {
        let resolvedImdb = item.imdbId;
        let resolvedTmdb = item.tmdbId;
        let youtubeId = item.trailerYoutubeId || '';
        let directVideoUrl = item.directVideoUrl;
        let isFullStream = Boolean(item.isFullStream);
        let dubbedPtBr = Boolean(item.dubbedPtBr);
        let languageLabel = item.languageLabel;
        let coverImageUrl = item.coverImageUrl;

        try {
          const res = await fetch('/api/cinema/resolve-trailer', {
            method: 'POST',
            headers: buildAuthHeaders(),
            body: JSON.stringify({
              title: item.title,
              originalTitle: item.originalTitle,
              category: item.category,
              existingYoutubeId: item.trailerYoutubeId,
              existingImdbId: item.imdbId,
              existingTmdbId: item.tmdbId,
              preferDubbed: options?.forceDub ?? preferDubbedPtBr,
              mode: options?.mode || 'trailer',
              forceReplace: Boolean(options?.forceReplace),
            }),
          });
          const { data, isHtml } = await readJsonSafe<{
            youtubeId?: string | null;
            imdbId?: string | null;
            tmdbId?: string | null;
            directVideoUrl?: string;
            isFullStream?: boolean;
            dubbedPtBr?: boolean;
            languageLabel?: string;
            coverImageUrl?: string;
          }>(res);

          if (!isHtml && res.ok && data) {
            if (data.imdbId) resolvedImdb = data.imdbId;
            if (data.tmdbId) resolvedTmdb = data.tmdbId;
            if (data.youtubeId) {
              youtubeId = data.youtubeId;
              dubbedPtBr = Boolean(data.dubbedPtBr);
            } else if ('youtubeId' in data && data.youtubeId === null && !item.isLiveChannel) {
              youtubeId = '';
              dubbedPtBr = false;
            } else if (data.dubbedPtBr) {
              dubbedPtBr = true;
            }
            if (data.directVideoUrl) directVideoUrl = data.directVideoUrl;
            if (data.isFullStream) isFullStream = true;
            if (data.languageLabel) languageLabel = data.languageLabel;
            if (!coverImageUrl && data.coverImageUrl) coverImageUrl = data.coverImageUrl;
          }
        } catch {
          // continue cleanly to direct client Cinemeta addon resolution
        }

        if ((!resolvedImdb || !resolvedTmdb) && item.category !== 'Ao Vivo') {
          const clientIds = await resolveExternalIdsForItem(item);
          if (!resolvedImdb && clientIds.imdbId) resolvedImdb = clientIds.imdbId;
          if (!resolvedTmdb && clientIds.tmdbId) resolvedTmdb = clientIds.tmdbId;
        }

        const trailerChanged = youtubeId !== (item.trailerYoutubeId || '');
        if (trailerChanged || youtubeId || directVideoUrl || resolvedImdb || resolvedTmdb) {
          const enriched: CinemaCandidate = {
            ...item,
            imdbId: resolvedImdb || undefined,
            tmdbId: resolvedTmdb || undefined,
            trailerYoutubeId: youtubeId,
            directVideoUrl,
            isFullStream: Boolean(isFullStream),
            dubbedPtBr,
            languageLabel:
              languageLabel ||
              (youtubeId ? 'Trailer oficial YouTube' : item.languageLabel || 'Catálogo Oficial'),
            coverImageUrl:
              coverImageUrl ||
              (resolvedImdb
                ? `https://images.metahub.space/poster/medium/${resolvedImdb}/img`
                : undefined),
            backdropUrl:
              item.backdropUrl ||
              (resolvedImdb
                ? `https://images.metahub.space/background/medium/${resolvedImdb}/img`
                : coverImageUrl),
          };
          patchItemEverywhere(enriched);
          setPreviewItem((cur) => (cur?.id === item.id ? enriched : cur));
        }
      } catch {
        // stay gracefully on cover backdrop
      } finally {
        setResolvingTrailerId(null);
      }
    },
    [preferDubbedPtBr, patchItemEverywhere]
  );

  // Hydrate any legacy v1 localStorage addons missing Stremio catalogs/idPrefixes metadata
  useEffect(() => {
    if (!addonDisclaimerAccepted || localAddons.length === 0) return;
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
  }, [localAddons, addonDisclaimerAccepted]);

  // Load browseable preview row from user's own local Stremio / M3U / JSON addons (strictly client-side)
  useEffect(() => {
    if (!addonDisclaimerAccepted || localAddons.length === 0) {
      setUserAddonsCatalog([]);
      setLoadingUserAddonsCatalog(false);
      return;
    }
    let cancelled = false;
    setLoadingUserAddonsCatalog(true);
    void fetchUserAddonsCatalogPreview(localAddons)
      .then((items) => {
        if (!cancelled) setUserAddonsCatalog(items);
      })
      .finally(() => {
        if (!cancelled) setLoadingUserAddonsCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, [localAddons, addonDisclaimerAccepted]);

  // Client-side execution of user's own local Stremio / M3U / HLS / JSON / WebTorrent P2P addons
  useEffect(() => {
    if (!previewItem || !addonDisclaimerAccepted || localAddons.length === 0) {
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

      // Automatically play the resolved addon stream unless the user explicitly pinned Trailer/Stream Aberto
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
    addonDisclaimerAccepted,
  ]);

  const handleInstallLocalAddon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addonDisclaimerAccepted) {
      setAddonError('Aceite o termo de isenção de responsabilidade antes de adicionar fontes externas.');
      return;
    }
    setAddonError('');
    setAddonSuccessMessage('');
    const validUrl = sanitizeStrictHttpsAddonUrl(addonUrlInput);
    if (!validUrl) {
      setAddonError(
        'URL inválida. Use exclusivamente um endereço https:// ou stremio:// válido (protocolos http://, javascript:, data: e file: são bloqueados).'
      );
      return;
    }
    setAddonBusy(true);
    try {
      const result = await inspectAndBuildLocalAddon(addonUrlInput);
      if (result.error || !result.entry) {
        setAddonError(result.error || 'Não foi possível validar este addon.');
        return;
      }
      const entry = result.entry;
      setLocalAddons((prev) => {
        const next = [entry, ...prev.filter((a) => a.manifestUrl !== entry.manifestUrl)];
        saveLocalAddons(next);
        return next;
      });
      setAddonUrlInput('');
      setAddonSuccessMessage(
        previewItem
          ? `"${entry.name}" conectado! Buscando fontes para "${previewItem.title}"…`
          : `"${entry.name}" conectado! Clique em qualquer filme/série/anime ou escolha abaixo para assistir.`
      );
      if (previewItem) {
        userPinnedStreamModeRef.current = false;
        window.setTimeout(() => setAddonManagerOpen(false), 320);
      }
    } finally {
      setAddonBusy(false);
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
      setAddonError('URL inválida. Cole o novo link manifest.json ou stremio:// gerado na página /configure.');
      return;
    }
    const unchangedAuthFailed = authFailedAddons.find(
      (af) => af.id === addonId && af.manifestUrl === valid
    );
    if (unchangedAuthFailed) {
      setAddonError(
        `Este ainda é o link base sem conta/token. Abra /configure de "${unchangedAuthFailed.name}", configure sua conta lá e cole o NOVO link manifest.json gerado (com token), ou clique em Remover.`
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
      setAddonSuccessMessage(`"${updated.name}" atualizado com seu link configurado!`);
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

  const openWatchModal = async (item: CinemaCandidate, forceDubLookup = false) => {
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
    if (item.isLiveChannel || item.category === 'Ao Vivo') {
      setModalStreamMode(item.directVideoUrl ? 'mp4' : 'youtube');
    } else if (item.directVideoUrl && item.isFullStream) {
      setModalStreamMode('mp4');
    } else if (item.trailerYoutubeId) {
      setModalStreamMode('youtube');
    } else if (item.directVideoUrl) {
      setModalStreamMode('mp4');
    } else {
      setModalStreamMode('youtube');
    }
    setPreviewItem(item);

    const needsLookup =
      forceDubLookup ||
      (!item.isLiveChannel && (!item.imdbId || !item.tmdbId)) ||
      (!item.trailerYoutubeId && !item.directVideoUrl);

    if (needsLookup) {
      await resolveStreamForItem(item, {
        forceDub: preferDubbedPtBr || forceDubLookup,
        mode: 'trailer',
        forceReplace: forceDubLookup,
      });
    }
  };

  const handleHeroPlaybackError = useCallback(
    (item: CinemaCandidate) => {
      if (recoveredIdsRef.current.has(item.id)) return;
      recoveredIdsRef.current.add(item.id);
      void resolveStreamForItem(item, {
        forceDub: preferDubbedPtBr,
        mode: item.isFullStream ? 'full' : 'trailer',
        forceReplace: true,
      });
    },
    [preferDubbedPtBr, resolveStreamForItem]
  );

  const handleCurateNew = async () => {
    if (curating) return;
    setCurating(true);
    setError('');
    try {
      const res = await fetch('/api/cinema/curate', {
        method: 'POST',
        headers: buildAuthHeaders(),
      });
      const { data, isHtml } = await readJsonSafe<{ state?: CinemaState }>(res);
      if (isHtml || !res.ok || !data?.state) {
        setError(
          isHtml
            ? 'Servidor /api indisponível nesta URL estática.'
            : data?.error || `Falha ao atualizar programação com IA (HTTP ${res.status}).`
        );
        return;
      }
      setCinemaState(data.state);
    } catch {
      setError('Erro de conexão ao buscar novos lançamentos.');
    } finally {
      setCurating(false);
    }
  };

  const handleVote = async (candidateId: string) => {
    if (votingId) return;
    setVotingId(candidateId);
    setError('');
    try {
      const res = await fetch('/api/cinema/vote', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ candidateId, userId: user.id }),
      });
      const { data, isHtml } = await readJsonSafe<{ state?: CinemaState }>(res);
      if (isHtml || !res.ok || !data?.state) {
        setError(
          isHtml
            ? 'Servidor /api indisponível para registrar voto nesta URL.'
            : data?.error || 'Não foi possível registrar seu voto.'
        );
        return;
      }
      setCinemaState(data.state);
    } catch {
      setError('Erro de conexão ao registrar voto.');
    } finally {
      setVotingId(null);
    }
  };

  const handleAdvanceRound = async () => {
    if (advancing) return;
    setAdvancing(true);
    setError('');
    try {
      const res = await fetch('/api/cinema/advance', {
        method: 'POST',
        headers: buildAuthHeaders(),
      });
      const { data, isHtml } = await readJsonSafe<{ state?: CinemaState }>(res);
      if (isHtml || !res.ok || !data?.state) {
        setError(
          isHtml
            ? 'Servidor /api indisponível nesta URL.'
            : data?.error || 'Não foi possível iniciar a transmissão do mais votado.'
        );
        return;
      }
      setCinemaState(data.state);
    } catch {
      setError('Erro de conexão ao encerrar votação.');
    } finally {
      setAdvancing(false);
    }
  };

  const handleNominate = async (item: CinemaCandidate, autoScreen = false) => {
    if (nominatingId) return;
    setNominatingId(item.id);
    setError('');
    try {
      const res = await fetch('/api/cinema/nominate', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          candidate: item,
          userId: user.id,
          autoScreen,
        }),
      });
      const { data, isHtml } = await readJsonSafe<{ state?: CinemaState; candidate?: CinemaCandidate }>(res);
      if (isHtml || !res.ok || !data?.state) {
        setError(
          isHtml
            ? 'Servidor /api indisponível nesta URL.'
            : data?.error || 'Não foi possível enviar este título.'
        );
        return;
      }
      setCinemaState(data.state);
      setSaveNotice(
        autoScreen
          ? `"${item.title}" transmitido agora no telão!`
          : `"${item.title}" adicionado à votação ao vivo!`
      );
      window.setTimeout(() => setSaveNotice(''), 2600);
    } catch {
      setError('Erro de conexão ao enviar título para o Cinema.');
    } finally {
      setNominatingId(null);
    }
  };

  const candidates = cinemaState?.candidates ?? [];

  // Interleave top trending Movies, Series, and Animes with rich artwork for automatic hero showcase
  const heroSlides: CinemaCandidate[] = (() => {
    const rawPool: CinemaCandidate[] = [];
    const seen = new Set<string>();
    const hasArt = (c: CinemaCandidate | null | undefined): c is CinemaCandidate =>
      Boolean(c && (c.backdropUrl || c.coverImageUrl || c.imdbId));
    const pushItem = (c: CinemaCandidate | null | undefined) => {
      if (!hasArt(c)) return;
      const key = `${c.title.toLowerCase()}::${c.category}`;
      if (seen.has(key)) return;
      seen.add(key);
      rawPool.push(c);
    };

    const movieHits = moviesRow.items.filter(hasArt);
    const seriesHits = seriesRow.items.filter(hasArt);
    const animeHits = animesRow.items.filter(hasArt);
    const candMovies = candidates.filter((c) => c.category === 'Filme' && hasArt(c));
    const candSeries = candidates.filter((c) => c.category === 'Série' && hasArt(c));
    const candAnimes = candidates.filter((c) => c.category === 'Anime' && hasArt(c));

    if (hasArt(cinemaState?.nowScreening)) pushItem(cinemaState?.nowScreening);

    const maxRounds = 4;
    for (let i = 0; i < maxRounds; i += 1) {
      pushItem(movieHits[i] || candMovies[i]);
      pushItem(seriesHits[i] || candSeries[i]);
      pushItem(animeHits[i] || candAnimes[i]);
    }
    for (const c of [...candidates, ...freeRow.items]) pushItem(c);
    if (rawPool.length === 0 && cinemaState?.nowScreening) {
      rawPool.push(cinemaState.nowScreening);
    }
    return rawPool.slice(0, 10);
  })();

  const safeHeroIdx = heroSlides.length > 0 ? heroSlideIdx % heroSlides.length : 0;
  const heroItem: CinemaCandidate | null = heroSlides[safeHeroIdx] ?? null;

  // Auto-rotate hero showcase across trending Movies, Series, and Animes
  useEffect(() => {
    if (heroSlides.length <= 1 || heroPaused || Boolean(previewItem)) return;
    const timer = window.setInterval(() => {
      setHeroSlideIdx((prev) => (prev + 1) % heroSlides.length);
    }, 11_000);
    return () => window.clearInterval(timer);
  }, [heroSlides.length, heroPaused, previewItem]);

  // If Hero item comes from fallback without trailer/IMDb yet, resolve quietly
  useEffect(() => {
    if (!heroItem) return;
    if (!heroItem.trailerYoutubeId && !heroItem.directVideoUrl && !recoveredIdsRef.current.has(heroItem.id)) {
      recoveredIdsRef.current.add(heroItem.id);
      void resolveStreamForItem(heroItem, { forceDub: preferDubbedPtBr, mode: 'trailer' });
    }
  }, [heroItem?.id, heroItem?.trailerYoutubeId, heroItem?.directVideoUrl, preferDubbedPtBr, resolveStreamForItem]);

  const remainingMs = cinemaState ? Math.max(0, cinemaState.roundEndsAt - nowMs) : 0;
  const maxVotesInRound = candidates.reduce((acc, c) => Math.max(acc, c.votesCount), 0);
  const isSearching = searchQuery.trim().length >= 2;
  const heroSaved = heroItem ? savedIds.has(heroItem.id) : false;
  const previewSaved = previewItem ? savedIds.has(previewItem.id) : false;

  const relatedForModal = [
    ...liveRow.items,
    ...freeRow.items,
    ...candidates,
    ...moviesRow.items,
    ...seriesRow.items,
    ...animesRow.items,
  ]
    .filter((c) => previewItem && c.id !== previewItem.id)
    .slice(0, 10);

  const activeLocalIsVideo =
    modalStreamMode === 'local_addon' &&
    Boolean(selectedLocalStream?.url) &&
    (localRenderOverride === 'video' ||
      (localRenderOverride === 'auto' &&
        (selectedLocalStream?.playbackMode === 'video' || selectedLocalStream?.playbackMode === 'hls')));

  const activeLocalVideoUrl = activeLocalIsVideo ? selectedLocalStream?.url : undefined;

  const activeLocalIsHls =
    activeLocalIsVideo && selectedLocalStream?.playbackMode === 'hls';

  const activeLocalSubtitles =
    activeLocalIsVideo ? selectedLocalStream?.subtitles : undefined;

  const activeLocalIframeUrl =
    modalStreamMode === 'local_addon' &&
    Boolean(selectedLocalStream?.url) &&
    !activeLocalIsVideo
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

  // Derived filtered addons & catalog for the dedicated "Meus Addons" category
  const filteredInstalledAddons = localAddons.filter((addon) => {
    const tags = addon.tags || [];
    const blob = `${addon.name} ${addon.description || ''} ${tags.join(' ')} ${addon.types.join(' ')}`.toLowerCase();
    if (addonLangFilter === 'ptbr' && !tags.includes('Dublado PT-BR') && !/\bpt-?br|dublado|brasil\b/i.test(blob)) {
      return false;
    }
    if (addonLangFilter === 'orig' && tags.includes('Dublado PT-BR')) {
      return false;
    }
    if (addonGenreFilter !== 'Todos') {
      const normGenre = addonGenreFilter.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const hasMatchingTag = tags.some(
        (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === normGenre
      );
      const hasMatchingType =
        (addonGenreFilter === 'Filmes' && addon.types.includes('movie')) ||
        (addonGenreFilter === 'Séries' && addon.types.includes('series')) ||
        (addonGenreFilter === 'Anime' && (addon.types.includes('anime') || /\banime\b/i.test(blob))) ||
        (addonGenreFilter === 'Ao Vivo' && (addon.types.includes('tv') || addon.types.includes('channel')));
      const hasCatalogItemsInGenre = userAddonsCatalog.some(
        (c) => c.sourceAddonId === addon.id && matchesAddonGenreFilter(c, addonGenreFilter)
      );
      if (!hasMatchingTag && !hasMatchingType && !hasCatalogItemsInGenre && !blob.includes(normGenre)) {
        return false;
      }
    }
    return true;
  });

  const directFilteredAddonItems = userAddonsCatalog.filter((item) => {
    if (addonSourceFilter !== 'all' && item.sourceAddonId !== addonSourceFilter) return false;
    if (addonLangFilter === 'ptbr' && !item.dubbedPtBr) return false;
    if (addonLangFilter === 'orig' && item.dubbedPtBr) return false;
    if (!matchesAddonGenreFilter(item, addonGenreFilter)) return false;
    if (searchQuery.trim().length >= 2) {
      const q = searchQuery.trim().toLowerCase();
      if (!`${item.title} ${item.genre} ${item.sourceAddonName || ''}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  // Also offer matching titles from Cinema public catalog when stream-only addons (no catalog) are filtered
  const fallbackAddonQueryItems: CinemaCandidate[] =
    localAddons.length > 0 && directFilteredAddonItems.length < 6 && addonSourceFilter === 'all'
      ? [
          ...animesRow.items,
          ...moviesRow.items,
          ...seriesRow.items,
          ...freeRow.items,
          ...liveRow.items,
        ].filter((item, idx, arr) => {
          if (arr.findIndex((x) => x.id === item.id) !== idx) return false;
          if (directFilteredAddonItems.some((d) => d.id === item.id)) return false;
          if (addonLangFilter === 'ptbr' && !item.dubbedPtBr) return false;
          if (!matchesAddonGenreFilter(item, addonGenreFilter)) return false;
          return true;
        }).slice(0, 24)
      : [];

  const hasAnyPtBrStreamInModal = localStreams.some((ls) => Boolean(ls.isDubbedPtBr));
  const modalDisplayedStreams =
    modalOnlyPtBrStreams && hasAnyPtBrStreamInModal
      ? localStreams.filter((ls) => Boolean(ls.isDubbedPtBr))
      : localStreams;

  return (
    <div className="min-h-dvh bg-[#0B0B0D] pb-24 text-text md:pb-12">
      {/* Minimalist Netflix-Inspired Top Cinema Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0B0B0D]/80 px-4 py-2.5 backdrop-blur-xl md:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={() => {
                setShowSavedOnly(false);
                setCategoryFilter('all');
                setSearchQuery('');
              }}
              className="flex shrink-0 items-center gap-1.5"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-up text-xs font-black text-black shadow">
                S
              </span>
              <span className="text-sm font-black tracking-wider text-white sm:text-base">
                CINEMA
              </span>
            </button>

            <nav aria-label="Categorias do Cinema" className="no-scrollbar flex items-center gap-3 overflow-x-auto sm:gap-5">
              {(
                [
                  { key: 'all', label: 'Início' },
                  { key: 'Série', label: 'Séries' },
                  { key: 'Filme', label: 'Filmes' },
                  { key: 'Anime', label: 'Animes' },
                  { key: 'Ao Vivo', label: 'Ao Vivo' },
                ] as const
              ).map((navItem) => {
                const active = !showSavedOnly && categoryFilter === navItem.key;
                return (
                  <button
                    key={navItem.key}
                    type="button"
                    onClick={() => {
                      setShowSavedOnly(false);
                      setCategoryFilter(navItem.key);
                    }}
                    className={`min-h-[34px] shrink-0 text-xs font-medium whitespace-nowrap transition sm:text-sm ${
                      active ? 'font-bold text-white' : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {navItem.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setShowSavedOnly(false);
                  setCategoryFilter('Meus Addons');
                  if (localAddons.length === 0) {
                    setAddonManagerOpen(true);
                  } else {
                    window.setTimeout(() => {
                      myAddonsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 60);
                  }
                }}
                className={`min-h-[34px] shrink-0 text-xs font-medium whitespace-nowrap transition sm:text-sm ${
                  !showSavedOnly && categoryFilter === 'Meus Addons'
                    ? 'font-bold text-up'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                Meus Addons{localAddons.length > 0 ? ` (${localAddons.length})` : ''}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowSavedOnly((v) => !v);
                  setCategoryFilter('all');
                  if (myListSectionRef.current) {
                    myListSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }
                }}
                className={`min-h-[34px] shrink-0 text-xs font-medium whitespace-nowrap transition sm:text-sm ${
                  showSavedOnly ? 'font-bold text-up' : 'text-white/65 hover:text-white'
                }`}
              >
                Minha Lista
              </button>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {searchExpanded || searchQuery ? (
              <div className="flex w-44 items-center gap-1.5 rounded-full bg-surface-1/90 px-3 py-1.5 hairline focus-within:border-white/40 sm:w-64">
                <Search size={14} className="shrink-0 text-text-3" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filmes, séries, animes…"
                  className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-3"
                />
                <button
                  type="button"
                  aria-label="Fechar busca"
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
                aria-label="Buscar no catálogo"
                onClick={() => setSearchExpanded(true)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 transition hover:bg-white/10 hover:text-white"
              >
                <Search size={18} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setAddonManagerOpen(true)}
              aria-label="Gerenciar meus addons locais"
              title="Addons compatíveis locais (manifest.json)"
              className="liquid-glass-btn flex h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold text-white transition whitespace-nowrap shrink-0 hover:text-up"
            >
              <Package size={14} className="text-up" />
              <span className="hidden md:inline">Addons</span>
              {localAddons.length > 0 && (
                <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-up px-1 text-[9px] font-black text-black">
                  {localAddons.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPreferDubbedPtBr((v) => !v)}
              title={preferDubbedPtBr ? 'Priorizando Dublado PT-BR' : 'Mostrando PT-BR & EN'}
              aria-label="Alternar preferência de idioma PT-BR"
              className={`flex h-9 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                preferDubbedPtBr
                  ? 'liquid-glass-btn text-up'
                  : 'liquid-glass-btn text-text-2 hover:text-white'
              }`}
            >
              <Languages size={14} />
              <span className="hidden sm:inline">{preferDubbedPtBr ? 'PT-BR' : 'PT/EN'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* FULL-BLEED AUTO-ROTATING HERO (Movies, Series & Animes Showcase — Reference Image 1 Style) */}
      {heroItem ? (
        <section
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          className="relative h-[380px] w-full overflow-hidden bg-[#10141E] sm:h-[480px] lg:h-[540px]"
        >
          <CinemaTrailerFrame
            key={`hero-${heroItem.id}-${heroItem.trailerYoutubeId || heroItem.directVideoUrl || heroItem.imdbId || 'art'}`}
            youtubeId={heroItem.trailerYoutubeId}
            videoUrl={heroItem.directVideoUrl}
            imdbId={heroItem.imdbId}
            title={heroItem.title}
            autoPlay
            initialMuted
            showControls
            isHeroBackground
            backdropUrl={heroItem.backdropUrl}
            coverImageUrl={heroItem.coverImageUrl}
            onPlaybackError={() => handleHeroPlaybackError(heroItem)}
            className="absolute inset-0 h-full w-full"
          />

          {/* Balanced left editorial scrim + bottom transition scrim (keeps right artwork vivid like Reference Image 1) */}
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[88%] bg-gradient-to-r from-[#0B0B0D]/95 via-[#0B0B0D]/55 to-transparent sm:w-[68%]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-32 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/60 to-transparent" />

          {/* Prev / Next Showcase Arrows */}
          {heroSlides.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Destaque anterior"
                onClick={() =>
                  setHeroSlideIdx((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)
                }
                className="absolute left-2 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white/80 backdrop-blur-md transition hover:bg-black/75 hover:text-white sm:flex"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                aria-label="Próximo destaque"
                onClick={() => setHeroSlideIdx((prev) => (prev + 1) % heroSlides.length)}
                className="absolute right-2 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white/80 backdrop-blur-md transition hover:bg-black/75 hover:text-white sm:flex"
              >
                <ChevronRight size={18} />
              </button>
            </>
          )}

          {/* Left Hero Lockup */}
          <div className="relative z-20 flex h-full flex-col justify-end px-5 pb-12 pt-20 sm:px-10 sm:pb-14">
            <div className="max-w-lg space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.22em] text-white/90 drop-shadow">
                <span className="rounded bg-up px-1.5 py-0.5 text-[10px] font-black tracking-normal text-black">
                  S
                </span>
                <span>{heroItem.category}</span>
                {heroItem.dubbedPtBr && <span className="text-up">· DUBLADO PT-BR</span>}
                <span className="text-white/70">· {heroItem.releaseYear}</span>
              </div>

              <h1 className="line-clamp-2 text-3xl font-black uppercase leading-[1.0] tracking-tight text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)] sm:text-5xl [text-wrap:balance]">
                {heroItem.title}
              </h1>

              <p className="line-clamp-3 text-xs leading-relaxed text-white/88 drop-shadow-[0_1px_8px_rgba(0,0,0,0.9)] sm:text-sm">
                {heroItem.synopsisPtBr}
              </p>

              {/* Clean Single-Row CTA Bar (Play + Minha Lista + subtle icon controls) */}
              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void openWatchModal(heroItem)}
                  className="liquid-glass-light flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-5 text-xs font-bold text-black touch-manipulation transition sm:px-6 sm:text-sm"
                >
                  <Play size={16} fill="currentColor" />
                  <span>Assistir</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleSaveItem(heroItem)}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold touch-manipulation transition sm:px-5 sm:text-sm ${
                    heroSaved ? 'liquid-glass-accent text-black font-bold' : 'liquid-glass-btn text-white'
                  }`}
                >
                  {heroSaved ? <Check size={16} /> : <Bookmark size={15} />}
                  <span>{heroSaved ? 'Na Minha Lista' : '+ Minha Lista'}</span>
                </button>

                <button
                  type="button"
                  aria-label="Watch Party ao vivo"
                  title="Watch Party SYNQ"
                  onClick={() =>
                    onOpenWatchParty(
                      cinemaState?.watchPartyRoomId || 'cinema',
                      `SYNQ Cinema · ${heroItem.title}`,
                      heroItem.directVideoUrl ||
                        (heroItem.trailerYoutubeId
                          ? `https://www.youtube.com/watch?v=${heroItem.trailerYoutubeId}`
                          : undefined),
                      true
                    )
                  }
                  className="liquid-glass-btn flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg text-white touch-manipulation"
                >
                  <Users size={16} className="text-up" />
                </button>

                <button
                  type="button"
                  aria-label="Mais informações"
                  title="Mais informações e addons"
                  onClick={() => void openWatchModal(heroItem)}
                  className="liquid-glass-btn flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg text-white touch-manipulation"
                >
                  <Info size={16} />
                </button>
              </div>
            </div>
          </div>

          {/* Showcase Indicator Dots */}
          {heroSlides.length > 1 && (
            <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5">
              {heroSlides.map((slide, idx) => (
                <button
                  key={`dot-${slide.id}-${idx}`}
                  type="button"
                  aria-label={`Ver destaque ${idx + 1}: ${slide.title}`}
                  onClick={() => setHeroSlideIdx(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === safeHeroIdx ? 'w-6 bg-white' : 'w-1.5 bg-white/35 hover:bg-white/65'
                  }`}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="flex min-h-[300px] items-center justify-center bg-[#0B0B0D] px-6 text-center">
          <div className="space-y-2">
            <Sparkles size={24} className="mx-auto animate-pulse text-up" />
            <p className="text-xs text-text-2">Carregando estreias e trailers automáticos…</p>
          </div>
        </section>
      )}

      {saveNotice && (
        <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-2xl bg-up/15 px-4 py-2.5 text-xs font-semibold text-up hairline md:mx-6">
          <span>{saveNotice}</span>
          <Check size={14} />
        </div>
      )}

      {error && (
        <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-down/15 px-4 py-2.5 text-xs text-down hairline md:mx-6">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchCinemaState(false)}
            className="min-h-[34px] rounded-xl bg-down px-3 text-xs font-semibold text-white touch-manipulation"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* SIDE-BY-SIDE HORIZONTAL CAROUSEL STRIPS */}
      <div className="relative z-20 -mt-3 space-y-7 pt-2">
        {isSearching && (
          <HorizontalCinemaRow
            title={`Resultados para "${sanitizeRenderText(searchQuery.trim())}"`}
            subtitle="Trailers oficiais, metadados públicos e integração opcional via seus addons locais"
            items={searchRow.items}
            loading={searchRow.loading}
            hasMore={searchRow.hasNextPage}
            loadingMore={searchRow.loadingMore}
            onLoadMore={() =>
              void loadCategoryStrip(categoryFilter === 'Meus Addons' ? 'all' : categoryFilter, setSearchRow, {
                q: searchQuery.trim(),
                page: searchRow.page + 1,
                cursor: searchRow.cursor,
                append: true,
              })
            }
            onSelect={(item) => void openWatchModal(item)}
            userId={user.id}
            votingId={votingId}
            savedIds={savedIds}
            onToggleSave={toggleSaveItem}
          />
        )}

        {/* Row 0: Saved by User (Persistent My List) */}
        <div ref={myListSectionRef}>
          {(savedItems.length > 0 || showSavedOnly) && (categoryFilter === 'all' || showSavedOnly) && (
            savedItems.length > 0 ? (
              <HorizontalCinemaRow
                title={`Minha Lista · Salvos (${savedItems.length})`}
                subtitle="Seus filmes, séries e animes salvos para assistir quando quiser"
                items={savedItems}
                onSelect={(item) => void openWatchModal(item)}
                userId={user.id}
                votingId={votingId}
                savedIds={savedIds}
                onToggleSave={toggleSaveItem}
              />
            ) : (
              <div className="mx-4 rounded-2xl bg-surface-1 p-5 text-center text-xs text-text-3 hairline md:mx-6">
                Sua lista ainda está vazia. Toque em <strong className="text-white">+ Minha Lista</strong> em qualquer filme, série ou anime para salvar aqui.
              </div>
            )
          )}
        </div>

        {/* Dedicated Category: MEUS ADDONS (Filter by Dublado PT-BR, Genre like Anime/Ação, and Specific Addon) */}
        <div ref={myAddonsSectionRef}>
          {!showSavedOnly && categoryFilter === 'Meus Addons' && (
            <section className="mx-4 space-y-5 md:mx-6">
              <div className="rounded-2xl bg-surface-1 p-4 space-y-4 hairline sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-white sm:text-lg">
                      Categoria Addons · Dublado PT-BR & Gêneros
                    </h2>
                    <p className="text-xs text-text-3">
                      Filtre seus addons por idioma, gênero (Anime, Ação, Filmes, Séries, Infantil) e assista direto no player
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAddonManagerOpen(true)}
                    className="liquid-glass-accent flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-black"
                  >
                    <Plus size={14} />
                    <span>Adicionar / Gerenciar Addons</span>
                  </button>
                </div>

                {/* Language Filter Pills */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-text-3">Idioma:</span>
                  {(
                    [
                      { key: 'all', label: 'Todos os Idiomas' },
                      { key: 'ptbr', label: 'Dublado PT-BR' },
                      { key: 'orig', label: 'Legendado / Original' },
                    ] as const
                  ).map((langOpt) => (
                    <button
                      key={langOpt.key}
                      type="button"
                      onClick={() => setAddonLangFilter(langOpt.key)}
                      className={`min-h-[34px] rounded-xl px-3 text-xs font-semibold transition touch-manipulation ${
                        addonLangFilter === langOpt.key
                          ? 'liquid-glass-accent text-black font-bold'
                          : 'liquid-glass-btn text-text-2 hover:text-white'
                      }`}
                    >
                      {langOpt.label}
                    </button>
                  ))}
                </div>

                {/* Genre Filter Pills */}
                <div className="no-scrollbar flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-semibold text-text-3">Gênero:</span>
                  {(
                    [
                      'Todos',
                      'Anime',
                      'Ação',
                      'Filmes',
                      'Séries',
                      'Infantil',
                      'Comédia',
                      'Terror',
                      'Sci-Fi',
                      'Ao Vivo',
                    ] as const
                  ).map((genreName) => (
                    <button
                      key={genreName}
                      type="button"
                      onClick={() => setAddonGenreFilter(genreName)}
                      className={`min-h-[32px] rounded-xl px-3 text-[11px] font-semibold transition touch-manipulation ${
                        addonGenreFilter === genreName
                          ? 'liquid-glass-light text-black font-bold'
                          : 'bg-surface-2 text-text-2 hairline hover:text-white'
                      }`}
                    >
                      {genreName}
                    </button>
                  ))}
                </div>

                {/* Installed Addons Source Chips */}
                {localAddons.length > 0 && (
                  <div className="space-y-1.5 border-t border-white/[0.06] pt-3">
                    <div className="text-[11px] font-semibold text-text-3">
                      Addons correspondentes ({filteredInstalledAddons.length} de {localAddons.length}):
                    </div>
                    <div className="no-scrollbar flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAddonSourceFilter('all')}
                        className={`min-h-[32px] rounded-xl px-3 text-[11px] font-semibold transition ${
                          addonSourceFilter === 'all'
                            ? 'bg-up text-black font-bold'
                            : 'bg-surface-2 text-text-2 hairline hover:text-white'
                        }`}
                      >
                        Todos ({localAddons.length})
                      </button>
                      {filteredInstalledAddons.map((addon) => (
                        <button
                          key={`chip-${addon.id}`}
                          type="button"
                          onClick={() =>
                            setAddonSourceFilter((cur) => (cur === addon.id ? 'all' : addon.id))
                          }
                          className={`flex min-h-[32px] items-center gap-1.5 rounded-xl px-3 text-[11px] font-semibold transition ${
                            addonSourceFilter === addon.id
                              ? 'bg-up text-black font-bold'
                              : 'bg-surface-2 text-white hairline hover:bg-surface-3'
                          }`}
                        >
                          <Package size={12} />
                          <span>{sanitizeRenderText(addon.name)}</span>
                          {addon.tags?.includes('Dublado PT-BR') && (
                            <span className="rounded bg-black/25 px-1 py-0.5 text-[9px] font-black">
                              PT-BR
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {!addonDisclaimerAccepted || localAddons.length === 0 ? (
                <div className="rounded-2xl bg-surface-1 p-6 text-center space-y-3 hairline">
                  <Package size={28} className="mx-auto text-up" />
                  <h3 className="text-sm font-bold text-white">Nenhum addon configurado ainda</h3>
                  <p className="mx-auto max-w-md text-xs text-text-3">
                    Adicione seus addons Stremio, listas M3U/M3U8 ou feeds JSON em HTTPS para filtrar por{' '}
                    <strong className="text-white">Dublado PT-BR</strong>, <strong className="text-white">Anime</strong>,{' '}
                    <strong className="text-white">Ação</strong> e assistir dentro do app.
                  </p>
                  <button
                    type="button"
                    onClick={() => setAddonManagerOpen(true)}
                    className="liquid-glass-accent inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-5 text-xs font-bold text-black"
                  >
                    <Plus size={15} />
                    <span>Configurar Meu Primeiro Addon</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Direct Catalog Items from Installed Addons */}
                  {directFilteredAddonItems.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-white sm:text-base">
                          Catálogo Direto dos Seus Addons ({directFilteredAddonItems.length})
                        </h3>
                        {addonGenreFilter !== 'Todos' || addonLangFilter !== 'all' || addonSourceFilter !== 'all' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAddonLangFilter('all');
                              setAddonGenreFilter('Todos');
                              setAddonSourceFilter('all');
                            }}
                            className="text-xs font-semibold text-up hover:underline"
                          >
                            Limpar filtros
                          </button>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                        {directFilteredAddonItems.map((item) => (
                          <article key={`hub-${item.id}`} className="space-y-1.5">
                            <AiCinemaPoster item={item} compact onClick={() => void openWatchModal(item)} />
                            <button
                              type="button"
                              onClick={() => void openWatchModal(item)}
                              className="flex min-h-[34px] w-full items-center justify-center gap-1 rounded-xl bg-surface-2 px-2 text-[11px] font-semibold text-white hairline transition hover:bg-up hover:text-black"
                            >
                              <Play size={11} fill="currentColor" />
                              <span>Assistir</span>
                            </button>
                          </article>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Fallback Compatible Titles matching the selected Language & Genre to query user's stream addons */}
                  {fallbackAddonQueryItems.length > 0 && (
                    <div className="space-y-3">
                      <div>
                        <h3 className="text-sm font-bold text-white sm:text-base">
                          Títulos Compatíveis para Buscar nos Seus Addons ({addonGenreFilter}
                          {addonLangFilter === 'ptbr' ? ' · PT-BR' : ''})
                        </h3>
                        <p className="text-[11px] text-text-3">
                          Ao clicar em Assistir, o player consulta automaticamente seus addons instalados para este gênero
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
                        {fallbackAddonQueryItems.map((item) => (
                          <article key={`hub-fb-${item.id}`} className="space-y-1.5">
                            <AiCinemaPoster item={item} compact onClick={() => void openWatchModal(item)} />
                            <button
                              type="button"
                              onClick={() => void openWatchModal(item)}
                              className="flex min-h-[34px] w-full items-center justify-center gap-1 rounded-xl bg-surface-2 px-2 text-[11px] font-semibold text-white hairline transition hover:bg-up hover:text-black"
                            >
                              <Play size={11} fill="currentColor" />
                              <span>Assistir via Addon</span>
                            </button>
                          </article>
                        ))}
                      </div>
                    </div>
                  )}

                  {!loadingUserAddonsCatalog &&
                    directFilteredAddonItems.length === 0 &&
                    fallbackAddonQueryItems.length === 0 && (
                      <div className="rounded-2xl bg-surface-1 p-6 text-center text-xs text-text-3 hairline">
                        Nenhum item encontrado para essa combinação de filtros. Experimente limpar o filtro ou adicionar um novo addon de {addonGenreFilter}.
                      </div>
                    )}
                </>
              )}
            </section>
          )}

          {/* Row 0.5 on Home ('all'): Compact Addons Preview Strip */}
          {!showSavedOnly &&
            categoryFilter === 'all' &&
            addonDisclaimerAccepted &&
            localAddons.length > 0 &&
            (loadingUserAddonsCatalog || userAddonsCatalog.length > 0 ? (
              <HorizontalCinemaRow
                title="Catálogo dos Meus Addons (Local)"
                subtitle="Toque em qualquer item para assistir ou use a aba Meus Addons para filtrar por PT-BR e gênero"
                items={userAddonsCatalog.slice(0, 24)}
                loading={loadingUserAddonsCatalog}
                onSelect={(item) => void openWatchModal(item)}
                userId={user.id}
                votingId={votingId}
                savedIds={savedIds}
                onToggleSave={toggleSaveItem}
              />
            ) : (
              <div className="mx-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-1 p-4 text-xs text-text-2 hairline md:mx-6">
                <div>
                  <div className="font-bold text-white">
                    Seus addons estão ativos ({localAddons.length})
                  </div>
                  <p className="text-[11px] text-text-3">
                    Este addon não expõe uma vitrine própria — abra qualquer título abaixo ou acesse a aba{' '}
                    <strong className="text-up">Meus Addons</strong> para filtrar por Dublado PT-BR e gênero!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCategoryFilter('Meus Addons')}
                  className="liquid-glass-btn rounded-xl px-3 py-2 text-[11px] font-semibold text-up"
                >
                  Abrir Categoria Addons
                </button>
              </div>
            ))}
        </div>

        {/* Row 1: Live TV Channels (Desenhos Infantis, Animes 24h, Filmes ao Vivo) */}
        {!showSavedOnly && (categoryFilter === 'all' || categoryFilter === 'Ao Vivo') && (
          <HorizontalCinemaRow
            title="Canais ao Vivo · Desenhos, Animes & TV 24h"
            subtitle="Programação infantil, animes 24h, filmes ao vivo e rádio direto no app sem login"
            items={liveRow.items}
            loading={liveRow.loading}
            onSelect={(item) => void openWatchModal(item)}
            userId={user.id}
            votingId={votingId}
            savedIds={savedIds}
            onToggleSave={toggleSaveItem}
          />
        )}

        {/* Row 2: Live AI Voting Side-by-Side (Clean Round & Curation Bar moved here out of Hero/Header) */}
        {!showSavedOnly && categoryFilter === 'all' && (
          <div className="space-y-2.5">
            {cinemaState && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-6">
                <div className="flex items-center gap-2 text-xs text-text-3">
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-white hairline">
                    <Clock size={12} className="text-up" />
                    Rodada {cinemaState.roundNumber} · {formatCountdown(remainingMs)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={curating}
                    onClick={() => void handleCurateNew()}
                    className="liquid-glass-btn flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold text-white touch-manipulation disabled:opacity-45"
                  >
                    <RefreshCw size={12} className={curating ? 'animate-spin' : ''} />
                    <span>{curating ? 'Atualizando…' : 'IA Estreias'}</span>
                  </button>
                  {candidates.length > 0 && (
                    <button
                      type="button"
                      disabled={advancing}
                      onClick={() => void handleAdvanceRound()}
                      className="liquid-glass-accent flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-[11px] font-bold text-black touch-manipulation disabled:opacity-45"
                    >
                      <Clapperboard size={12} />
                      <span>{advancing ? 'Trocando…' : 'Transmitir Mais Votado'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
            <HorizontalCinemaRow
              title="Em Alta · Votação IA ao Vivo"
              subtitle={
                cinemaState?.aiCuratorNotePtBr ||
                'Vote no próximo lançamento para ser transmitido automaticamente no telão'
              }
              items={candidates}
              loading={!cinemaState}
              onSelect={(item) => void openWatchModal(item)}
              isVotingRow
              userId={user.id}
              votingId={votingId}
              savedIds={savedIds}
              onToggleSave={toggleSaveItem}
              onVote={(id) => void handleVote(id)}
              maxVotesInRound={maxVotesInRound}
            />
          </div>
        )}

        {/* Row 3: Public Domain & Official Open Streams */}
        {!showSavedOnly && (categoryFilter === 'all' || categoryFilter === 'Grátis') && (
          <HorizontalCinemaRow
            title="Catálogo Aberto · Domínio Público"
            subtitle="Obras em domínio público e trailers oficiais direto no player do SYNQ"
            items={freeRow.items}
            loading={freeRow.loading}
            onSelect={(item) => void openWatchModal(item)}
            userId={user.id}
            votingId={votingId}
            savedIds={savedIds}
            onToggleSave={toggleSaveItem}
          />
        )}

        {/* Row 4: Movies Side-by-Side */}
        {!showSavedOnly && (categoryFilter === 'all' || categoryFilter === 'Filme') && (
          <HorizontalCinemaRow
            title="Filmes Populares PT-BR & EN"
            subtitle={`${(moviesRow.totalCount || 49000).toLocaleString('pt-BR')}+ títulos · Trailers oficiais e metadados públicos`}
            items={moviesRow.items}
            loading={moviesRow.loading}
            hasMore={moviesRow.hasNextPage}
            loadingMore={moviesRow.loadingMore}
            onLoadMore={() =>
              void loadCategoryStrip('Filme', setMoviesRow, {
                page: moviesRow.page + 1,
                cursor: moviesRow.cursor,
                append: true,
              })
            }
            onSelect={(item) => void openWatchModal(item)}
            userId={user.id}
            votingId={votingId}
            savedIds={savedIds}
            onToggleSave={toggleSaveItem}
          />
        )}

        {/* Row 5: Series Side-by-Side */}
        {!showSavedOnly && (categoryFilter === 'all' || categoryFilter === 'Série') && (
          <HorizontalCinemaRow
            title="Séries em Alta PT-BR & EN"
            subtitle="Catálogo público com temporadas, sinopses, trailers YouTube e addons locais"
            items={seriesRow.items}
            loading={seriesRow.loading}
            hasMore={seriesRow.hasNextPage}
            loadingMore={seriesRow.loadingMore}
            onLoadMore={() =>
              void loadCategoryStrip('Série', setSeriesRow, {
                page: seriesRow.page + 1,
                cursor: seriesRow.cursor,
                append: true,
              })
            }
            onSelect={(item) => void openWatchModal(item)}
            userId={user.id}
            votingId={votingId}
            savedIds={savedIds}
            onToggleSave={toggleSaveItem}
          />
        )}

        {/* Row 6: Animes Side-by-Side */}
        {!showSavedOnly && (categoryFilter === 'all' || categoryFilter === 'Anime') && (
          <HorizontalCinemaRow
            title="Animes Populares & Trailers Oficiais"
            subtitle="25.000+ animes com trailers oficiais e suporte a addons locais do usuário"
            items={animesRow.items}
            loading={animesRow.loading}
            hasMore={animesRow.hasNextPage}
            loadingMore={animesRow.loadingMore}
            onLoadMore={() =>
              void loadCategoryStrip('Anime', setAnimesRow, {
                page: animesRow.page + 1,
                cursor: animesRow.cursor,
                append: true,
              })
            }
            onSelect={(item) => void openWatchModal(item)}
            userId={user.id}
            votingId={votingId}
            savedIds={savedIds}
            onToggleSave={toggleSaveItem}
          />
        )}

        {/* Compact Recent Winners */}
        {cinemaState && cinemaState.history.length > 0 && (
          <section className="space-y-2 px-4 md:px-6">
            <h2 className="text-sm font-bold text-white">Exibições Anteriores</h2>
            <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1">
              {cinemaState.history.slice(0, 8).map((h) => (
                <div
                  key={`${h.roundNumber}-${h.winnerId}-${h.endedAt}`}
                  className="flex min-w-[200px] shrink-0 items-center justify-between gap-3 rounded-xl bg-surface-1 px-3 py-2.5 text-xs hairline"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">{h.winnerTitle}</div>
                    <div className="text-[11px] text-text-3">
                      Rodada {h.roundNumber} · {h.category}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-up shrink-0">
                    {h.votes}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* FRAMELESS WATCH & THEATER MODAL (Zero Login Prompts, Zero YouTuber UI, Direct Addon Streams + Save) */}
      {previewItem && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center overflow-y-auto bg-black/88 p-3 backdrop-blur-sm sm:p-5"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="my-auto w-full max-w-3xl overflow-hidden rounded-2xl bg-[#121216] hairline shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Modal Bar */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 hairline-b">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-white sm:text-base">
                    {previewItem.title}
                  </span>
                  {previewItem.dubbedPtBr ? (
                    <span className="rounded bg-up/15 px-1.5 py-0.5 text-[10px] font-bold text-up shrink-0">
                      Dublado PT-BR
                    </span>
                  ) : previewItem.languageLabel ? (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-white/90 shrink-0">
                      {previewItem.languageLabel}
                    </span>
                  ) : null}
                  {previewItem.isFullStream && (
                    <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-black shrink-0">
                      Completo Grátis
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-text-3">
                  {previewItem.category} · {previewItem.releaseYear} · {previewItem.genre} · Sem
                  login externo
                </div>
              </div>

              <div className="flex items-center gap-1.5">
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
                  aria-label="Fechar cinema"
                  onClick={() => setPreviewItem(null)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-2 touch-manipulation hover:bg-white/10 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Neutral Official YouTube / Direct Video / HLS / WebTorrent P2P / Local Global Addon Player */}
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
              onPlaybackError={() =>
                void resolveStreamForItem(previewItem, {
                  forceDub: preferDubbedPtBr,
                  mode: 'trailer',
                  forceReplace: true,
                })
              }
              className="aspect-video w-full"
            />

            {/* Fonte Oficial & Addons Locais do Dispositivo */}
            <div className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-1 p-2.5 hairline">
                <div className="flex flex-wrap items-center gap-1.5">
                  {previewItem.trailerYoutubeId && (
                    <button
                      type="button"
                      onClick={() => {
                        userPinnedStreamModeRef.current = true;
                        setModalStreamMode('youtube');
                      }}
                      className={`min-h-[34px] rounded-xl px-3 text-[11px] font-semibold transition touch-manipulation ${
                        modalStreamMode === 'youtube'
                          ? 'liquid-glass-light text-black font-bold'
                          : 'liquid-glass-btn text-text-2 hover:text-white'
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
                      className={`min-h-[34px] rounded-xl px-3 text-[11px] font-semibold transition touch-manipulation ${
                        modalStreamMode === 'mp4'
                          ? 'liquid-glass-accent text-black font-bold'
                          : 'liquid-glass-btn text-text-2 hover:text-white'
                      }`}
                    >
                      Stream Aberto
                    </button>
                  )}

                  {hasAnyPtBrStreamInModal && localStreams.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setModalOnlyPtBrStreams((v) => !v)}
                      className={`min-h-[34px] rounded-xl px-2.5 text-[11px] font-bold transition touch-manipulation ${
                        modalOnlyPtBrStreams
                          ? 'bg-up text-black'
                          : 'bg-surface-2 text-up hairline hover:bg-surface-3'
                      }`}
                    >
                      {modalOnlyPtBrStreams ? 'Só Dublado PT-BR ✓' : 'Filtrar PT-BR'}
                    </button>
                  )}

                  {modalDisplayedStreams.map((ls) =>
                    ls.externalUrl && !ls.url && !ls.ytId ? (
                      <a
                        key={ls.id}
                        href={ls.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] max-w-[230px] items-center gap-1.5 truncate rounded-xl bg-surface-2 px-3 text-[11px] font-semibold text-white hairline hover:text-up"
                      >
                        {ls.isDubbedPtBr && (
                          <span className="shrink-0 rounded bg-up px-1 py-0.5 text-[9px] font-black text-black">
                            PT-BR
                          </span>
                        )}
                        <span className="truncate">{ls.addonName}: {ls.title}</span>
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
                        className={`inline-flex min-h-[34px] max-w-[240px] items-center gap-1.5 truncate rounded-xl px-3 text-[11px] font-semibold transition touch-manipulation ${
                          modalStreamMode === 'local_addon' && selectedLocalStream?.id === ls.id
                            ? 'liquid-glass-accent text-black font-bold'
                            : 'liquid-glass-btn text-text-2 hover:text-white'
                        }`}
                      >
                        {ls.isDubbedPtBr && (
                          <span className="shrink-0 rounded bg-up/25 px-1 py-0.5 text-[9px] font-black text-up">
                            PT-BR
                          </span>
                        )}
                        {ls.playbackMode === 'p2p' && (
                          <span className="shrink-0 rounded bg-sky-400/20 px-1 py-0.5 text-[9px] font-black text-sky-300">
                            P2P
                          </span>
                        )}
                        <span className="truncate">{ls.addonName}: {ls.title}</span>
                      </button>
                    )
                  )}

                  {modalStreamMode === 'local_addon' && selectedLocalStream?.url && (
                    <button
                      type="button"
                      onClick={() =>
                        setLocalRenderOverride((cur) =>
                          cur === 'video' || (cur === 'auto' && activeLocalIsVideo) ? 'iframe' : 'video'
                        )
                      }
                      title="Alternar modo de reprodução do addon (Player Nativo/HLS vs Embed)"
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
                    {localAddons.length > 0
                      ? loadingLocalStreams
                        ? 'Buscando nos seus addons…'
                        : `Meus Addons (${localAddons.length})`
                      : 'Adicionar Addon'}
                  </button>
                </div>

                {loadingLocalStreams && localAddons.length > 0 && (
                  <p className="w-full text-[11px] text-up">
                    Procurando fontes nos seus addons conectados e iniciando reprodução automática…
                  </p>
                )}

                {!loadingLocalStreams &&
                  addonDisclaimerAccepted &&
                  localAddons.length > 0 &&
                  localStreams.length === 0 && (
                    <div className="w-full space-y-2">
                      <p className="text-[11px] text-text-3">
                        {addonStreamDiagnostic ||
                          'Nenhuma fonte compatível foi retornada para este título pelos seus addons ativos (exibindo o trailer oficial).'}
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
                                        ? 'Torrent sem magnet/hash'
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
                                  title={`Remover ${af.name}`}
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
                                onClick={() => void handleUpdateAddonManifestUrl(editingAddonId, editingAddonUrl)}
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

                {!loadingLocalStreams &&
                  localStreams.length > 0 &&
                  localStreams.every((s) => s.playbackMode === 'external') && (
                    <p className="w-full text-[11px] text-amber-200/90">
                      Este addon disponibilizou apenas link externo — toque no botão do addon acima para abrir o player em nova guia.
                    </p>
                  )}

                {hasP2pOnlyStreams && localStreams.length === 0 && (
                  <p className="w-full text-[11px] text-amber-300/90">
                    Torrent sem hash/magnet válido neste retorno. Tente outra fonte ou recarregue o addon.
                  </p>
                )}

                  {(previewItem.category === 'Série' || previewItem.category === 'Anime') && (
                      <div className="flex items-center gap-1.5 text-xs">
                        <label className="flex items-center gap-1 text-text-3">
                          <span>Temp.</span>
                          <select
                            value={episodeSeason}
                            onChange={(e) => setEpisodeSeason(Number(e.target.value) || 1)}
                            className="h-8 rounded-lg bg-surface-2 px-2 text-xs font-semibold text-white outline-none hairline"
                          >
                            {Array.from({ length: 15 }, (_, idx) => idx + 1).map((s) => (
                              <option key={s} value={s} className="bg-[#121216] text-white">
                                T{s}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-1 text-text-3">
                          <span>Ep.</span>
                          <select
                            value={episodeNumber}
                            onChange={(e) => setEpisodeNumber(Number(e.target.value) || 1)}
                            className="h-8 rounded-lg bg-surface-2 px-2 text-xs font-semibold text-white outline-none hairline"
                          >
                            {Array.from({ length: 40 }, (_, idx) => idx + 1).map((ep) => (
                              <option key={ep} value={ep} className="bg-[#121216] text-white">
                                Ep {ep}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}
                </div>

              <p className="text-xs leading-relaxed text-text-2 sm:text-sm">
                {previewItem.synopsisPtBr}
              </p>

              {/* Official Neutral Player & Watch Party Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={resolvingTrailerId === previewItem.id}
                  onClick={() =>
                    void resolveStreamForItem(previewItem, {
                      forceDub: true,
                      mode: 'trailer',
                      forceReplace: true,
                    })
                  }
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-surface-2 px-3 text-xs font-semibold text-white hairline touch-manipulation hover:bg-surface-3 disabled:opacity-50"
                >
                  <Languages size={14} className="text-up" />
                  <span>{resolvingTrailerId === previewItem.id ? 'Buscando trailer…' : 'Buscar Trailer PT-BR'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItem(null);
                    onOpenWatchParty(
                      cinemaState?.watchPartyRoomId || 'cinema',
                      `SYNQ Cinema · ${target.title}`,
                      target.directVideoUrl ||
                        (target.trailerYoutubeId
                          ? `https://www.youtube.com/watch?v=${target.trailerYoutubeId}`
                          : undefined),
                      true
                    );
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-surface-2 px-3 text-xs font-semibold text-white hairline touch-manipulation transition hover:bg-surface-3"
                >
                  <Users size={13} className="text-up" />
                  <span>Watch Party SYNQ</span>
                </button>

                <button
                  type="button"
                  disabled={nominatingId === previewItem.id}
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItem(null);
                    if (candidates.some((c) => c.id === target.id)) {
                      void handleVote(target.id);
                    } else {
                      void handleNominate(target, true);
                    }
                  }}
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-up px-4 text-xs font-bold text-black touch-manipulation"
                >
                  <Tv size={14} />
                  {candidates.some((c) => c.id === previewItem.id)
                    ? 'Votar neste título'
                    : 'Transmitir no Telão'}
                </button>
              </div>

              {/* Optional external availability (strictly secondary, never required) */}
              {previewItem.watchOffers && previewItem.watchOffers.length > 0 && (
                <div className="space-y-1.5 rounded-2xl bg-surface-1 p-3 hairline">
                  <div className="text-[11px] font-semibold text-text-3">
                    Disponibilidade opcional em streamings oficiais (aqui no SYNQ não exige login):
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {previewItem.watchOffers.map((offer, idx) => {
                      const safeHref = sanitizeExternalUrl(offer.url);
                      if (!safeHref) return null;
                      return (
                        <a
                          key={`${offer.provider}-${idx}`}
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-surface-2 px-2.5 text-[11px] font-semibold text-text-2 hairline hover:text-white"
                        >
                          <span>{offer.provider}</span>
                          <span className="opacity-70">· {formatOfferLabel(offer.type)}</span>
                          <ExternalLink size={10} />
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Mini Side-by-Side Related Strip inside Modal */}
              {relatedForModal.length > 0 && (
                <div className="space-y-2 border-t border-white/[0.08] pt-3">
                  <div className="text-xs font-bold text-white/90">Mais para Assistir</div>
                  <div className="no-scrollbar flex flex-nowrap gap-2.5 overflow-x-auto pb-1">
                    {relatedForModal.map((rel) => (
                      <div key={`rel-${rel.id}`} className="w-[106px] shrink-0">
                        <AiCinemaPoster item={rel} compact onClick={() => void openWatchModal(rel)} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Client-Only Universal Local Addon Manager Modal (Stremio / M3U / HLS / JSON + Strict HTTPS + Legal Disclaimer) */}
      {addonManagerOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setAddonManagerOpen(false)}
        >
          <div
            className="w-full max-w-lg space-y-4 rounded-2xl bg-[#121216] p-5 shadow-2xl hairline"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 hairline-b pb-3">
              <div className="flex items-center gap-2">
                <Package size={16} className="text-up" />
                <h2 className="text-sm font-bold text-white">Addons Universais (Local no Dispositivo)</h2>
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

            <div className="space-y-2.5 rounded-xl bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-100 hairline">
              <div className="flex items-center gap-1.5 font-bold text-amber-300">
                <ShieldAlert size={14} />
                Termo de Isenção de Responsabilidade
              </div>
              <p className="text-[11px] text-amber-100/90">
                O SYNQ Cinema exibe por padrão apenas metadados públicos e trailers oficiais do YouTube.
                Você pode conectar qualquer addon global compatível — <strong>Stremio</strong> (
                <code>manifest.json</code>, <code>stremio://</code>, IMDb, TMDB, Kitsu, AniList ou busca de
                catálogo), listas <strong>M3U / M3U8 (HLS)</strong> ou feeds <strong>JSON</strong> — exclusivamente
                via <strong>https://</strong> rodando direto no seu navegador, sem passar ou fazer proxy pelos
                servidores da SYNQ (GESTOR OF / M2 DIGITAN). Você é o único responsável pelas fontes externas que
                adicionar.
              </p>
              {!addonDisclaimerAccepted ? (
                <button
                  type="button"
                  onClick={() => {
                    saveLocalAddonDisclaimerAccepted();
                    setAddonDisclaimerAccepted(true);
                    setAddonError('');
                  }}
                  className="liquid-glass-accent flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-[11px] font-bold text-black"
                >
                  <Check size={13} />
                  Li e assumo integralmente a responsabilidade
                </button>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-up">
                  <Check size={13} />
                  Termo aceito neste dispositivo
                </div>
              )}
            </div>

            <form onSubmit={(e) => void handleInstallLocalAddon(e)} className="space-y-2.5">
              <label className="block text-xs font-semibold text-text-2">
                Cole a URL do Addon (Stremio manifest.json, stremio://, lista .m3u/.m3u8 ou .json HTTPS)
              </label>
              <div className="flex gap-2">
                <input
                  value={addonUrlInput}
                  onChange={(e) => setAddonUrlInput(e.target.value)}
                  disabled={!addonDisclaimerAccepted || addonBusy}
                  placeholder="https://addon.com/manifest.json ou https://lista.m3u8"
                  className="flex-1 rounded-xl bg-surface-2 px-3.5 py-2.5 text-xs text-white outline-none placeholder:text-text-3 hairline disabled:opacity-45"
                />
                <button
                  type="submit"
                  disabled={!addonDisclaimerAccepted || addonBusy || !addonUrlInput.trim()}
                  className="liquid-glass-accent flex items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-black disabled:opacity-40"
                >
                  <Plus size={14} />
                  {addonBusy ? 'Detectando…' : 'Adicionar'}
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

            {/* Quick 1-click Watch Strip right inside the Addon Manager so users immediately know how to play */}
            {addonDisclaimerAccepted && localAddons.length > 0 && (
              <div className="space-y-2 rounded-xl bg-surface-1 p-3 hairline">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    Como assistir agora com seus addons
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAddonManagerOpen(false);
                      setShowSavedOnly(false);
                      setCategoryFilter('all');
                      window.setTimeout(() => {
                        myAddonsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }, 80);
                    }}
                    className="liquid-glass-accent flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold text-black"
                  >
                    <Play size={11} fill="currentColor" />
                    <span>Ir para Catálogo</span>
                  </button>
                </div>
                <p className="text-[11px] text-text-3">
                  Ao tocar em <strong className="text-white">Assistir</strong> em qualquer filme, série, anime ou
                  canal abaixo, seus addons são consultados e iniciam automaticamente dentro do player:
                </p>
                {loadingUserAddonsCatalog ? (
                  <div className="py-2 text-[11px] text-up">Carregando títulos do seu addon…</div>
                ) : userAddonsCatalog.length > 0 ? (
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pt-1">
                    {userAddonsCatalog.slice(0, 6).map((item) => (
                      <button
                        key={`quick-${item.id}`}
                        type="button"
                        onClick={() => {
                          setAddonManagerOpen(false);
                          void openWatchModal(item);
                        }}
                        className="flex min-w-[140px] max-w-[160px] shrink-0 items-center gap-2 rounded-xl bg-surface-2 px-2.5 py-2 text-left hairline transition hover:bg-surface-3"
                      >
                        <Play size={13} className="shrink-0 text-up" fill="currentColor" />
                        <span className="truncate text-[11px] font-semibold text-white">
                          {item.title}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-text-2">
                Addons salvos localmente ({localAddons.length})
              </div>
              {localAddons.length === 0 ? (
                <p className="rounded-xl bg-surface-1 px-3 py-4 text-center text-[11px] text-text-3 hairline">
                  Nenhum addon configurado neste navegador.
                </p>
              ) : (
                <div className="max-h-56 space-y-2.5 overflow-y-auto">
                  {localAddons.map((addon) => {
                    const configureHref = addon.kind === 'stremio' ? getAddonConfigureUrl(addon.manifestUrl) : null;
                    const isEditing = editingAddonId === addon.id;
                    return (
                      <div
                        key={addon.id}
                        className="space-y-2 rounded-xl bg-surface-1 px-3 py-2.5 hairline"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-white">
                                {sanitizeRenderText(addon.name)}
                              </span>
                              <span className="shrink-0 rounded bg-up/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-up">
                                {addon.kind === 'm3u' ? 'M3U/HLS' : addon.kind === 'json' ? 'JSON' : 'STREMIO'}
                              </span>
                              {addon.kind === 'stremio' && !addon.hasStreamResource && (
                                <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold text-text-2">
                                  Apenas Catálogo
                                </span>
                              )}
                              {addon.configurationRequired && (
                                <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                                  Requer /configure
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
                                title="Abrir página /configure deste addon"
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
                              {isEditing ? 'Cancelar' : 'Editar URL'}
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
                              onClick={() => void handleUpdateAddonManifestUrl(addon.id, editingAddonUrl)}
                              className="rounded-lg bg-up px-3 text-[11px] font-bold text-black disabled:opacity-45"
                            >
                              {updatingAddonBusy ? 'Salvando…' : 'Salvar'}
                            </button>
                          </div>
                        )}

                        {/* Editable Language & Genre Category Tags for this Addon */}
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
