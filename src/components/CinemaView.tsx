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
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Tv,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { type AuthUser, updateUserSettings } from '@/store';
import { getAuthToken } from '@/services/cloudSync';
import { fetchDirectCinemaCatalogFallback } from '@/services/cinemaClientFallback';
import { sanitizeExternalUrl } from '@/utils/format';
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

type ModalStreamMode =
  | 'addon1'
  | 'addon2'
  | 'addon3'
  | 'addon4'
  | 'addon5'
  | 'mp4'
  | 'youtube';

type AddonProviderId = 'addon1' | 'addon2' | 'addon3' | 'addon4' | 'addon5';

const ADDON_PROVIDERS: Array<{ id: AddonProviderId; label: string }> = [
  { id: 'addon1', label: 'Addon 1 · VidNest Sem Ads' },
  { id: 'addon2', label: 'Addon 2 · VidLink HD' },
  { id: 'addon3', label: 'Addon 3 · AutoEmbed' },
  { id: 'addon4', label: 'Addon 4 · VidSrc Su' },
  { id: 'addon5', label: 'Addon 5 · VidFast HD' },
];

interface ProbedStreamInfo {
  id: AddonProviderId;
  label: string;
  url: string;
  reachable: boolean;
  embeddable: boolean;
  status: number;
  reason?: string;
}

function buildAddonEmbedUrl(
  provider: AddonProviderId,
  imdbId: string | undefined,
  category: CinemaCategory,
  season: number,
  episode: number,
  tmdbId?: string
): string | undefined {
  const cleanImdb = imdbId ? imdbId.trim() : '';
  const cleanTmdb = tmdbId ? tmdbId.trim() : '';
  const validImdb = /^tt\d{5,12}$/i.test(cleanImdb) ? cleanImdb : '';
  const validTmdb = /^\d{1,12}$/.test(cleanTmdb) ? cleanTmdb : '';
  if ((!validImdb && !validTmdb) || category === 'Ao Vivo') return undefined;
  const isSeries = category === 'Série' || category === 'Anime';
  const s = Math.max(1, season);
  const e = Math.max(1, episode);
  const preferredId = validTmdb || validImdb;

  if (provider === 'addon1') {
    return isSeries
      ? `https://vidnest.fun/tv/${preferredId}/${s}/${e}`
      : `https://vidnest.fun/movie/${preferredId}`;
  }
  if (provider === 'addon2') {
    if (isSeries && !validTmdb) return undefined;
    return isSeries
      ? `https://vidlink.pro/tv/${validTmdb}/${s}/${e}?primaryColor=00D18F&autoplay=true`
      : `https://vidlink.pro/movie/${preferredId}?primaryColor=00D18F&autoplay=true`;
  }
  if (provider === 'addon3') {
    if (validTmdb) {
      return isSeries
        ? `https://autoembed.me/tv/tmdb/${validTmdb}-${s}-${e}`
        : `https://autoembed.me/movie/tmdb/${validTmdb}`;
    }
    return isSeries
      ? `https://autoembed.me/tv/imdb/${validImdb}-${s}-${e}`
      : `https://autoembed.me/movie/imdb/${validImdb}`;
  }
  if (provider === 'addon4') {
    return isSeries
      ? `https://vidsrc.su/embed/tv/${preferredId}/${s}/${e}`
      : `https://vidsrc.su/embed/movie/${preferredId}`;
  }
  return isSeries
    ? `https://vidfast.vc/tv/${preferredId}/${s}/${e}?theme=00D18F`
    : `https://vidfast.vc/movie/${preferredId}?theme=00D18F`;
}

async function resolveMediaIdsClientFallback(
  title: string,
  originalTitle: string | undefined,
  category: CinemaCategory
): Promise<{ imdbId: string | null; tmdbId: string | null }> {
  if (category === 'Ao Vivo') return { imdbId: null, tmdbId: null };
  const type = category === 'Filme' ? 'movie' : 'series';
  const queries = [originalTitle, title].filter((q): q is string => Boolean(q && q.trim()));
  for (const q of queries) {
    try {
      const res = await fetch(
        `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(q.trim())}.json`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        metas?: Array<{ id?: string; imdb_id?: string; moviedb_id?: string | number; name?: string }>;
      };
      const norm = q.trim().toLowerCase();
      const hit =
        (json.metas ?? []).find((m) => String(m.name || '').trim().toLowerCase() === norm) ||
        (json.metas ?? [])[0];
      const candImdb = String(hit?.imdb_id || hit?.id || '').trim();
      const candTmdb = hit?.moviedb_id ? String(hit.moviedb_id).trim() : '';
      const validImdb = /^tt\d{5,}$/i.test(candImdb) ? candImdb : null;
      const validTmdb = /^\d{1,12}$/.test(candTmdb) ? candTmdb : null;
      if (validImdb || validTmdb) {
        return { imdbId: validImdb, tmdbId: validTmdb };
      }
    } catch {
      // try next query
    }
  }
  return { imdbId: null, tmdbId: null };
}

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
  const [probedStreams, setProbedStreams] = useState<Partial<Record<AddonProviderId, ProbedStreamInfo>>>({});
  const [probingStreams, setProbingStreams] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [savedItems, setSavedItems] = useState<CinemaCandidate[]>(() =>
    readInitialSavedCinema(user)
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'Grátis' | CinemaCategory>('all');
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
  const myListSectionRef = useRef<HTMLDivElement | null>(null);

  // Hardware Back support closes the Cinema player modal instead of leaving the page
  useEffect(() => {
    if (!previewItem) return;
    const onBack = (ev: Event) => {
      ev.preventDefault();
      setPreviewItem(null);
    };
    window.addEventListener('synq:back', onBack);
    return () => window.removeEventListener('synq:back', onBack);
  }, [previewItem]);

  useEffect(() => {
    setSavedItems(readInitialSavedCinema(user));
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
      void loadCategoryStrip(categoryFilter, setSearchRow, {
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
          const clientIds = await resolveMediaIdsClientFallback(
            item.title,
            item.originalTitle,
            item.category
          );
          if (!resolvedImdb && clientIds.imdbId) resolvedImdb = clientIds.imdbId;
          if (!resolvedTmdb && clientIds.tmdbId) resolvedTmdb = clientIds.tmdbId;
        }

        if (youtubeId || directVideoUrl || resolvedImdb || resolvedTmdb) {
          const enriched: CinemaCandidate = {
            ...item,
            imdbId: resolvedImdb || undefined,
            tmdbId: resolvedTmdb || undefined,
            trailerYoutubeId: youtubeId,
            directVideoUrl,
            isFullStream: Boolean(isFullStream || resolvedImdb || resolvedTmdb),
            dubbedPtBr,
            languageLabel:
              languageLabel ||
              (resolvedImdb || resolvedTmdb ? 'Player HD via Addon SYNQ' : item.languageLabel),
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
          setPreviewItem((cur) => {
            if (cur?.id !== item.id) return cur;
            if (!cur.imdbId && !cur.tmdbId && (enriched.imdbId || enriched.tmdbId) && !cur.isLiveChannel) {
              setModalStreamMode('addon1');
            }
            return enriched;
          });
        }
      } catch {
        // stay gracefully on cover backdrop
      } finally {
        setResolvingTrailerId(null);
      }
    },
    [preferDubbedPtBr, patchItemEverywhere]
  );

  useEffect(() => {
    const imdbId = previewItem?.imdbId || '';
    const tmdbId = previewItem?.tmdbId || '';
    if (!previewItem || previewItem.isLiveChannel || previewItem.category === 'Ao Vivo' || (!imdbId && !tmdbId)) {
      setProbedStreams({});
      setProbingStreams(false);
      return;
    }

    let cancelled = false;
    setProbingStreams(true);
    const params = new URLSearchParams({
      ...(imdbId ? { imdbId } : {}),
      ...(tmdbId ? { tmdbId } : {}),
      category: previewItem.category,
      season: String(episodeSeason),
      episode: String(episodeNumber),
    });

    void fetch(`/api/cinema/probe-streams?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            tmdbId?: string | null;
            recommendedId?: AddonProviderId | null;
            streams?: ProbedStreamInfo[];
          } | null
        ) => {
          if (cancelled || !data || !Array.isArray(data.streams)) return;
          if (data.tmdbId && !previewItem.tmdbId) {
            const nextItem: CinemaCandidate = { ...previewItem, tmdbId: data.tmdbId };
            patchItemEverywhere(nextItem);
            setPreviewItem((cur) => (cur?.id === previewItem.id ? { ...cur, tmdbId: data.tmdbId || cur.tmdbId } : cur));
          }
          const map: Partial<Record<AddonProviderId, ProbedStreamInfo>> = {};
          for (const s of data.streams) {
            map[s.id] = s;
          }
          setProbedStreams(map);

          setModalStreamMode((curMode) => {
            if (curMode === 'mp4' || curMode === 'youtube') return curMode;
            const curProbe = map[curMode as AddonProviderId];
            if (curProbe && curProbe.embeddable) return curMode;
            if (data.recommendedId && map[data.recommendedId]?.embeddable) {
              return data.recommendedId;
            }
            if (previewItem.directVideoUrl) return 'mp4';
            if (previewItem.trailerYoutubeId) return 'youtube';
            return curMode;
          });
        }
      )
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setProbingStreams(false);
      });

    return () => {
      cancelled = true;
    };
  }, [previewItem?.id, previewItem?.imdbId, previewItem?.tmdbId, previewItem?.category, episodeSeason, episodeNumber, patchItemEverywhere]);

  const openWatchModal = async (item: CinemaCandidate, forceDubLookup = false) => {
    setEpisodeSeason(1);
    setEpisodeNumber(1);
    setProbedStreams({});
    if (item.isLiveChannel || item.category === 'Ao Vivo') {
      setModalStreamMode(item.directVideoUrl ? 'mp4' : 'youtube');
    } else if (item.directVideoUrl && item.isFullStream) {
      setModalStreamMode('mp4');
    } else if (item.imdbId || item.tmdbId) {
      setModalStreamMode('addon1');
    } else if (item.trailerYoutubeId) {
      setModalStreamMode('youtube');
    } else {
      setModalStreamMode('addon1');
    }
    setPreviewItem(item);

    const needsLookup =
      forceDubLookup ||
      (!item.isLiveChannel && (!item.imdbId || !item.tmdbId)) ||
      (!item.trailerYoutubeId && !item.directVideoUrl);

    if (needsLookup) {
      await resolveStreamForItem(item, {
        forceDub: preferDubbedPtBr || forceDubLookup,
        mode: item.isFullStream || item.imdbId || item.tmdbId ? 'full' : 'trailer',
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

  const isAddonMode =
    modalStreamMode === 'addon1' ||
    modalStreamMode === 'addon2' ||
    modalStreamMode === 'addon3' ||
    modalStreamMode === 'addon4' ||
    modalStreamMode === 'addon5';

  const activeAddonUrl =
    previewItem && isAddonMode
      ? buildAddonEmbedUrl(
          modalStreamMode as AddonProviderId,
          previewItem.imdbId,
          previewItem.category,
          episodeSeason,
          episodeNumber,
          previewItem.tmdbId
        )
      : undefined;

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
          className="relative h-[430px] w-full overflow-hidden bg-[#10141E] sm:h-[500px] lg:h-[560px]"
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
            title={`Resultados para "${searchQuery.trim()}"`}
            subtitle="Clique para assistir direto dentro do app ou salvar na sua lista"
            items={searchRow.items}
            loading={searchRow.loading}
            hasMore={searchRow.hasNextPage}
            loadingMore={searchRow.loadingMore}
            onLoadMore={() =>
              void loadCategoryStrip(categoryFilter, setSearchRow, {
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

        {/* Row 3: Free Full-Length Movies & Animes (No Login Required via Addons) */}
        {!showSavedOnly && (categoryFilter === 'all' || categoryFilter === 'Grátis') && (
          <HorizontalCinemaRow
            title="Completos Grátis · Sem Login"
            subtitle="Filmes e animes completos direto no SYNQ sem baixar nada nem logar fora"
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
            subtitle={`${(moviesRow.totalCount || 49000).toLocaleString('pt-BR')}+ filmes · Player HD via addons`}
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
            subtitle="Milhares de séries com seleção de Temporada e Episódio dentro do app"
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
            title="Animes Dublados & Populares"
            subtitle="25.000+ animes disponíveis em PT-BR e legendado"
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

            {/* Player Multi-Addon HD + YouTube + MP4 dentro do App */}
            <CinemaTrailerFrame
              key={`modal-${previewItem.id}-${modalStreamMode}-${episodeSeason}-${episodeNumber}-${previewItem.trailerYoutubeId || previewItem.directVideoUrl || previewItem.imdbId || 'art'}`}
              addonUrl={activeAddonUrl}
              youtubeId={modalStreamMode === 'youtube' ? previewItem.trailerYoutubeId : undefined}
              imdbId={previewItem.imdbId}
              videoUrl={
                modalStreamMode === 'mp4'
                  ? previewItem.directVideoUrl
                  : !activeAddonUrl && !previewItem.trailerYoutubeId
                    ? previewItem.directVideoUrl
                    : undefined
              }
              title={previewItem.title}
              autoPlay
              initialMuted={false}
              showControls
              backdropUrl={previewItem.backdropUrl}
              coverImageUrl={previewItem.coverImageUrl}
              onPlaybackError={() =>
                void resolveStreamForItem(previewItem, {
                  forceDub: preferDubbedPtBr,
                  mode: previewItem.isFullStream ? 'full' : 'trailer',
                  forceReplace: true,
                })
              }
              onRequestSwitchServer={() => {
                const ordered = ADDON_PROVIDERS.map((p) => p.id);
                const curIdx = ordered.indexOf(modalStreamMode as AddonProviderId);
                const embeddableNext = ordered.find((id, idx) => idx > curIdx && probedStreams[id]?.embeddable) ||
                  ordered.find((id) => id !== modalStreamMode && probedStreams[id]?.embeddable);
                if (embeddableNext) {
                  setModalStreamMode(embeddableNext);
                  return;
                }
                const nextIdx = (curIdx + 1) % ordered.length;
                if (nextIdx === 0 && previewItem.directVideoUrl) {
                  setModalStreamMode('mp4');
                } else if (nextIdx === 0 && previewItem.trailerYoutubeId) {
                  setModalStreamMode('youtube');
                } else {
                  setModalStreamMode(ordered[nextIdx]);
                }
              }}
              className="aspect-video w-full"
            />

            {/* Fonte / Servidor Addon & Episódios */}
            <div className="space-y-4 p-4 sm:p-5">
              {!previewItem.isLiveChannel && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-1 p-2.5 hairline">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(previewItem.imdbId || previewItem.tmdbId) ? (
                      <>
                        {ADDON_PROVIDERS.filter((srv) => {
                          // Hide VidLink if TV/Anime lacks numeric TMDB ID
                          if (
                            srv.id === 'addon2' &&
                            (previewItem.category === 'Série' || previewItem.category === 'Anime') &&
                            !previewItem.tmdbId
                          ) {
                            return false;
                          }
                          return true;
                        }).map((srv) => {
                          const probe = probedStreams[srv.id];
                          const isBlocked = Boolean(probe && !probe.embeddable);
                          const isOk = Boolean(probe && probe.embeddable);
                          return (
                            <button
                              key={srv.id}
                              type="button"
                              title={probe?.reason || 'Servidor Addon HD sem login'}
                              onClick={() => setModalStreamMode(srv.id)}
                              className={`flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold transition touch-manipulation ${
                                modalStreamMode === srv.id
                                  ? 'liquid-glass-accent text-black font-bold'
                                  : isBlocked
                                    ? 'bg-white/[0.04] text-text-3/65 hover:text-white'
                                    : 'liquid-glass-btn text-text-2 hover:text-white'
                              }`}
                            >
                              {isOk && (
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    modalStreamMode === srv.id ? 'bg-black' : 'bg-up'
                                  }`}
                                />
                              )}
                              <span>{srv.label}</span>
                            </button>
                          );
                        })}
                        {probingStreams && (
                          <span className="px-1.5 text-[10px] text-text-3">
                            Verificando servidores…
                          </span>
                        )}
                        {!probingStreams && (
                          <span className="px-1.5 text-[10px] text-up/85">
                            Pop-ups & anúncios bloqueados
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="px-2 text-[11px] text-text-3">
                        {resolvingTrailerId === previewItem.id
                          ? 'Conectando servidor addon HD…'
                          : 'Trailer & streaming direto'}
                      </span>
                    )}
                    {previewItem.directVideoUrl && (
                      <button
                        type="button"
                        onClick={() => setModalStreamMode('mp4')}
                        className={`min-h-[34px] rounded-xl px-3 text-[11px] font-semibold transition touch-manipulation ${
                          modalStreamMode === 'mp4'
                            ? 'liquid-glass-accent text-black font-bold'
                            : 'liquid-glass-btn text-text-2 hover:text-white'
                        }`}
                      >
                        MP4 Direto
                      </button>
                    )}
                    {previewItem.trailerYoutubeId && (
                      <button
                        type="button"
                        onClick={() => setModalStreamMode('youtube')}
                        className={`min-h-[34px] rounded-xl px-3 text-[11px] font-semibold transition touch-manipulation ${
                          modalStreamMode === 'youtube'
                            ? 'liquid-glass-light text-black font-bold'
                            : 'liquid-glass-btn text-text-2 hover:text-white'
                        }`}
                      >
                        Trailer YouTube
                      </button>
                    )}
                  </div>

                  {previewItem.imdbId &&
                    (previewItem.category === 'Série' || previewItem.category === 'Anime') &&
                    isAddonMode && (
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
              )}

              <p className="text-xs leading-relaxed text-text-2 sm:text-sm">
                {previewItem.synopsisPtBr}
              </p>

              {/* Direct SYNQ No-Login Addon Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={resolvingTrailerId === previewItem.id}
                  onClick={() =>
                    void resolveStreamForItem(previewItem, {
                      forceDub: true,
                      mode: 'full',
                      forceReplace: true,
                    })
                  }
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-bold text-black touch-manipulation transition hover:bg-white/90 disabled:opacity-50"
                >
                  <Play size={13} fill="currentColor" />
                  {resolvingTrailerId === previewItem.id
                    ? 'Buscando versão completa…'
                    : 'Buscar Completo Grátis (Sem Login)'}
                </button>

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
                  <span>Buscar Dublado PT-BR</span>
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
    </div>
  );
}
