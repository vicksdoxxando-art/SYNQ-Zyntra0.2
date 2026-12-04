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

export type CinemaCategory = 'Filme' | 'Série' | 'Anime';

export interface CinemaWatchOffer {
  provider: string;
  type: 'free' | 'ads' | 'stream' | 'rent';
  url: string;
}

export interface CinemaCandidate {
  id: string;
  title: string;
  originalTitle?: string;
  category: CinemaCategory;
  releaseYear: number;
  genre: string;
  synopsisPtBr: string;
  trailerYoutubeId: string;
  directVideoUrl?: string;
  isFullStream?: boolean;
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [savedItems, setSavedItems] = useState<CinemaCandidate[]>(() =>
    readInitialSavedCinema(user)
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'Grátis' | CinemaCategory>('all');
  const [preferDubbedPtBr, setPreferDubbedPtBr] = useState(true);

  const [freeRow, setFreeRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [moviesRow, setMoviesRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [seriesRow, setSeriesRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [animesRow, setAnimesRow] = useState<CatalogRowState>(INITIAL_ROW_STATE);
  const [searchRow, setSearchRow] = useState<CatalogRowState>({ ...INITIAL_ROW_STATE, loading: false });

  const recoveredIdsRef = useRef<Set<string>>(new Set());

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
        const res = await fetch('/api/cinema/resolve-trailer', {
          method: 'POST',
          headers: buildAuthHeaders(),
          body: JSON.stringify({
            title: item.title,
            category: item.category,
            existingYoutubeId: item.trailerYoutubeId,
            preferDubbed: options?.forceDub ?? preferDubbedPtBr,
            mode: options?.mode || 'trailer',
            forceReplace: Boolean(options?.forceReplace),
          }),
        });
        const { data, isHtml } = await readJsonSafe<{
          youtubeId?: string | null;
          directVideoUrl?: string;
          isFullStream?: boolean;
          dubbedPtBr?: boolean;
          languageLabel?: string;
          coverImageUrl?: string;
        }>(res);

        if (!isHtml && res.ok && data && (data.youtubeId || data.directVideoUrl)) {
          const enriched: CinemaCandidate = {
            ...item,
            trailerYoutubeId: data.youtubeId || '',
            directVideoUrl: data.directVideoUrl || item.directVideoUrl,
            isFullStream: Boolean(data.isFullStream || item.isFullStream),
            dubbedPtBr: Boolean(data.dubbedPtBr || item.dubbedPtBr),
            languageLabel: data.languageLabel || item.languageLabel,
            coverImageUrl: item.coverImageUrl || data.coverImageUrl,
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

  const openWatchModal = async (item: CinemaCandidate, forceDubLookup = false) => {
    setPreviewItem(item);
    if (item.directVideoUrl && !forceDubLookup) return;
    if (item.trailerYoutubeId && (!preferDubbedPtBr || item.dubbedPtBr) && !forceDubLookup) {
      return;
    }
    await resolveStreamForItem(item, {
      forceDub: preferDubbedPtBr || forceDubLookup,
      mode: item.isFullStream ? 'full' : 'trailer',
      forceReplace: forceDubLookup,
    });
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
  const heroItem: CinemaCandidate | null =
    cinemaState?.nowScreening ||
    candidates[0] ||
    moviesRow.items[0] ||
    freeRow.items[0] ||
    seriesRow.items[0] ||
    null;

  // If Hero item comes from fallback without trailer yet, resolve live trailer quietly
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
    ...freeRow.items,
    ...candidates,
    ...moviesRow.items,
    ...seriesRow.items,
    ...animesRow.items,
  ]
    .filter((c) => previewItem && c.id !== previewItem.id)
    .slice(0, 10);

  return (
    <div className="min-h-dvh bg-[#0B0B0D] pb-24 text-text md:pb-12">
      {/* Compact Sticky Cinema Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0B0B0D]/85 px-4 py-2.5 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-up text-xs font-black text-black">
                S
              </span>
              <span className="text-sm font-black tracking-tight text-white">CINEMA</span>
            </div>

            {cinemaState && (
              <span className="hidden items-center gap-1 rounded-lg bg-surface-2 px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-text-2 hairline sm:inline-flex">
                <Clock size={12} className="text-up" />
                Rodada {cinemaState.roundNumber} · {formatCountdown(remainingMs)}
              </span>
            )}
          </div>

          <div className="flex min-w-[200px] flex-1 items-center gap-2 sm:max-w-sm">
            <div className="flex flex-1 items-center gap-2 rounded-xl bg-surface-1 px-3 py-1.5 hairline focus-within:border-white/30">
              <Search size={14} className="shrink-0 text-text-3" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar entre 65.000+ filmes, séries e animes…"
                className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-3"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Limpar busca"
                  onClick={() => setSearchQuery('')}
                  className="text-text-3 hover:text-white"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreferDubbedPtBr((v) => !v)}
              className={`flex min-h-[34px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-semibold hairline touch-manipulation transition whitespace-nowrap shrink-0 ${
                preferDubbedPtBr
                  ? 'bg-up/15 text-up'
                  : 'bg-surface-1 text-text-2 hover:text-white'
              }`}
            >
              <Languages size={13} />
              <span>{preferDubbedPtBr ? 'PT-BR / Dublado' : 'PT-BR & EN'}</span>
            </button>

            <button
              type="button"
              disabled={curating}
              onClick={() => void handleCurateNew()}
              className="flex min-h-[34px] items-center gap-1.5 rounded-xl bg-surface-2 px-3 text-[11px] font-semibold text-white hairline touch-manipulation transition hover:bg-surface-3 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <RefreshCw size={13} className={curating ? 'animate-spin' : ''} />
              <span className="hidden sm:inline">{curating ? 'Curando…' : 'IA Estreias'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* HERO AUTOPLAY WIDESCREEN (Zero Login Prompts, Zero YouTuber UI, Always Visible Cover Art) */}
      {heroItem ? (
        <section className="relative min-h-[410px] w-full overflow-hidden bg-[#0E1016] sm:min-h-[470px] lg:min-h-[530px]">
          <CinemaTrailerFrame
            key={`hero-${heroItem.id}-${heroItem.trailerYoutubeId || heroItem.directVideoUrl || 'art'}`}
            youtubeId={heroItem.trailerYoutubeId}
            videoUrl={heroItem.directVideoUrl}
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

          {/* Cinematic gradient vignettes blending cleanly into dark background */}
          <div className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#0B0B0D] via-[#0B0B0D]/65 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-44 bg-gradient-to-t from-[#0B0B0D] via-[#0B0B0D]/75 to-transparent" />

          {/* Left Hero Lockup */}
          <div className="relative z-20 flex min-h-[410px] flex-col justify-end px-4 pb-10 pt-16 sm:min-h-[470px] sm:px-8 sm:pb-14 lg:min-h-[530px]">
            <div className="max-w-xl space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/90">
                <span className="rounded bg-up px-1.5 py-0.5 text-[10px] font-black text-black">
                  SYNQ
                </span>
                <span>{heroItem.category}</span>
                {heroItem.dubbedPtBr && <span className="text-up">· Dublado PT-BR</span>}
                <span className="text-white/60">· {heroItem.releaseYear}</span>
              </div>

              <h1 className="text-3xl font-black uppercase leading-[1.02] tracking-tight text-white drop-shadow-lg sm:text-5xl [text-wrap:balance]">
                {heroItem.title}
              </h1>

              <p className="line-clamp-3 text-xs leading-relaxed text-white/85 drop-shadow sm:text-sm">
                {heroItem.synopsisPtBr}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => void openWatchModal(heroItem)}
                  className="flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-white px-5 text-xs font-bold text-black touch-manipulation transition hover:bg-white/90 sm:text-sm"
                >
                  <Play size={16} fill="currentColor" />
                  Assistir
                </button>

                <button
                  type="button"
                  onClick={() => toggleSaveItem(heroItem)}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold backdrop-blur-md touch-manipulation transition sm:text-sm ${
                    heroSaved
                      ? 'bg-up text-black'
                      : 'bg-white/20 text-white hover:bg-white/30'
                  }`}
                >
                  {heroSaved ? <Check size={16} /> : <Bookmark size={15} />}
                  <span>{heroSaved ? 'Salvo' : 'Salvar'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void openWatchModal(heroItem)}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-black/55 px-3.5 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-black/80"
                >
                  <Info size={15} />
                  <span>Mais Info</span>
                </button>

                <button
                  type="button"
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
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-black/55 px-3.5 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-black/80"
                >
                  <Users size={14} className="text-up" />
                  <span>Watch Party</span>
                </button>

                {candidates.length > 0 && (
                  <button
                    type="button"
                    disabled={advancing}
                    onClick={() => void handleAdvanceRound()}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-black/55 px-3.5 text-xs font-semibold text-white backdrop-blur-md hairline touch-manipulation transition hover:bg-black/80 disabled:opacity-45"
                  >
                    <Clapperboard size={14} className="text-up" />
                    <span>{advancing ? 'Trocando…' : 'Transmitir Mais Votado'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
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
      <div className="relative z-20 -mt-5 space-y-7 pt-1">
        {isSearching && (
          <div className="space-y-3">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 md:px-6">
              {(
                [
                  { key: 'all', label: 'Todos' },
                  { key: 'Grátis', label: 'Completos Grátis' },
                  { key: 'Filme', label: 'Filmes' },
                  { key: 'Série', label: 'Séries' },
                  { key: 'Anime', label: 'Animes' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setCategoryFilter(tab.key)}
                  className={`min-h-[34px] rounded-xl px-3 text-xs font-semibold transition whitespace-nowrap shrink-0 touch-manipulation ${
                    categoryFilter === tab.key
                      ? 'bg-up text-black'
                      : 'bg-surface-2 text-text-2 hairline hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <HorizontalCinemaRow
              title={`Resultados para "${searchQuery.trim()}"`}
              subtitle="Clique para assistir direto ou salvar na sua lista"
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
          </div>
        )}

        {/* Row 0: Saved by User (Persistent My List) */}
        {savedItems.length > 0 && (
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
        )}

        {/* Row 1: Live AI Voting Side-by-Side */}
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

        {/* Row 2: Free Full-Length Movies & Animes (No Login Required via Addons) */}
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

        {/* Row 3: Movies Side-by-Side (JustWatch BR + Cinemeta + iTunes BR) */}
        <HorizontalCinemaRow
          title="Filmes Populares PT-BR & EN"
          subtitle={`${(moviesRow.totalCount || 49000).toLocaleString('pt-BR')}+ filmes em catálogo`}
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

        {/* Row 4: Series Side-by-Side (JustWatch BR + Cinemeta) */}
        <HorizontalCinemaRow
          title="Séries em Alta PT-BR & EN"
          subtitle="Milhares de séries disponíveis lado a lado"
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

        {/* Row 5: Animes Side-by-Side (AniList + JustWatch BR) */}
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
                  {previewItem.dubbedPtBr && (
                    <span className="rounded bg-up/15 px-1.5 py-0.5 text-[10px] font-bold text-up shrink-0">
                      Dublado PT-BR
                    </span>
                  )}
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

            {/* Clean Chromeless SYNQ Player (MP4 or verified public video, auto-recovers on error) */}
            <CinemaTrailerFrame
              key={`modal-${previewItem.id}-${previewItem.trailerYoutubeId || previewItem.directVideoUrl || 'art'}`}
              youtubeId={previewItem.trailerYoutubeId}
              videoUrl={previewItem.directVideoUrl}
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
              className="aspect-video w-full"
            />

            {/* Details, Direct No-Login Playback Actions & Watch Party */}
            <div className="space-y-4 p-4 sm:p-5">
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
