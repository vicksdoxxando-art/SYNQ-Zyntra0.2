import { GoogleGenAI, Type } from '@google/genai';

export interface CryptoAssetPayload {
  id: string;
  symbol: string;
  name: string;
  price: number;
  change24h: number;
  change1h?: number;
  change5m?: number;
  marketCap: string;
  volume24h: string;
  high24h: number;
  low24h: number;
  sparkline: number[];
  category?: 'major' | 'meme';
  source?: 'coingecko' | 'coincap' | 'dexscreener';
  chainId?: string;
  dexId?: string;
  pairAddress?: string;
  tokenAddress?: string;
  dexUrl?: string;
  logoUrl?: string;
  liquidityUsd?: number;
  liquidityFormatted?: string;
  fdvUsd?: number;
  fdvFormatted?: string;
  txns24h?: { buys: number; sells: number };
  pairCreatedAt?: number;
}

interface DexPairRaw {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  txns?: {
    m5?: { buys?: number; sells?: number };
    h1?: { buys?: number; sells?: number };
    h6?: { buys?: number; sells?: number };
    h24?: { buys?: number; sells?: number };
  };
  volume?: {
    m5?: number;
    h1?: number;
    h6?: number;
    h24?: number;
  };
  priceChange?: {
    m5?: number;
    h1?: number;
    h6?: number;
    h24?: number;
  };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: { imageUrl?: string };
}

interface DexBoostRaw {
  chainId?: string;
  tokenAddress?: string;
  icon?: string;
  totalAmount?: number;
}

const KNOWN_MEME_SYMBOLS = new Set([
  'DOGE',
  'SHIB',
  'PEPE',
  'WIF',
  'BONK',
  'FLOKI',
  'TRUMP',
  'PENGU',
  'SPX',
  'FARTCOIN',
  'BRETT',
  'POPCAT',
  'MOG',
  'MEW',
  'NEIRO',
  'TURBO',
  'MEME',
  'PNUT',
  'BOME',
  'AI16Z',
  'GOAT',
  'TOSHI',
  'GIGA',
  'MOODENG',
]);

const PREFERRED_DEX_CHAINS = ['solana', 'base', 'ethereum', 'bsc', 'arbitrum', 'sui', 'ton'];

let defaultMarketCache: {
  updatedAt: number;
  assets: CryptoAssetPayload[];
  sources: string[];
} | null = null;

const searchCache = new Map<
  string,
  { updatedAt: number; assets: CryptoAssetPayload[]; sources: string[] }
>();

export function formatCompactUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '$0';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

function priceAtBackoff(current: number, pctChange: number): number {
  if (!Number.isFinite(current) || current <= 0) return 0;
  if (!Number.isFinite(pctChange)) return current;
  const divisor = Math.max(0.08, 1 + pctChange / 100);
  return current / divisor;
}

function buildIntradaySparkline(
  price: number,
  c24h: number,
  c6h: number,
  c1h: number,
  c5m: number
): number[] {
  const p24 = priceAtBackoff(price, c24h);
  const p6 = priceAtBackoff(price, c6h);
  const p1 = priceAtBackoff(price, c1h);
  const p5 = priceAtBackoff(price, c5m);
  const mid1 = (p24 + p6) / 2;
  const mid2 = (p6 + p1) / 2;
  const mid3 = (p1 + p5) / 2;
  return [p24, mid1, p6, mid2, p1, mid3, p5, price].filter((v) => Number.isFinite(v) && v > 0);
}

function mapDexPairToAsset(pair: DexPairRaw, iconFallback?: string): CryptoAssetPayload | null {
  const price = Number(pair.priceUsd || 0);
  if (!Number.isFinite(price) || price <= 0) return null;
  const symbol = String(pair.baseToken?.symbol || '').trim().toUpperCase();
  const name = String(pair.baseToken?.name || symbol || '').trim();
  const chainId = String(pair.chainId || 'dex').toLowerCase();
  const tokenAddress = String(pair.baseToken?.address || '').trim();
  const pairAddress = String(pair.pairAddress || '').trim();
  if (!symbol || !tokenAddress) return null;

  const c24h = Number(pair.priceChange?.h24 ?? 0);
  const c6h = Number(pair.priceChange?.h6 ?? c24h * 0.45);
  const c1h = Number(pair.priceChange?.h1 ?? 0);
  const c5m = Number(pair.priceChange?.m5 ?? 0);
  const liqUsd = Number(pair.liquidity?.usd ?? 0);
  const vol24h = Number(pair.volume?.h24 ?? 0);
  const fdvUsd = Number(pair.fdv ?? pair.marketCap ?? 0);
  const spark = buildIntradaySparkline(price, c24h, c6h, c1h, c5m);
  const high24h = spark.length > 0 ? Math.max(...spark, price) : price;
  const low24h = spark.length > 0 ? Math.min(...spark, price) : price;

  return {
    id: `dex:${chainId}:${tokenAddress}`,
    symbol,
    name: name || symbol,
    price,
    change24h: Number(c24h.toFixed(2)),
    change1h: Number(c1h.toFixed(2)),
    change5m: Number(c5m.toFixed(2)),
    marketCap: fdvUsd > 0 ? formatCompactUsd(fdvUsd) : formatCompactUsd(liqUsd),
    volume24h: formatCompactUsd(vol24h),
    high24h,
    low24h,
    sparkline: spark.length >= 2 ? spark : [price, price],
    category: 'meme',
    source: 'dexscreener',
    chainId,
    dexId: pair.dexId,
    pairAddress,
    tokenAddress,
    dexUrl:
      pair.url ||
      (pairAddress ? `https://dexscreener.com/${chainId}/${pairAddress}` : undefined),
    logoUrl: pair.info?.imageUrl || iconFallback,
    liquidityUsd: liqUsd,
    liquidityFormatted: formatCompactUsd(liqUsd),
    fdvUsd,
    fdvFormatted: fdvUsd > 0 ? formatCompactUsd(fdvUsd) : undefined,
    txns24h: {
      buys: Number(pair.txns?.h24?.buys ?? 0),
      sells: Number(pair.txns?.h24?.sells ?? 0),
    },
    pairCreatedAt: pair.pairCreatedAt,
  };
}

function dedupeDexPairs(pairs: DexPairRaw[], iconMap?: Map<string, string>): CryptoAssetPayload[] {
  const bestByToken = new Map<string, { asset: CryptoAssetPayload; score: number }>();

  for (const pair of pairs) {
    const chain = String(pair.chainId || '').toLowerCase();
    const addr = String(pair.baseToken?.address || '').toLowerCase();
    if (!chain || !addr) continue;
    const key = `${chain}:${addr}`;
    const mapped = mapDexPairToAsset(pair, iconMap?.get(key));
    if (!mapped) continue;

    const liq = mapped.liquidityUsd || 0;
    const vol = Number(pair.volume?.h24 || 0);
    const score = liq * 1.2 + vol * 0.6;
    const existing = bestByToken.get(key);
    if (!existing || score > existing.score) {
      bestByToken.set(key, { asset: mapped, score });
    }
  }

  return Array.from(bestByToken.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.asset);
}

async function fetchCoinGeckoTop(): Promise<CryptoAssetPayload[]> {
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=40&page=1&sparkline=true&price_change_percentage=1h,24h',
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      id: string;
      symbol: string;
      name: string;
      image?: string;
      current_price: number;
      price_change_percentage_1h_in_currency?: number | null;
      price_change_percentage_24h?: number | null;
      market_cap?: number;
      total_volume?: number;
      high_24h?: number;
      low_24h?: number;
      sparkline_in_7d?: { price?: number[] };
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => Number(r.current_price) > 0)
      .map((r) => {
        const sym = String(r.symbol || '').toUpperCase();
        const rawSpark = r.sparkline_in_7d?.price ?? [];
        const sliced = rawSpark.length > 24 ? rawSpark.slice(-24) : rawSpark;
        const price = Number(r.current_price || 0);
        return {
          id: r.id,
          symbol: sym,
          name: r.name,
          price,
          change24h: Number((r.price_change_percentage_24h || 0).toFixed(2)),
          change1h:
            typeof r.price_change_percentage_1h_in_currency === 'number'
              ? Number(r.price_change_percentage_1h_in_currency.toFixed(2))
              : undefined,
          marketCap: formatCompactUsd(Number(r.market_cap || 0)),
          volume24h: formatCompactUsd(Number(r.total_volume || 0)),
          high24h: Number(r.high_24h || price),
          low24h: Number(r.low_24h || price),
          sparkline: sliced.length >= 2 ? sliced : [price, price],
          category: KNOWN_MEME_SYMBOLS.has(sym) ? ('meme' as const) : ('major' as const),
          source: 'coingecko' as const,
          logoUrl: r.image,
        };
      });
  } catch {
    return [];
  }
}

async function fetchCoinCapTop(): Promise<CryptoAssetPayload[]> {
  try {
    const res = await fetch('https://api.coincap.io/v2/assets?limit=25', {
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        symbol: string;
        name: string;
        priceUsd: string;
        changePercent24Hr: string;
        marketCapUsd: string;
        volumeUsd24Hr: string;
      }>;
    };
    return (json.data ?? [])
      .filter((r) => Number(r.priceUsd) > 0)
      .map((r) => {
        const price = Number(r.priceUsd || 0);
        const change = Number(Number(r.changePercent24Hr || 0).toFixed(2));
        const prevApprox = priceAtBackoff(price, change);
        const sym = String(r.symbol || '').toUpperCase();
        return {
          id: r.id,
          symbol: sym,
          name: r.name,
          price,
          change24h: change,
          marketCap: formatCompactUsd(Number(r.marketCapUsd || 0)),
          volume24h: formatCompactUsd(Number(r.volumeUsd24Hr || 0)),
          high24h: Math.max(price, prevApprox),
          low24h: Math.min(price, prevApprox),
          sparkline: [prevApprox, (prevApprox + price) / 2, price],
          category: KNOWN_MEME_SYMBOLS.has(sym) ? ('meme' as const) : ('major' as const),
          source: 'coincap' as const,
        };
      });
  } catch {
    return [];
  }
}

async function fetchDexScreenerTrendingMemecoins(): Promise<CryptoAssetPayload[]> {
  try {
    const [topRes, latestRes] = await Promise.all([
      fetch('https://api.dexscreener.com/token-boosts/top/v1', {
        signal: AbortSignal.timeout(7000),
      }),
      fetch('https://api.dexscreener.com/token-boosts/latest/v1', {
        signal: AbortSignal.timeout(7000),
      }),
    ]);

    const rawBoosts: DexBoostRaw[] = [];
    if (topRes.ok) {
      const topJson = (await topRes.json()) as DexBoostRaw[];
      if (Array.isArray(topJson)) rawBoosts.push(...topJson);
    }
    if (latestRes.ok) {
      const latestJson = (await latestRes.json()) as DexBoostRaw[];
      if (Array.isArray(latestJson)) rawBoosts.push(...latestJson);
    }

    const byChain = new Map<string, string[]>();
    const iconMap = new Map<string, string>();
    const seen = new Set<string>();

    for (const item of rawBoosts) {
      const chain = String(item.chainId || '').toLowerCase();
      const addr = String(item.tokenAddress || '').trim();
      if (!chain || !addr) continue;
      const key = `${chain}:${addr.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (item.icon) iconMap.set(key, item.icon);
      const list = byChain.get(chain) ?? [];
      if (list.length < 25) {
        list.push(addr);
        byChain.set(chain, list);
      }
    }

    const targetChains = PREFERRED_DEX_CHAINS.filter((c) => (byChain.get(c)?.length || 0) > 0).slice(
      0,
      4
    );
    if (targetChains.length === 0) {
      for (const [chain] of byChain) {
        targetChains.push(chain);
        if (targetChains.length >= 4) break;
      }
    }

    const pairBatches = await Promise.all(
      targetChains.map(async (chain) => {
        const addrs = byChain.get(chain) ?? [];
        if (addrs.length === 0) return [] as DexPairRaw[];
        try {
          const r = await fetch(
            `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${addrs.join(',')}`,
            { signal: AbortSignal.timeout(7000) }
          );
          if (!r.ok) return [] as DexPairRaw[];
          const data = (await r.json()) as DexPairRaw[];
          return Array.isArray(data) ? data : [];
        } catch {
          return [] as DexPairRaw[];
        }
      })
    );

    const allPairs = pairBatches.flat();
    return dedupeDexPairs(allPairs, iconMap)
      .filter((a) => (a.liquidityUsd || 0) >= 1500)
      .slice(0, 45);
  } catch {
    return [];
  }
}

async function searchDexScreenerPairs(query: string): Promise<CryptoAssetPayload[]> {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { pairs?: DexPairRaw[] };
    const pairs = Array.isArray(json.pairs) ? json.pairs : [];
    return dedupeDexPairs(pairs).slice(0, 45);
  } catch {
    return [];
  }
}

function filterByMode(
  assets: CryptoAssetPayload[],
  mode: string
): CryptoAssetPayload[] {
  if (mode === 'memes') return assets.filter((a) => a.category === 'meme');
  if (mode === 'majors') return assets.filter((a) => a.category !== 'meme');
  return assets;
}

export async function fetchLiveMarkets(params: {
  mode?: string;
  q?: string;
}): Promise<{
  assets: CryptoAssetPayload[];
  updatedAt: number;
  sources: string[];
}> {
  const mode = (params.mode || 'all').toLowerCase();
  const q = (params.q || '').trim();

  if (q.length >= 2) {
    const cacheKey = q.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached && Date.now() - cached.updatedAt < 20_000) {
      return {
        assets: filterByMode(cached.assets, mode),
        updatedAt: cached.updatedAt,
        sources: cached.sources,
      };
    }

    const [dexResults, baseMarkets] = await Promise.all([
      searchDexScreenerPairs(q),
      defaultMarketCache && Date.now() - defaultMarketCache.updatedAt < 120_000
        ? Promise.resolve(defaultMarketCache.assets)
        : fetchCoinGeckoTop().then((cg) => (cg.length > 0 ? cg : fetchCoinCapTop())),
    ]);

    const normQ = q.toLowerCase();
    const matchingMajors = baseMarkets.filter(
      (a) =>
        a.symbol.toLowerCase().includes(normQ) ||
        a.name.toLowerCase().includes(normQ) ||
        a.id.toLowerCase().includes(normQ)
    );

    const merged = [...matchingMajors, ...dexResults];
    const sources: string[] = [];
    if (matchingMajors.length > 0) sources.push('coingecko');
    if (dexResults.length > 0) sources.push('dexscreener');

    const entry = { updatedAt: Date.now(), assets: merged, sources };
    if (searchCache.size > 40) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, entry);

    return {
      assets: filterByMode(merged, mode),
      updatedAt: entry.updatedAt,
      sources,
    };
  }

  if (defaultMarketCache && Date.now() - defaultMarketCache.updatedAt < 35_000) {
    return {
      assets: filterByMode(defaultMarketCache.assets, mode),
      updatedAt: defaultMarketCache.updatedAt,
      sources: defaultMarketCache.sources,
    };
  }

  const [cgAssets, dexMemes] = await Promise.all([
    fetchCoinGeckoTop(),
    fetchDexScreenerTrendingMemecoins(),
  ]);

  let majors = cgAssets;
  const sources: string[] = [];
  if (majors.length > 0) {
    sources.push('coingecko');
  } else {
    majors = await fetchCoinCapTop();
    if (majors.length > 0) sources.push('coincap');
  }
  if (dexMemes.length > 0) {
    sources.push('dexscreener');
  }

  if (majors.length === 0 && dexMemes.length === 0) {
    if (defaultMarketCache) {
      return {
        assets: filterByMode(defaultMarketCache.assets, mode),
        updatedAt: defaultMarketCache.updatedAt,
        sources: defaultMarketCache.sources,
      };
    }
    throw new Error('Serviço de cotações indisponível no momento.');
  }

  // Interleave top majors + trending DEX memecoins so "Tudo" showcases both immediately
  const combined: CryptoAssetPayload[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (item: CryptoAssetPayload) => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    combined.push(item);
  };

  for (const m of majors.slice(0, 12)) pushUnique(m);
  for (const d of dexMemes.slice(0, 18)) pushUnique(d);
  for (const m of majors.slice(12)) pushUnique(m);
  for (const d of dexMemes.slice(18)) pushUnique(d);

  defaultMarketCache = {
    updatedAt: Date.now(),
    assets: combined,
    sources,
  };

  return {
    assets: filterByMode(combined, mode),
    updatedAt: defaultMarketCache.updatedAt,
    sources,
  };
}

export interface GeminiAnalysisResult {
  status: number;
  data?: unknown;
  error?: string;
}

function getGeminiClient(): { ai?: GoogleGenAI; error?: string } {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      error:
        'Chave Gemini (GEMINI_API_KEY) não configurada no servidor. Configure nos Secrets do ambiente para usar os filtros e probabilidades por IA.',
    };
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return { ai };
}

function compactAssetForPrompt(a: CryptoAssetPayload) {
  return {
    id: a.id,
    symbol: a.symbol,
    name: a.name,
    category: a.category || 'major',
    chainId: a.chainId || 'cex',
    priceUsd: a.price,
    change5mPct: a.change5m ?? null,
    change1hPct: a.change1h ?? null,
    change24hPct: a.change24h,
    volume24h: a.volume24h,
    marketCapOrFdv: a.fdvFormatted || a.marketCap,
    liquidityUsd: a.liquidityUsd ?? null,
    txns24h: a.txns24h ?? null,
  };
}

export async function runCryptoGeminiAnalysis(body: {
  action?: string;
  category?: string;
  asset?: CryptoAssetPayload;
  assets?: CryptoAssetPayload[];
}): Promise<GeminiAnalysisResult> {
  const { ai, error: keyError } = getGeminiClient();
  if (!ai) {
    return { status: 503, error: keyError };
  }

  const action = body.action === 'probabilities' ? 'probabilities' : 'best_pick';
  const category = typeof body.category === 'string' ? body.category : 'all';

  try {
    if (action === 'best_pick') {
      let candidates = Array.isArray(body.assets) ? body.assets : [];
      if (candidates.length === 0) {
        const live = await fetchLiveMarkets({ mode: category });
        candidates = live.assets;
      }
      if (candidates.length === 0) {
        return { status: 400, error: 'Nenhum ativo disponível para análise no momento.' };
      }

      const compactList = candidates.slice(0, 28).map(compactAssetForPrompt);

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analise estes dados reais ao vivo de mercado cripto e DEX/memecoins (categoria="${category}") e filtre o MELHOR ativo do momento equilibrando momentum real, liquidez/volume saudável, fluxo comprador vs vendedor (txns24h) e controle de risco. Ativos disponíveis:\n${JSON.stringify(compactList)}`,
        config: {
          systemInstruction:
            'Você é um analista quantitativo de criptomoedas e memecoins on-chain. Escolha obrigatoriamente bestAssetId exatamente igual a um dos campos "id" fornecidos na lista. Responda estritamente em Português do Brasil de forma objetiva, técnica e transparente sobre riscos.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              bestAssetId: { type: Type.STRING },
              bestSymbol: { type: Type.STRING },
              bestName: { type: Type.STRING },
              score: { type: Type.NUMBER },
              probAltaPct: { type: Type.NUMBER },
              riskLevel: { type: Type.STRING },
              marketRegime: { type: Type.STRING },
              headlinePtBr: { type: Type.STRING },
              reasoningPtBr: { type: Type.STRING },
              criteriaMatched: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              runnerUps: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    assetId: { type: Type.STRING },
                    symbol: { type: Type.STRING },
                    name: { type: Type.STRING },
                    score: { type: Type.NUMBER },
                    probAltaPct: { type: Type.NUMBER },
                    reasonPtBr: { type: Type.STRING },
                  },
                  required: ['assetId', 'symbol', 'name', 'score', 'probAltaPct', 'reasonPtBr'],
                },
              },
            },
            required: [
              'bestAssetId',
              'bestSymbol',
              'bestName',
              'score',
              'probAltaPct',
              'riskLevel',
              'marketRegime',
              'headlinePtBr',
              'reasoningPtBr',
              'criteriaMatched',
              'runnerUps',
            ],
          },
        },
      });

      const raw = response.text;
      if (!raw) {
        return { status: 502, error: 'A IA não retornou resposta estruturada.' };
      }
      const parsed = JSON.parse(raw);
      return { status: 200, data: parsed };
    }

    // Probabilities analysis for a single asset
    const target = body.asset;
    if (!target || !target.symbol) {
      return { status: 400, error: 'Selecione um token para calcular probabilidades.' };
    }

    const compactTarget = compactAssetForPrompt(target);
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Calcule as probabilidades estatísticas de movimento de curto prazo (próximas 24h) para este ativo com base em suas métricas reais ao vivo (variação 5m/1h/24h, liquidez, FDV, volume e razão compras/vendas):\n${JSON.stringify(compactTarget)}`,
      config: {
        systemInstruction:
          'Você é uma IA quantitativa de probabilidades em mercados cripto e DEX. Garanta que probAltaPct + probLateralPct + probQuedaPct somem exatamente 100. Seja realista com memecoins de baixa liquidez (alerta de risco alto/extremo) e responda em Português do Brasil.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            symbol: { type: Type.STRING },
            probAltaPct: { type: Type.NUMBER },
            probLateralPct: { type: Type.NUMBER },
            probQuedaPct: { type: Type.NUMBER },
            confidencePct: { type: Type.NUMBER },
            horizon: { type: Type.STRING },
            riskLevel: { type: Type.STRING },
            bullScenarioPtBr: { type: Type.STRING },
            bearScenarioPtBr: { type: Type.STRING },
            rationalePtBr: { type: Type.STRING },
            keySignals: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  impact: { type: Type.STRING },
                },
                required: ['label', 'impact'],
              },
            },
          },
          required: [
            'symbol',
            'probAltaPct',
            'probLateralPct',
            'probQuedaPct',
            'confidencePct',
            'horizon',
            'riskLevel',
            'bullScenarioPtBr',
            'bearScenarioPtBr',
            'rationalePtBr',
            'keySignals',
          ],
        },
      },
    });

    const raw = response.text;
    if (!raw) {
      return { status: 502, error: 'A IA não retornou probabilidades estruturadas.' };
    }
    const parsed = JSON.parse(raw);
    return { status: 200, data: parsed };
  } catch (err: unknown) {
    const errObj = err as { status?: number; message?: string };
    const status =
      typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600
        ? errObj.status
        : 502;
    return {
      status,
      error: errObj?.message || 'Falha ao consultar a IA Gemini no servidor.',
    };
  }
}
