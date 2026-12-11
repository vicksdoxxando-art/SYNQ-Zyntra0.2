import { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ExternalLink,
  Flame,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  TrendingUp,
  X,
} from 'lucide-react';
import type { CryptoAsset } from '@/store';
import { searchDirectDexScreener } from '@/services/cryptoClientFallback';
import { Sparkline } from '@/components/Sparkline';
import { Sheet } from '@/components/Sheet';
import { AnimatedIcon } from '@/components/AnimatedIcon';
import { GlassNavIcon } from '@/components/GlassNavIcon';
import { getSupabaseAuthToken } from '@/services/cloudSync';
import { formatPrice, sanitizeExternalUrl } from '@/utils/format';

interface CryptoViewProps {
  assets: CryptoAsset[];
  loading?: boolean;
  error?: string;
  lastUpdated?: number | null;
  onRefresh?: () => void;
  onToggleStar: (id: string) => void;
}

interface QuantMetrics {
  quantScore: number;
  probAltaPct: number;
  probLateralPct: number;
  probQuedaPct: number;
  confidencePct: number;
  ev24hPct: number;
  volatility24hPct: number;
  liquidityLogScore: number;
  turnoverRatio: number;
  buyPressurePct: number;
  momentumIndex: number;
  riskReward: number;
}

interface BestPickAnalysis {
  bestAssetId: string;
  bestSymbol: string;
  bestName: string;
  score: number;
  probAltaPct: number;
  riskLevel: string;
  marketRegime: string;
  headlinePtBr: string;
  reasoningPtBr: string;
  criteriaMatched: string[];
  quantMetrics?: QuantMetrics;
  runnerUps: Array<{
    assetId: string;
    symbol: string;
    name: string;
    score: number;
    probAltaPct: number;
    reasonPtBr: string;
  }>;
}

interface ProbabilitiesAnalysis {
  symbol: string;
  probAltaPct: number;
  probLateralPct: number;
  probQuedaPct: number;
  confidencePct: number;
  horizon: string;
  riskLevel: string;
  bullScenarioPtBr: string;
  bearScenarioPtBr: string;
  rationalePtBr: string;
  quantMetrics?: QuantMetrics;
  keySignals: Array<{
    label: string;
    impact: string;
  }>;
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

function formatChainBadge(chainId?: string): string | null {
  if (!chainId) return null;
  const map: Record<string, string> = {
    solana: 'SOL',
    ethereum: 'ETH',
    base: 'BASE',
    bsc: 'BSC',
    arbitrum: 'ARB',
    polygon: 'MATIC',
    avalanche: 'AVAX',
    sui: 'SUI',
    ton: 'TON',
  };
  return map[chainId.toLowerCase()] || chainId.slice(0, 4).toUpperCase();
}

export function CryptoView({
  assets,
  loading = false,
  error = '',
  lastUpdated = null,
  onRefresh,
  onToggleStar,
}: CryptoViewProps) {
  const [filter, setFilter] = useState<'all' | 'memes' | 'majors' | 'watchlist'>('all');
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<CryptoAsset[] | null>(null);
  const [searchingRemote, setSearchingRemote] = useState(false);
  const [selected, setSelected] = useState<CryptoAsset | null>(null);
  const [usdAmount, setUsdAmount] = useState('1000');

  // Gemini AI Filter (Best Pick)
  const [aiPickLoading, setAiPickLoading] = useState(false);
  const [aiPickError, setAiPickError] = useState('');
  const [aiPick, setAiPick] = useState<BestPickAnalysis | null>(null);

  // Gemini AI Probabilities (per asset)
  const [probLoading, setProbLoading] = useState(false);
  const [probError, setProbError] = useState('');
  const [probMap, setProbMap] = useState<Record<string, ProbabilitiesAnalysis>>({});

  // Auto-trigger live fetch if user enters DEX tab and no DEX/meme assets have loaded yet
  useEffect(() => {
    if (filter === 'memes' && !loading && onRefresh && !assets.some((a) => a.category === 'meme')) {
      onRefresh();
    }
  }, [filter]);

  // Live DexScreener + CoinGecko/Binance search across thousands of real memecoins & cryptos
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteResults(null);
      setSearchingRemote(false);
      return;
    }

    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(async () => {
      try {
        let matched: CryptoAsset[] | null = null;
        const res = await fetch(`/api/crypto/markets?q=${encodeURIComponent(trimmed)}`);
        const { data, isHtml } = await readJsonSafe<{ assets?: CryptoAsset[] }>(res);
        if (res.ok && !isHtml && Array.isArray(data?.assets)) {
          matched = data.assets;
        } else {
          const dexDirect = await searchDirectDexScreener(trimmed);
          const qLower = trimmed.toLowerCase();
          const localMajors = assets.filter(
            (a) =>
              a.category === 'major' &&
              (a.symbol.toLowerCase().includes(qLower) || a.name.toLowerCase().includes(qLower))
          );
          const merged = [...localMajors, ...dexDirect];
          if (merged.length > 0) matched = merged;
        }
        if (!cancelled && matched) {
          const starredMap = new Map(assets.map((a) => [a.id, Boolean(a.starred)]));
          setRemoteResults(
            matched.map((item) => ({
              ...item,
              starred: starredMap.get(item.id) || item.starred,
            }))
          );
        }
      } catch {
        // Fallback to local filter when offline
      } finally {
        if (!cancelled) setSearchingRemote(false);
      }
    }, 380);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const pool = remoteResults !== null ? remoteResults : assets;

  const visible = pool.filter((a) => {
    if (filter === 'watchlist' && !a.starred) return false;
    if (filter === 'memes' && a.category !== 'meme') return false;
    if (filter === 'majors' && a.category === 'meme') return false;
    if (!query.trim() || remoteResults !== null) return true;
    const q = query.toLowerCase();
    return (
      a.name.toLowerCase().includes(q) ||
      a.symbol.toLowerCase().includes(q) ||
      (a.chainId || '').toLowerCase().includes(q) ||
      (a.tokenAddress || '').toLowerCase().includes(q)
    );
  });

  const avgDelta24h =
    visible.length > 0
      ? Number(
          (
            visible.reduce((acc, a) => acc + (Number.isFinite(a.change24h) ? a.change24h : 0), 0) /
            visible.length
          ).toFixed(2)
        )
      : 0;

  const updatedLabel = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const handleRunAiFilter = async () => {
    const candidates = (visible.length > 0 ? visible : assets).slice(0, 18);
    if (candidates.length === 0) return;
    setAiPickLoading(true);
    setAiPickError('');
    try {
      const sbToken = getSupabaseAuthToken();
      const res = await fetch('/api/crypto/ai-analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sbToken ? { 'X-Supabase-Token': sbToken } : {}),
        },
        body: JSON.stringify({
          action: 'best_pick',
          category: filter === 'watchlist' ? 'all' : filter,
          assets: candidates,
        }),
      });
      const { data, isHtml } = await readJsonSafe<BestPickAnalysis>(res);
      if (!res.ok || !data) {
        setAiPickError(
          data?.error ||
            (isHtml
              ? 'O servidor /api não respondeu JSON nesta URL (recebeu página HTML). Publique o backend /api ou abra pela URL ativa do servidor.'
              : `Erro ao consultar o Filtro IA (HTTP ${res.status}).`)
        );
        return;
      }
      setAiPick(data);
    } catch {
      setAiPickError('Erro de conexão ao consultar o Filtro IA.');
    } finally {
      setAiPickLoading(false);
    }
  };

  const handleRunProbabilities = async (asset: CryptoAsset) => {
    setProbLoading(true);
    setProbError('');
    try {
      const sbToken = getSupabaseAuthToken();
      const res = await fetch('/api/crypto/ai-analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sbToken ? { 'X-Supabase-Token': sbToken } : {}),
        },
        body: JSON.stringify({
          action: 'probabilities',
          asset,
        }),
      });
      const { data, isHtml } = await readJsonSafe<ProbabilitiesAnalysis>(res);
      if (!res.ok || !data) {
        setProbError(
          data?.error ||
            (isHtml
              ? 'O servidor /api não respondeu JSON nesta URL (recebeu página HTML). Publique o backend /api ou abra pela URL ativa do servidor.'
              : `Falha ao calcular probabilidades com IA (HTTP ${res.status}).`)
        );
        return;
      }
      setProbMap((prev) => ({ ...prev, [asset.id]: data }));
    } catch {
      setProbError('Erro de conexão ao calcular probabilidades com IA.');
    } finally {
      setProbLoading(false);
    }
  };

  const openAssetById = (assetId: string, fallbackSymbol?: string) => {
    const allKnown = [...(remoteResults || []), ...assets];
    const found =
      allKnown.find((a) => a.id === assetId) ||
      (fallbackSymbol
        ? allKnown.find((a) => a.symbol.toLowerCase() === fallbackSymbol.toLowerCase())
        : undefined);
    if (found) {
      setProbError('');
      setSelected(found);
    }
  };

  const selectedProb = selected ? probMap[selected.id] : undefined;
  const totalTxns = selected?.txns24h
    ? selected.txns24h.buys + selected.txns24h.sells
    : 0;
  const buysPct =
    totalTxns > 0 && selected?.txns24h
      ? Math.round((selected.txns24h.buys / totalTxns) * 100)
      : 50;

  return (
    <div className="pb-20">
      <header className="sticky top-0 z-20 bg-bg/95 px-4 pt-3 pb-2.5 backdrop-blur-md hairline-b">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <GlassNavIcon name="crypto" size={34} />
            <div>
              <h1 className="text-base font-bold tracking-tight text-text">Cripto &amp; Memecoins</h1>
              <p className="text-[10px] text-text-3">DexScreener + Mercado Global ao Vivo</p>
            </div>
          </div>
          {onRefresh && (
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              aria-label="Atualizar cotações"
              className="flex h-8 items-center gap-1.5 rounded-lg bg-surface-1 px-2.5 text-[11px] font-semibold text-text hairline hover:bg-surface-2 disabled:opacity-50 shrink-0"
            >
              <AnimatedIcon
                icon={RefreshCw}
                variant="spin"
                size={12}
                className={loading ? 'animate-spin text-accent' : 'text-text-3'}
              />
              Atualizar
            </button>
          )}
        </div>

        {/* Filter Tabs */}
        <div className="no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Tudo' },
              { id: 'memes', label: 'Memecoins (DEX)' },
              { id: 'majors', label: 'Principais' },
              { id: 'watchlist', label: 'Favoritos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-cta text-cta-text'
                  : 'bg-surface-1 text-text-2 hover:text-text hairline'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Real-time Search across thousands of DexScreener memecoins & coins */}
        <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-surface-1 px-3 py-2 hairline">
          <Search size={14} strokeWidth={1.5} className="shrink-0 text-text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar BTC, PEPE, BONK ou endereço de contrato…"
            className="w-full bg-transparent text-xs text-text outline-none placeholder:text-text-3"
          />
          {searchingRemote && (
            <RefreshCw size={12} strokeWidth={1.5} className="shrink-0 animate-spin text-accent" />
          )}
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpar busca"
              className="text-text-3 hover:text-text"
            >
              <AnimatedIcon icon={X} size={13} />
            </button>
          )}
        </div>
      </header>

      {/* Quant Filter: Statistical 24h Snapshot */}
      <div className="space-y-3 px-4 pt-3 pb-2">
        <div className="rounded-2xl bg-surface-1 p-3.5 hairline">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                <SlidersHorizontal size={14} strokeWidth={1.5} className="text-accent" />
                Filtro Quantitativo · Destaque Estatístico 24h
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-text-3">
                <span>{visible.length} ativos ao vivo</span>
                {visible.length > 0 && (
                  <span
                    className={`font-mono font-medium tabular-nums ${
                      avgDelta24h >= 0 ? 'text-up' : 'text-down'
                    }`}
                  >
                    {avgDelta24h >= 0 ? '+' : ''}
                    {avgDelta24h.toFixed(2)}% média 24h
                  </span>
                )}
                {updatedLabel && <span>· {updatedLabel}</span>}
              </div>
            </div>

            <button
              type="button"
              disabled={aiPickLoading || visible.length === 0}
              onClick={() => void handleRunAiFilter()}
              className="liquid-glass-accent flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] font-bold transition hover:opacity-90 disabled:opacity-45 shrink-0"
            >
              <AnimatedIcon icon={SlidersHorizontal} size={12} />
              {aiPickLoading ? 'Processando…' : aiPick ? 'Recalcular Índice' : 'Análise Quantitativa'}
            </button>
          </div>

          {aiPickError && (
            <div className="mt-2.5 rounded-xl bg-down/15 px-3 py-2 text-[11px] text-down">
              {aiPickError}
            </div>
          )}

          {aiPick && (
            <div className="mt-3 space-y-2.5 rounded-xl bg-surface-2 p-3 hairline">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded bg-up/15 px-1.5 py-0.5 text-[10px] font-bold text-up">
                      <Flame size={10} strokeWidth={1.5} /> ÍNDICE QUANT {aiPick.score}/100
                    </span>
                    <span className="text-xs font-bold text-text">
                      {aiPick.bestSymbol} · {aiPick.bestName}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-text">{aiPick.headlinePtBr}</p>
                </div>

                <div className="shrink-0 text-right">
                  <div className="font-mono text-sm font-bold text-up tabular-nums">
                    {Math.round(aiPick.probAltaPct)}% F. Compradora
                  </div>
                  <div className="text-[10px] text-text-3">Volatilidade {aiPick.riskLevel}</div>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-text-2">{aiPick.reasoningPtBr}</p>

              {aiPick.quantMetrics && (
                <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-surface-1 p-2 text-[10px] hairline sm:grid-cols-4">
                  <div>
                    <span className="text-text-3">EV 24h</span>
                    <div className={`font-mono font-bold ${aiPick.quantMetrics.ev24hPct >= 0 ? 'text-up' : 'text-down'}`}>
                      {aiPick.quantMetrics.ev24hPct >= 0 ? '+' : ''}
                      {aiPick.quantMetrics.ev24hPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <span className="text-text-3">Índice Força Compradora</span>
                    <div className="font-mono font-bold text-text">{aiPick.quantMetrics.buyPressurePct}%</div>
                  </div>
                  <div>
                    <span className="text-text-3">Volatilidade</span>
                    <div className="font-mono font-bold text-text">{aiPick.quantMetrics.volatility24hPct}%</div>
                  </div>
                  <div className="hidden sm:block">
                    <span className="text-text-3">Risco / Retorno</span>
                    <div className="font-mono font-bold text-up">{aiPick.quantMetrics.riskReward}x</div>
                  </div>
                </div>
              )}

              {aiPick.criteriaMatched?.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {aiPick.criteriaMatched.slice(0, 4).map((crit) => (
                    <span
                      key={crit}
                      className="rounded bg-surface-2 px-2 py-0.5 text-[10px] text-text-2 hairline"
                    >
                      {crit}
                    </span>
                  ))}
                </div>
              )}

              {aiPick.runnerUps?.length > 0 && (
                <div className="space-y-1 pt-1 hairline-t">
                  <div className="text-[10px] font-semibold text-text-3">Outras opções no radar</div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {aiPick.runnerUps.slice(0, 2).map((ru) => (
                      <button
                        key={ru.assetId}
                        type="button"
                        onClick={() => openAssetById(ru.assetId, ru.symbol)}
                        className="rounded-lg bg-surface-1 px-2.5 py-1.5 text-left hover:bg-surface-2 hairline"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-text">
                          <span>{ru.symbol}</span>
                          <span className="font-mono text-up">{Math.round(ru.probAltaPct)}%</span>
                        </div>
                        <div className="truncate text-[10px] text-text-3">{ru.reasonPtBr}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => openAssetById(aiPick.bestAssetId, aiPick.bestSymbol)}
                className="liquid-glass-light flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold"
              >
                <AnimatedIcon icon={TrendingUp} size={13} />
                Abrir {aiPick.bestSymbol} &amp; Ver Análise Estatística
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Asset List — single list on mobile, clean responsive grid on tablet/desktop */}
      <div>
        {(loading && assets.length === 0) || (searchingRemote && visible.length === 0) ? (
          <p className="py-12 text-center text-xs text-text-2">
            {searchingRemote ? 'Buscando memecoins e pares na DexScreener…' : 'Carregando cotações reais…'}
          </p>
        ) : error && visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <p className="text-xs text-text-3">{error}</p>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="rounded-full bg-cta px-4 py-2 text-xs font-semibold text-cta-text"
              >
                Tentar novamente
              </button>
            )}
          </div>
        ) : visible.length === 0 ? (
          <p className="py-12 text-center text-xs text-text-3">
            {filter === 'watchlist'
              ? 'Nenhum ativo favoritado ainda.'
              : 'Nenhum token encontrado. Digite pelo menos 2 caracteres para buscar na DexScreener.'}
          </p>
        ) : (
          <div className="divide-y divide-hairline md:grid md:grid-cols-2 md:gap-2.5 md:divide-y-0 md:px-4 md:pb-4 lg:grid-cols-3">
            {visible.map((asset) => {
              const up = asset.change24h >= 0;
              const chainTag = formatChainBadge(asset.chainId);
              return (
                <div
                  key={asset.id}
                  className="flex items-center justify-between gap-2.5 px-4 py-3 transition hover:bg-surface-1/60 md:rounded-2xl md:bg-surface-1/40 md:px-3.5 md:hairline"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setProbError('');
                      setSelected(asset);
                    }}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2.5 text-left"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {asset.logoUrl ? (
                        <img
                          src={asset.logoUrl}
                          alt={asset.symbol}
                          referrerPolicy="no-referrer"
                          className="h-8 w-8 shrink-0 rounded-full bg-surface-2 object-cover"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[10px] font-bold text-text">
                          {asset.symbol.slice(0, 3)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-text">
                            {asset.symbol}
                          </span>
                          {chainTag && (
                            <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] font-semibold text-text-2 hairline">
                              {chainTag}
                            </span>
                          )}
                          {asset.category === 'meme' && !chainTag && (
                            <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-600 dark:text-amber-300">
                              MEME
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-text-3">
                          {asset.name}
                          {asset.liquidityFormatted ? ` · Liq ${asset.liquidityFormatted}` : ` · Vol ${asset.volume24h}`}
                        </div>
                      </div>
                    </div>

                    <Sparkline data={asset.sparkline} up={up} width={58} height={24} />

                    <div className="min-w-[80px] text-right shrink-0">
                      <div className="font-mono text-xs font-semibold tabular-nums text-text">
                        ${formatPrice(asset.price)}
                      </div>
                      <div
                        className={`flex items-center justify-end gap-0.5 font-mono text-[11px] tabular-nums ${
                          up ? 'text-up' : 'text-down'
                        }`}
                      >
                        {up ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                        {up ? '+' : ''}
                        {asset.change24h.toFixed(2)}%
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleStar(asset.id)}
                    aria-label={`Favoritar ${asset.symbol}`}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
                      asset.starred ? 'text-accent' : 'text-text-3 hover:text-text'
                    }`}
                  >
                    <AnimatedIcon
                      icon={Star}
                      variant="pulse"
                      active={Boolean(asset.starred)}
                      size={15}
                      fill={asset.starred ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Fixed Educational / Mathematical Financial Compliance Footer */}
      <footer className="mx-4 mt-4 rounded-2xl bg-surface-1/80 p-3.5 text-[11px] leading-relaxed text-text-3 hairline">
        <strong className="text-text">Aviso Legal (Compliance Financeiro):</strong> Os dados, gráficos e cálculos
        estatísticos exibidos nesta seção têm caráter exclusivamente matemático, informativo e educacional. Não
        constituem recomendação de compra, venda ou aconselhamento financeiro ou de investimentos.
      </footer>

      {/* Asset Detail & Statistical Analysis Sheet */}
      <Sheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.name} (${selected.symbol})` : ''}
        maxHeight="92vh"
      >
        {selected && (
          <div className="space-y-4 p-4 pb-8">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-2xl font-bold tabular-nums text-text">
                  ${formatPrice(selected.price)}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-text-3">
                  {selected.chainId && (
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 font-semibold text-text uppercase hairline">
                      {selected.chainId}
                    </span>
                  )}
                  {selected.dexId && <span>DEX: {selected.dexId}</span>}
                  {typeof selected.change1h === 'number' && (
                    <span className={selected.change1h >= 0 ? 'text-up' : 'text-down'}>
                      1h: {selected.change1h >= 0 ? '+' : ''}
                      {selected.change1h.toFixed(2)}%
                    </span>
                  )}
                </div>
              </div>

              <div
                className={`flex items-center gap-1 font-mono text-sm font-semibold tabular-nums ${
                  selected.change24h >= 0 ? 'text-up' : 'text-down'
                }`}
              >
                {selected.change24h >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
                {selected.change24h >= 0 ? '+' : ''}
                {selected.change24h.toFixed(2)}% (24h)
              </div>
            </div>

            <div className="rounded-2xl bg-surface-2 p-3.5 hairline">
              <Sparkline
                data={selected.sparkline}
                up={selected.change24h >= 0}
                width={340}
                height={96}
                className="w-full"
              />
            </div>

            {/* Quant Statistical Analysis Card */}
            <div className="space-y-3 rounded-2xl bg-surface-2 p-3.5 hairline">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-text">
                  <SlidersHorizontal size={14} strokeWidth={1.5} className="text-accent" />
                  Análise Quantitativa 24h
                </div>
                <button
                  type="button"
                  disabled={probLoading}
                  onClick={() => void handleRunProbabilities(selected)}
                  className="liquid-glass-accent rounded-lg px-3 py-1.5 text-[11px] font-bold transition hover:opacity-90 disabled:opacity-45"
                >
                  {probLoading
                    ? 'Calculando…'
                    : selectedProb
                      ? 'Recalcular Estatística'
                      : 'Calcular Análise Estatística'}
                </button>
              </div>

              {probError && (
                <div className="rounded-xl bg-down/15 px-3 py-2 text-[11px] text-down">
                  {probError}
                </div>
              )}

              {selectedProb ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-text-3">
                    <span>Horizonte: {selectedProb.horizon}</span>
                    <span>
                      Consistência Estatística: <strong className="text-text">{Math.round(selectedProb.confidencePct)}%</strong> · Volatilidade {selectedProb.riskLevel}
                    </span>
                  </div>

                  {/* Statistical Strength Bars */}
                  <div className="space-y-2">
                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-semibold">
                        <span className="text-up">Índice de Força Compradora</span>
                        <span className="font-mono text-up">{Math.round(selectedProb.probAltaPct)}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-up transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, selectedProb.probAltaPct))}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-medium">
                        <span className="text-text-2">Consolidação / Lateral</span>
                        <span className="font-mono text-text-2">{Math.round(selectedProb.probLateralPct)}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-text-3/45 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, selectedProb.probLateralPct))}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-semibold">
                        <span className="text-down">Índice de Pressão Vendedora</span>
                        <span className="font-mono text-down">{Math.round(selectedProb.probQuedaPct)}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className="h-full rounded-full bg-down transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, selectedProb.probQuedaPct))}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {selectedProb.quantMetrics && (
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-1 p-2.5 text-[11px] hairline sm:grid-cols-4">
                      <div>
                        <div className="text-[10px] text-text-3">Valor Esperado (EV)</div>
                        <div
                          className={`font-mono font-bold ${
                            selectedProb.quantMetrics.ev24hPct >= 0 ? 'text-up' : 'text-down'
                          }`}
                        >
                          {selectedProb.quantMetrics.ev24hPct >= 0 ? '+' : ''}
                          {selectedProb.quantMetrics.ev24hPct.toFixed(2)}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-text-3">Volatilidade 24h</div>
                        <div className="font-mono font-bold text-text">
                          {selectedProb.quantMetrics.volatility24hPct}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-text-3">Fluxo Bayesiano</div>
                        <div className="font-mono font-bold text-text">
                          {selectedProb.quantMetrics.buyPressurePct}% compra
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-text-3">Risco / Retorno</div>
                        <div className="font-mono font-bold text-up">
                          {selectedProb.quantMetrics.riskReward}x · {selectedProb.quantMetrics.quantScore}/100
                        </div>
                      </div>
                    </div>
                  )}

                  <p className="text-xs leading-relaxed text-text-2">{selectedProb.rationalePtBr}</p>

                  <div className="grid grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                    <div className="rounded-xl bg-surface-1 p-2.5 hairline">
                      <div className="font-semibold text-up">Tendência Estatística Positiva</div>
                      <div className="mt-1 text-text-2">{selectedProb.bullScenarioPtBr}</div>
                    </div>
                    <div className="rounded-xl bg-surface-1 p-2.5 hairline">
                      <div className="font-semibold text-down">Fatores de Volatilidade</div>
                      <div className="mt-1 text-text-2">{selectedProb.bearScenarioPtBr}</div>
                    </div>
                  </div>

                  {selectedProb.keySignals?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedProb.keySignals.map((sig, i) => (
                        <span
                          key={`${sig.label}-${i}`}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium hairline ${
                            sig.impact === 'positivo'
                              ? 'bg-up/10 text-up'
                              : sig.impact === 'negativo'
                                ? 'bg-down/10 text-down'
                                : 'bg-surface-3 text-text-2'
                          }`}
                        >
                          {sig.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-text-3">
                  Toque em &ldquo;Calcular Análise Estatística&rdquo; para processar métricas on-chain, liquidez e índices matemáticos de fluxo e volatilidade (uso estritamente educacional).
                </p>
              )}
            </div>

            {/* Market Metrics */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-surface-2 p-3 hairline">
                <div className="text-[11px] text-text-3">
                  {selected.fdvFormatted ? 'FDV / Cap.' : 'Valor de Mercado'}
                </div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-text">
                  {selected.fdvFormatted || selected.marketCap}
                </div>
              </div>
              <div className="rounded-xl bg-surface-2 p-3 hairline">
                <div className="text-[11px] text-text-3">Volume 24h</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-text">
                  {selected.volume24h}
                </div>
              </div>
              {selected.liquidityFormatted ? (
                <div className="rounded-xl bg-surface-2 p-3 hairline">
                  <div className="text-[11px] text-text-3">Liquidez DEX</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-text">
                    {selected.liquidityFormatted}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-surface-2 p-3 hairline">
                  <div className="text-[11px] text-text-3">Máxima 24h</div>
                  <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-text">
                    ${formatPrice(selected.high24h)}
                  </div>
                </div>
              )}
              <div className="rounded-xl bg-surface-2 p-3 hairline">
                <div className="text-[11px] text-text-3">Mínima 24h</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-text">
                  ${formatPrice(selected.low24h)}
                </div>
              </div>
            </div>

            {totalTxns > 0 && selected.txns24h && (
              <div className="rounded-xl bg-surface-2 p-3 hairline">
                <div className="mb-1.5 flex justify-between text-[11px]">
                  <span className="font-semibold text-up">
                    Compras 24h: {selected.txns24h.buys.toLocaleString('pt-BR')} ({buysPct}%)
                  </span>
                  <span className="font-semibold text-down">
                    Vendas 24h: {selected.txns24h.sells.toLocaleString('pt-BR')} ({100 - buysPct}%)
                  </span>
                </div>
                <div className="flex h-2 overflow-hidden rounded-full bg-down">
                  <div className="h-full bg-up" style={{ width: `${buysPct}%` }} />
                </div>
              </div>
            )}

            <div className="rounded-xl bg-surface-2 p-3.5 hairline">
              <div className="mb-2 text-xs font-medium text-text-2">Conversor Rápido</div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-1 items-center gap-1.5 rounded-lg bg-surface-3 px-3 py-2">
                  <span className="text-xs text-text-3">$</span>
                  <input
                    type="number"
                    min="0"
                    value={usdAmount}
                    onChange={(e) => setUsdAmount(e.target.value)}
                    className="w-full bg-transparent font-mono text-sm tabular-nums text-text outline-none"
                  />
                </div>
                <span className="text-xs text-text-3">=</span>
                <div className="flex-1 rounded-lg bg-surface-3 px-3 py-2 text-right font-mono text-sm tabular-nums text-text">
                  {(Number(usdAmount || 0) / Math.max(0.0000000001, selected.price)).toFixed(4)} {selected.symbol}
                </div>
              </div>
            </div>

            {(() => {
              const safeDexUrl = selected.dexUrl ? sanitizeExternalUrl(selected.dexUrl) : null;
              return safeDexUrl ? (
                <a
                  href={safeDexUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="liquid-glass-light flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full text-xs font-semibold"
                >
                  <ExternalLink size={14} strokeWidth={1.5} />
                  Abrir par completo na DexScreener
                </a>
              ) : null;
            })()}

            <div className="rounded-xl bg-surface-1 p-3 text-[10px] leading-relaxed text-text-3 hairline">
              <strong className="text-text-2">Aviso Legal:</strong> Análise estatística e matemática apenas para fins
              informativos e educacionais. Não representa recomendação de compra, venda ou consultoria financeira.
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
