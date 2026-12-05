import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  advanceCinemaRoundInState,
  applyVoteToCinemaState,
  buildEmptyCinemaState,
  buildWatchPartySyncFromScreening,
  fetchCinemaCatalog,
  healCinemaStateIfNeeded,
  nominateCandidateToCinemaState,
  probeCinemaAddonStreams,
  resolveCinemaTrailerLive,
  runAutonomousCinemaCuration,
  tickCinemaStateSync,
  type CinemaCandidate,
  type CinemaCategory,
  type CinemaState,
} from './cinema-engine.ts';

const FOUNDER_EMAIL = 'vandalizmu@gmail.com';
const OFFICIAL_HANDLE = '@synq.official';
const APP_LOGO = '/assets/aistudio/Logotipo_SYNQ_Orbital_em_Preto_e_Branco_4c90b386.png';

const SUPABASE_URL = (
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://unmcugkjizjqehoyikgp.supabase.co'
)
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');

const SUPABASE_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'sb_publishable_EvVibfavrLvP5b8ND8o6Iw_G3d4E4ki';

interface ServerlessReq extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[]>;
}

interface ServerlessRes extends ServerResponse {
  status?: (code: number) => ServerlessRes;
  json?: (data: unknown) => void;
  send?: (body: string) => void;
}

export interface QuantMetrics {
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
  volume24hUsd?: number;
  marketCapUsd?: number;
  high24h: number;
  low24h: number;
  sparkline: number[];
  category?: 'major' | 'meme';
  source?: 'coingecko' | 'coincap' | 'binance' | 'coinpaprika' | 'dexscreener';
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
  quant?: QuantMetrics;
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

const BINANCE_TRACKED_SYMBOLS: Record<string, { name: string; id: string }> = {
  BTCUSDT: { id: 'bitcoin', name: 'Bitcoin' },
  ETHUSDT: { id: 'ethereum', name: 'Ethereum' },
  SOLUSDT: { id: 'solana', name: 'Solana' },
  BNBUSDT: { id: 'binancecoin', name: 'BNB' },
  XRPUSDT: { id: 'ripple', name: 'XRP' },
  DOGEUSDT: { id: 'dogecoin', name: 'Dogecoin' },
  ADAUSDT: { id: 'cardano', name: 'Cardano' },
  AVAXUSDT: { id: 'avalanche-2', name: 'Avalanche' },
  LINKUSDT: { id: 'chainlink', name: 'Chainlink' },
  TONUSDT: { id: 'the-open-network', name: 'Toncoin' },
  SUIUSDT: { id: 'sui', name: 'Sui' },
  SHIBUSDT: { id: 'shiba-inu', name: 'Shiba Inu' },
  PEPEUSDT: { id: 'pepe', name: 'Pepe' },
  WIFUSDT: { id: 'dogwifcoin', name: 'dogwifhat' },
  BONKUSDT: { id: 'bonk', name: 'Bonk' },
  FLOKIUSDT: { id: 'floki', name: 'FLOKI' },
  TRXUSDT: { id: 'tron', name: 'TRON' },
  DOTUSDT: { id: 'polkadot', name: 'Polkadot' },
  NEARUSDT: { id: 'near', name: 'NEAR Protocol' },
  ARBUSDT: { id: 'arbitrum', name: 'Arbitrum' },
  APTUSDT: { id: 'aptos', name: 'Aptos' },
  INJUSDT: { id: 'injective-protocol', name: 'Injective' },
  FETUSDT: { id: 'fetch-ai', name: 'Artificial Superintelligence' },
  RENDERUSDT: { id: 'render-token', name: 'Render' },
};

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

const aiBestPickCache = new Map<string, { updatedAt: number; data: unknown }>();
const aiProbCache = new Map<string, { updatedAt: number; data: unknown }>();

export const config = {
  maxDuration: 60,
};

const DEFAULT_CONNECTIONS = [
  { platform: 'spotify', connected: false, username: '', showOnProfile: true },
  { platform: 'steam', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'playstation', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'xbox', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'riot', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'roblox', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
];

const EMPTY_SPOTIFY_ACTIVITY = {
  title: '',
  artist: '',
  album: '',
  cover: '',
  elapsedSec: 0,
  durationSec: 0,
  active: false,
};

const OWNER_BADGE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#1A1A20" stroke="#00D18F" stroke-width="1.8"/><path d="M8.5 12.2l2.3 2.3 4.8-5.1" stroke="#00D18F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
)}`;

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function parseCompactUsd(input?: string | number | null): number {
  if (typeof input === 'number') return Number.isFinite(input) ? input : 0;
  if (!input) return 0;
  const cleaned = String(input).trim().replace(/[$,\s]/g, '').toUpperCase();
  const mult = cleaned.endsWith('T')
    ? 1e12
    : cleaned.endsWith('B')
      ? 1e9
      : cleaned.endsWith('M')
        ? 1e6
        : cleaned.endsWith('K')
          ? 1e3
          : 1;
  const num = parseFloat(cleaned.replace(/[TBMK]$/, ''));
  return Number.isFinite(num) ? num * mult : 0;
}

function roundTripletTo100(a: number, b: number, c: number): [number, number, number] {
  const safeA = Math.max(0, Number.isFinite(a) ? a : 0);
  const safeB = Math.max(0, Number.isFinite(b) ? b : 0);
  const safeC = Math.max(0, Number.isFinite(c) ? c : 0);
  const total = safeA + safeB + safeC;
  if (total <= 0) return [34, 33, 33];
  const raw = [(safeA / total) * 100, (safeB / total) * 100, (safeC / total) * 100];
  const floored = raw.map((x) => Math.floor(x));
  let remainder = 100 - floored.reduce((acc, v) => acc + v, 0);
  const order = raw
    .map((val, idx) => ({ idx, frac: val - floored[idx] }))
    .sort((x, y) => y.frac - x.frac);
  let cursor = 0;
  while (remainder > 0 && cursor < order.length) {
    floored[order[cursor].idx] += 1;
    remainder -= 1;
    cursor += 1;
  }
  return [floored[0], floored[1], floored[2]];
}

export function computeQuantitativeMetrics(asset: CryptoAssetPayload): QuantMetrics {
  const c24 = Number.isFinite(asset.change24h) ? asset.change24h : 0;
  const c1 = typeof asset.change1h === 'number' && Number.isFinite(asset.change1h) ? asset.change1h : c24 * 0.14;
  const c5 = typeof asset.change5m === 'number' && Number.isFinite(asset.change5m) ? asset.change5m : c1 * 0.25;

  const volUsd =
    typeof asset.volume24hUsd === 'number' && asset.volume24hUsd > 0
      ? asset.volume24hUsd
      : parseCompactUsd(asset.volume24h);
  const mcapUsd =
    typeof asset.marketCapUsd === 'number' && asset.marketCapUsd > 0
      ? asset.marketCapUsd
      : asset.fdvUsd && asset.fdvUsd > 0
        ? asset.fdvUsd
        : parseCompactUsd(asset.marketCap);
  const effectiveDepth =
    typeof asset.liquidityUsd === 'number' && asset.liquidityUsd > 0
      ? asset.liquidityUsd
      : Math.max(volUsd * 0.16, mcapUsd * 0.012, 1000);

  // 1. Log-scale liquidity depth [0, 1]
  const liquidityLogScore = Number(clamp(Math.log10(Math.max(1, effectiveDepth)) / 7.2, 0.05, 1).toFixed(3));

  // 2. Capital turnover ratio (Vol 24h / Depth)
  const turnoverRatio = Number(clamp(volUsd / Math.max(effectiveDepth, 1), 0, 50).toFixed(2));
  const turnoverHealth =
    turnoverRatio <= 0
      ? 0.15
      : turnoverRatio <= 4.5
        ? clamp(turnoverRatio / 2.2, 0.2, 1)
        : clamp(1 - (turnoverRatio - 4.5) / 28, 0.2, 1);

  // 3. Multi-horizon damped momentum [-1, 1]
  const m5 = Math.tanh(c5 / 12);
  const m1h = Math.tanh(c1 / 18);
  const m24 = Math.tanh(c24 / 52);
  const momentumIndex = Number((0.2 * m5 + 0.45 * m1h + 0.35 * m24).toFixed(3));

  // 4. Laplace-smoothed Bayesian order flow (alpha=8, beta=8 prior)
  const buys = Math.max(0, asset.txns24h?.buys ?? 0);
  const sells = Math.max(0, asset.txns24h?.sells ?? 0);
  const hasRealFlow = buys + sells > 0;
  const bayesianBuyProb = hasRealFlow
    ? (buys + 8) / (buys + sells + 16)
    : clamp(0.5 + momentumIndex * 0.14, 0.25, 0.78);
  const flowImbalance = (bayesianBuyProb - 0.5) * 2; // [-1, 1]
  const buyPressurePct = Math.round(bayesianBuyProb * 100);

  // 5. Realized sparkline log-return volatility
  const spark = Array.isArray(asset.sparkline)
    ? asset.sparkline.filter((v) => Number.isFinite(v) && v > 0)
    : [];
  const logReturns: number[] = [];
  for (let i = 1; i < spark.length; i += 1) {
    logReturns.push(Math.log(spark[i] / Math.max(1e-12, spark[i - 1])));
  }
  let volPct = Math.abs(c24) * 0.48 + 3.2;
  if (logReturns.length >= 2) {
    const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, logReturns.length - 1);
    const stepSigma = Math.sqrt(variance);
    volPct = stepSigma * Math.sqrt(Math.max(4, logReturns.length)) * 100;
  }
  const volatility24hPct = Number(clamp(volPct, 1.8, 95).toFixed(1));

  // Overextension blow-off exhaustion penalty
  const overextended =
    Math.max(0, (c24 - 110) / 190) * 0.45 + Math.max(0, (c1 - 38) / 85) * 0.35;
  const exhaustionPenalty = clamp(overextended, 0, 0.75);

  // Risk-adjusted Sharpe-like ratio
  const stabilityFactor = clamp(1 - volatility24hPct / 110, 0.15, 1);

  // 6. Composite Quantitative Score [1..99]
  const rawScore =
    50 +
    momentumIndex * 22 +
    flowImbalance * 18 +
    (liquidityLogScore - 0.42) * 20 +
    (turnoverHealth - 0.45) * 14 +
    (stabilityFactor - 0.5) * 10 -
    exhaustionPenalty * 24;
  const quantScore = Math.round(clamp(rawScore, 5, 98));

  // 7. Softmax 3-state probability calibration
  const directionalDrift =
    1.4 * momentumIndex + 1.2 * flowImbalance + 0.42 * (liquidityLogScore - 0.45) - 0.75 * exhaustionPenalty;
  const volDamp = clamp(volatility24hPct / 38, 0.3, 1.8);
  const zBull = directionalDrift * (1.25 / (0.65 + 0.35 * volDamp));
  const zBear = -directionalDrift * (1.15 / (0.65 + 0.35 * volDamp)) + exhaustionPenalty * 0.9;
  const zFlat = 0.28 - Math.abs(directionalDrift) * 0.55 - (volDamp - 0.6) * 0.45;

  const maxZ = Math.max(zBull, zFlat, zBear);
  const eBull = Math.exp(zBull - maxZ);
  const eFlat = Math.exp(zFlat - maxZ);
  const eBear = Math.exp(zBear - maxZ);
  const [probAltaPct, probLateralPct, probQuedaPct] = roundTripletTo100(eBull, eFlat, eBear);

  // 8. Shannon-entropy calibrated confidence %
  const probs = [probAltaPct / 100, probLateralPct / 100, probQuedaPct / 100];
  const entropy =
    -probs.reduce((acc, p) => (p > 0.001 ? acc + p * Math.log(p) : acc), 0) / Math.log(3);
  const completeness = (hasRealFlow ? 0.35 : 0.18) + (spark.length >= 6 ? 0.35 : 0.18) + (volUsd > 0 ? 0.3 : 0.1);
  const confidencePct = Math.round(clamp((1 - entropy) * 58 + completeness * 44, 32, 92));

  // 9. Expected Value (24h %) & Risk/Reward Ratio
  const upMoveMag = clamp(volatility24hPct * 0.72 + Math.max(0, c1) * 0.25, 2.5, 48);
  const downMoveMag = clamp(volatility24hPct * 0.68 + exhaustionPenalty * 14, 2.2, 42);
  const ev24hPct = Number(
    (
      (probAltaPct / 100) * upMoveMag +
      (probLateralPct / 100) * 0.2 -
      (probQuedaPct / 100) * downMoveMag
    ).toFixed(2)
  );
  const riskReward = Number(
    clamp(((probAltaPct / 100) * upMoveMag) / Math.max(0.4, (probQuedaPct / 100) * downMoveMag), 0.15, 6.5).toFixed(2)
  );

  return {
    quantScore,
    probAltaPct,
    probLateralPct,
    probQuedaPct,
    confidencePct,
    ev24hPct,
    volatility24hPct,
    liquidityLogScore,
    turnoverRatio,
    buyPressurePct,
    momentumIndex,
    riskReward,
  };
}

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

function attachQuant(asset: CryptoAssetPayload): CryptoAssetPayload {
  return { ...asset, quant: computeQuantitativeMetrics(asset) };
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
  const vol24hUsd = Number(pair.volume?.h24 ?? 0);
  const fdvUsd = Number(pair.fdv ?? pair.marketCap ?? 0);
  const spark = buildIntradaySparkline(price, c24h, c6h, c1h, c5m);
  const high24h = spark.length > 0 ? Math.max(...spark, price) : price;
  const low24h = spark.length > 0 ? Math.min(...spark, price) : price;

  return attachQuant({
    id: `dex:${chainId}:${tokenAddress}`,
    symbol,
    name: name || symbol,
    price,
    change24h: Number(c24h.toFixed(2)),
    change1h: Number(c1h.toFixed(2)),
    change5m: Number(c5m.toFixed(2)),
    marketCap: fdvUsd > 0 ? formatCompactUsd(fdvUsd) : formatCompactUsd(liqUsd),
    volume24h: formatCompactUsd(vol24hUsd),
    volume24hUsd: vol24hUsd,
    marketCapUsd: fdvUsd > 0 ? fdvUsd : liqUsd,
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
  });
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
      {
        headers: { Accept: 'application/json', 'User-Agent': 'SYNQ-MarketFeed/1.0' },
        signal: AbortSignal.timeout(6500),
      }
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
        const mcap = Number(r.market_cap || 0);
        const vol = Number(r.total_volume || 0);
        return attachQuant({
          id: r.id,
          symbol: sym,
          name: r.name,
          price,
          change24h: Number((r.price_change_percentage_24h || 0).toFixed(2)),
          change1h:
            typeof r.price_change_percentage_1h_in_currency === 'number'
              ? Number(r.price_change_percentage_1h_in_currency.toFixed(2))
              : undefined,
          marketCap: formatCompactUsd(mcap),
          volume24h: formatCompactUsd(vol),
          volume24hUsd: vol,
          marketCapUsd: mcap,
          high24h: Number(r.high_24h || price),
          low24h: Number(r.low_24h || price),
          sparkline: sliced.length >= 2 ? sliced : [price, price],
          category: KNOWN_MEME_SYMBOLS.has(sym) ? ('meme' as const) : ('major' as const),
          source: 'coingecko' as const,
          logoUrl: r.image,
        });
      });
  } catch {
    return [];
  }
}

async function fetchBinanceTop(): Promise<CryptoAssetPayload[]> {
  try {
    const symbolsParam = encodeURIComponent(JSON.stringify(Object.keys(BINANCE_TRACKED_SYMBOLS)));
    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      symbol: string;
      lastPrice: string;
      priceChangePercent: string;
      highPrice: string;
      lowPrice: string;
      quoteVolume: string;
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => BINANCE_TRACKED_SYMBOLS[r.symbol] && Number(r.lastPrice) > 0)
      .map((r) => {
        const meta = BINANCE_TRACKED_SYMBOLS[r.symbol];
        const sym = r.symbol.replace(/USDT$/, '');
        const price = Number(r.lastPrice);
        const change24h = Number(Number(r.priceChangePercent || 0).toFixed(2));
        const high24h = Number(r.highPrice || price);
        const low24h = Number(r.lowPrice || price);
        const vol = Number(r.quoteVolume || 0);
        const prev = priceAtBackoff(price, change24h);
        const spark = [prev, low24h, (low24h + high24h) / 2, high24h, price].filter((v) => v > 0);
        return attachQuant({
          id: meta.id,
          symbol: sym,
          name: meta.name,
          price,
          change24h,
          marketCap: formatCompactUsd(vol * 12),
          volume24h: formatCompactUsd(vol),
          volume24hUsd: vol,
          high24h,
          low24h,
          sparkline: spark.length >= 2 ? spark : [price, price],
          category: KNOWN_MEME_SYMBOLS.has(sym) ? ('meme' as const) : ('major' as const),
          source: 'binance' as const,
        });
      });
  } catch {
    return [];
  }
}

async function fetchCoinPaprikaTop(): Promise<CryptoAssetPayload[]> {
  try {
    const res = await fetch('https://api.coinpaprika.com/v1/tickers?limit=35', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      id: string;
      symbol: string;
      name: string;
      quotes?: {
        USD?: {
          price?: number;
          volume_24h?: number;
          market_cap?: number;
          percent_change_1h?: number;
          percent_change_24h?: number;
        };
      };
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => Number(r.quotes?.USD?.price) > 0)
      .map((r) => {
        const usd = r.quotes!.USD!;
        const price = Number(usd.price || 0);
        const c24 = Number((usd.percent_change_24h || 0).toFixed(2));
        const c1 = typeof usd.percent_change_1h === 'number' ? Number(usd.percent_change_1h.toFixed(2)) : undefined;
        const mcap = Number(usd.market_cap || 0);
        const vol = Number(usd.volume_24h || 0);
        const sym = String(r.symbol || '').toUpperCase();
        const spark = buildIntradaySparkline(price, c24, c24 * 0.45, c1 ?? c24 * 0.14, (c1 ?? 0) * 0.25);
        return attachQuant({
          id: r.id,
          symbol: sym,
          name: r.name,
          price,
          change24h: c24,
          change1h: c1,
          marketCap: formatCompactUsd(mcap),
          volume24h: formatCompactUsd(vol),
          volume24hUsd: vol,
          marketCapUsd: mcap,
          high24h: spark.length ? Math.max(...spark, price) : price,
          low24h: spark.length ? Math.min(...spark, price) : price,
          sparkline: spark.length >= 2 ? spark : [price, price],
          category: KNOWN_MEME_SYMBOLS.has(sym) ? ('meme' as const) : ('major' as const),
          source: 'coinpaprika' as const,
        });
      });
  } catch {
    return [];
  }
}

async function fetchCoinCapTop(): Promise<CryptoAssetPayload[]> {
  try {
    const res = await fetch('https://api.coincap.io/v2/assets?limit=25', {
      signal: AbortSignal.timeout(6500),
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
        const vol = Number(r.volumeUsd24Hr || 0);
        const mcap = Number(r.marketCapUsd || 0);
        return attachQuant({
          id: r.id,
          symbol: sym,
          name: r.name,
          price,
          change24h: change,
          marketCap: formatCompactUsd(mcap),
          volume24h: formatCompactUsd(vol),
          volume24hUsd: vol,
          marketCapUsd: mcap,
          high24h: Math.max(price, prevApprox),
          low24h: Math.min(price, prevApprox),
          sparkline: [prevApprox, (prevApprox + price) / 2, price],
          category: KNOWN_MEME_SYMBOLS.has(sym) ? ('meme' as const) : ('major' as const),
          source: 'coincap' as const,
        });
      });
  } catch {
    return [];
  }
}

async function fetchDexScreenerTrendingMemecoins(): Promise<CryptoAssetPayload[]> {
  try {
    const [topRes, latestRes, profilesRes] = await Promise.all([
      fetch('https://api.dexscreener.com/token-boosts/top/v1', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6500),
      }).catch(() => null),
      fetch('https://api.dexscreener.com/token-boosts/latest/v1', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6500),
      }).catch(() => null),
      fetch('https://api.dexscreener.com/token-profiles/latest/v1', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6500),
      }).catch(() => null),
    ]);

    const rawBoosts: DexBoostRaw[] = [];
    for (const r of [topRes, latestRes, profilesRes]) {
      if (r && r.ok) {
        const arr = (await r.json().catch(() => [])) as DexBoostRaw[];
        if (Array.isArray(arr)) rawBoosts.push(...arr);
      }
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
            { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6500) }
          );
          if (!r.ok) return [] as DexPairRaw[];
          const data = (await r.json()) as DexPairRaw[];
          return Array.isArray(data) ? data : [];
        } catch {
          return [] as DexPairRaw[];
        }
      })
    );

    let allPairs = pairBatches.flat();
    let deduped = dedupeDexPairs(allPairs, iconMap);

    // Fallback search queries on DexScreener if boosts/profiles returned too few live pairs
    if (deduped.length < 10) {
      const fallbackQueries = await Promise.all([
        searchDexScreenerPairsRaw('PEPE'),
        searchDexScreenerPairsRaw('SOL'),
        searchDexScreenerPairsRaw('DOGE'),
      ]);
      allPairs = [...allPairs, ...fallbackQueries.flat()];
      deduped = dedupeDexPairs(allPairs, iconMap);
    }

    const strict = deduped.filter((a) => (a.liquidityUsd || 0) >= 1500);
    if (strict.length >= 10) return strict.slice(0, 45);
    return deduped.filter((a) => (a.liquidityUsd || 0) >= 400).slice(0, 45);
  } catch {
    return [];
  }
}

async function searchDexScreenerPairsRaw(query: string): Promise<DexPairRaw[]> {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6500) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { pairs?: DexPairRaw[] };
    return Array.isArray(json.pairs) ? json.pairs : [];
  } catch {
    return [];
  }
}

async function searchDexScreenerPairs(query: string): Promise<CryptoAssetPayload[]> {
  const pairs = await searchDexScreenerPairsRaw(query);
  return dedupeDexPairs(pairs).slice(0, 45);
}

function filterByMode(
  assets: CryptoAssetPayload[],
  mode: string
): CryptoAssetPayload[] {
  if (mode === 'memes') return assets.filter((a) => a.category === 'meme');
  if (mode === 'majors') return assets.filter((a) => a.category !== 'meme');
  return assets;
}

async function fetchMajorMarketsWithFallback(): Promise<{
  assets: CryptoAssetPayload[];
  source: string | null;
}> {
  const cg = await fetchCoinGeckoTop();
  if (cg.length > 0) return { assets: cg, source: 'coingecko' };

  const bn = await fetchBinanceTop();
  if (bn.length > 0) return { assets: bn, source: 'binance' };

  const cp = await fetchCoinPaprikaTop();
  if (cp.length > 0) return { assets: cp, source: 'coinpaprika' };

  const cc = await fetchCoinCapTop();
  if (cc.length > 0) return { assets: cc, source: 'coincap' };

  return { assets: [], source: null };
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

    const [dexResults, baseRes] = await Promise.all([
      searchDexScreenerPairs(q),
      defaultMarketCache && Date.now() - defaultMarketCache.updatedAt < 120_000
        ? Promise.resolve({ assets: defaultMarketCache.assets, source: 'cache' })
        : fetchMajorMarketsWithFallback(),
    ]);

    const normQ = q.toLowerCase();
    const matchingMajors = baseRes.assets.filter(
      (a) =>
        a.symbol.toLowerCase().includes(normQ) ||
        a.name.toLowerCase().includes(normQ) ||
        a.id.toLowerCase().includes(normQ)
    );

    const seenIds = new Set<string>();
    const merged: CryptoAssetPayload[] = [];
    for (const item of [...matchingMajors, ...dexResults]) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      merged.push(item);
    }

    const sources: string[] = [];
    if (matchingMajors.length > 0 && baseRes.source) sources.push(baseRes.source);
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

  const [majorRes, dexMemes] = await Promise.all([
    fetchMajorMarketsWithFallback(),
    fetchDexScreenerTrendingMemecoins(),
  ]);

  const majors = majorRes.assets;
  const sources: string[] = [];
  if (majorRes.source) sources.push(majorRes.source);
  if (dexMemes.length > 0) sources.push('dexscreener');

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
        'Chave Gemini (GEMINI_API_KEY) não configurada no servidor. Adicione GEMINI_API_KEY nas variáveis de ambiente da Vercel ou nos Secrets do projeto.',
    };
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return { ai };
}

function compactAssetForPrompt(a: CryptoAssetPayload) {
  const quant = a.quant ?? computeQuantitativeMetrics(a);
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
    quantModel: quant,
  };
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as Record<string, unknown>;
}

function getErrorStatus(err: unknown): number {
  const errObj = err as { status?: number; code?: number; message?: string };
  if (typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600) {
    return errObj.status;
  }
  if (typeof errObj?.code === 'number' && errObj.code >= 400 && errObj.code < 600) {
    return errObj.code;
  }
  const msg = String(errObj?.message || '');
  if (msg.includes('"code":503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('"code":400') || msg.includes('API_KEY_INVALID')) return 400;
  if (msg.includes('"code":404') || msg.includes('NOT_FOUND')) return 404;
  return 502;
}

function formatGeminiError(err: unknown): { status: number; error: string } {
  const status = getErrorStatus(err);
  let rawMessage = String((err as { message?: string })?.message || '').trim();
  if (rawMessage.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: { message?: string } };
      if (parsed?.error?.message) rawMessage = parsed.error.message;
    } catch {
      // keep rawMessage
    }
  }
  if (status === 503 || rawMessage.toLowerCase().includes('high demand')) {
    return {
      status: 503,
      error: 'A IA Gemini está com pico temporário de demanda no momento (503). Tente novamente em alguns segundos.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      error: 'Limite temporário de requisições da IA Gemini atingido (429). Aguarde alguns segundos e tente novamente.',
    };
  }
  if (status === 400 || status === 403) {
    return {
      status,
      error: 'Chave Gemini inválida ou sem permissão no servidor. Verifique GEMINI_API_KEY nas configurações.',
    };
  }
  return {
    status,
    error: rawMessage || 'Falha ao consultar a IA Gemini no servidor.',
  };
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = 3
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastErr = err;
      const status = getErrorStatus(err);
      const retryable = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
      if (!retryable || attempt === maxAttempts - 1) {
        throw err;
      }
      const delayMs = 450 * Math.pow(2, attempt) + Math.floor(Math.random() * 180);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

function buildQuantBestPickFallback(
  enriched: Array<CryptoAssetPayload & { quant?: QuantMetrics }>,
  category: string
) {
  const chosen = enriched[0];
  const q = chosen.quant ?? computeQuantitativeMetrics(chosen);
  const chosenDepthUsd = chosen.liquidityUsd ?? chosen.volume24hUsd ?? 0;
  const riskLevel =
    q.volatility24hPct >= 14 || (chosenDepthUsd > 0 && chosenDepthUsd < 500_000)
      ? 'Alto'
      : q.volatility24hPct >= 6
        ? 'Moderado'
        : 'Controlado';
  const marketRegime =
    chosen.change24h >= 4 && q.buyPressurePct >= 54
      ? 'Acumulação / Expansão Compradora'
      : chosen.change24h <= -4
        ? 'Correção / Teste de Suporte'
        : 'Consolidação Direcional';

  const criteriaMatched: string[] = [
    `Score Quant ${q.quantScore}/100 (${category === 'memes' ? 'On-Chain DEX' : 'Mercado Spot'})`,
    `Pressão compradora bayesiana de ${q.buyPressurePct}%`,
    `EV 24h estimado em ${q.ev24hPct >= 0 ? '+' : ''}${q.ev24hPct}% (R/R ${q.riskReward}x)`,
  ];
  if (q.turnoverRatio > 0.08) {
    criteriaMatched.push(`Giro Volume/MarketCap saudável (${(q.turnoverRatio * 100).toFixed(1)}%)`);
  }

  const runnerUps = enriched.slice(1, 4).map((a) => {
    const rq = a.quant ?? computeQuantitativeMetrics(a);
    return {
      assetId: a.id,
      symbol: a.symbol,
      name: a.name,
      score: Math.round(rq.quantScore),
      probAltaPct: Math.round(rq.probAltaPct),
      reasonPtBr: `Score ${Math.round(rq.quantScore)} · Fluxo comprador ${rq.buyPressurePct}% e EV 24h ${rq.ev24hPct >= 0 ? '+' : ''}${rq.ev24hPct}%.`,
    };
  });

  return {
    bestAssetId: chosen.id,
    bestSymbol: chosen.symbol,
    bestName: chosen.name,
    score: clamp(Math.round(q.quantScore), 1, 99),
    probAltaPct: clamp(Math.round(q.probAltaPct), 5, 95),
    riskLevel,
    marketRegime,
    headlinePtBr: `${chosen.symbol} lidera o filtro quantitativo SYNQ (${Math.round(q.probAltaPct)}% prob. alta 24h).`,
    reasoningPtBr: `Com profundidade estimada de $${Math.round(chosenDepthUsd).toLocaleString('en-US')}, pressão compradora bayesiana de ${q.buyPressurePct}% e relação risco/retorno ${q.riskReward}x, ${chosen.name} (${chosen.symbol}) apresenta a melhor assimetria estatística na categoria ${category}. Volatilidade 24h estimada em ${q.volatility24hPct}%.`,
    criteriaMatched,
    runnerUps,
    quantMetrics: q,
  };
}

function buildQuantProbFallback(target: CryptoAssetPayload, quant: QuantMetrics) {
  const [probAltaPct, probLateralPct, probQuedaPct] = roundTripletTo100(
    quant.probAltaPct,
    quant.probLateralPct,
    quant.probQuedaPct
  );
  const depthUsd = target.liquidityUsd ?? target.volume24hUsd ?? 0;
  const riskLevel =
    quant.volatility24hPct >= 14 || (depthUsd > 0 && depthUsd < 500_000)
      ? 'Alto'
      : quant.volatility24hPct >= 6
        ? 'Moderado'
        : 'Controlado';

  return {
    symbol: target.symbol,
    probAltaPct,
    probLateralPct,
    probQuedaPct,
    confidencePct: Math.round(clamp(quant.confidencePct, 25, 94)),
    horizon: '24h',
    riskLevel,
    bullScenarioPtBr: `Manutenção do fluxo comprador acima de ${quant.buyPressurePct}% pode sustentar extensão de alta com R/R de ${quant.riskReward}x.`,
    bearScenarioPtBr: `Perda de volume ou aumento de volatilidade (${quant.volatility24hPct}%) favorece realização até suportes recentes.`,
    rationalePtBr: `Leitura estatística em tempo real para ${target.symbol}: EV 24h de ${quant.ev24hPct >= 0 ? '+' : ''}${quant.ev24hPct}%, score quantitativo ${Math.round(quant.quantScore)}/100 e giro diário ${(quant.turnoverRatio * 100).toFixed(1)}%.`,
    keySignals: [
      {
        label: `Pressão compradora: ${quant.buyPressurePct}%`,
        impact: quant.buyPressurePct >= 52 ? 'positivo' : 'neutro',
      },
      {
        label: `Volatilidade 24h: ${quant.volatility24hPct}%`,
        impact: quant.volatility24hPct > 15 ? 'cautela' : 'estável',
      },
      {
        label: `Score Quant SYNQ: ${Math.round(quant.quantScore)}/100`,
        impact: quant.quantScore >= 60 ? 'favorável' : 'moderado',
      },
    ],
    quantMetrics: quant,
  };
}

export async function runCryptoGeminiAnalysis(body: {
  action?: string;
  category?: string;
  asset?: CryptoAssetPayload;
  assets?: CryptoAssetPayload[];
}): Promise<GeminiAnalysisResult> {
  const action = body.action === 'probabilities' ? 'probabilities' : 'best_pick';
  const category = typeof body.category === 'string' ? body.category : 'all';
  const { ai } = getGeminiClient();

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

      // Rank candidates mathematically first so Gemini or fallback reviews the strongest candidates
      const enriched = candidates.map(attachQuant).sort((a, b) => {
        const qa = a.quant?.quantScore ?? 50;
        const qb = b.quant?.quantScore ?? 50;
        return qb - qa;
      });
      const compactList = enriched.slice(0, 18).map(compactAssetForPrompt);
      const cacheKey = `${category}:${compactList
        .slice(0, 6)
        .map((c) => `${c.id}:${Math.round(c.change24hPct)}`)
        .join('|')}`;
      const cachedPick = aiBestPickCache.get(cacheKey);
      if (cachedPick && Date.now() - cachedPick.updatedAt < 45_000) {
        return { status: 200, data: cachedPick.data };
      }

      if (!ai) {
        const quantPayload = buildQuantBestPickFallback(enriched, category);
        aiBestPickCache.set(cacheKey, { updatedAt: Date.now(), data: quantPayload });
        return { status: 200, data: quantPayload };
      }

      try {
        const response = await generateContentWithRetry(ai, {
          model: 'gemini-4-hydrogen',
          contents: `Você recebeu uma lista de ativos reais ao vivo (categoria="${category}") já pré-calculada com um modelo matemático quantitativo em "quantModel" (score composto log-liquidez + turnover + fluxo bayesiano com suavização de Laplace + momentum multi-horizonte + volatilidade + EV 24h). Filtre o MELHOR ativo do momento ponderando o quantModel e os fundamentos on-chain/mercado, escolhendo obrigatoriamente bestAssetId exato da lista:\n${JSON.stringify(compactList)}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              'Você é um analista quantitativo de criptomoedas e memecoins on-chain. Use os valores matemáticos de quantModel como base rigorosa. Escolha obrigatoriamente bestAssetId igual a um "id" existente na lista. Responda estritamente em Português do Brasil de forma técnica e transparente sobre risco.',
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
        if (raw) {
          const parsed = extractJsonObject(raw);
          const chosen =
            enriched.find((a) => a.id === parsed.bestAssetId) ||
            enriched.find((a) => a.symbol.toLowerCase() === String(parsed.bestSymbol || '').toLowerCase()) ||
            enriched[0];
          const safeCriteria = Array.isArray(parsed.criteriaMatched)
            ? parsed.criteriaMatched.map((c) => String(c)).filter(Boolean)
            : [];
          const safeRunnerUps = Array.isArray(parsed.runnerUps) ? parsed.runnerUps : [];
          const resultPayload = {
            ...parsed,
            bestAssetId: chosen.id,
            bestSymbol: chosen.symbol,
            bestName: chosen.name,
            score: clamp(Math.round(Number(parsed.score || chosen.quant?.quantScore || 50)), 1, 99),
            probAltaPct: clamp(Math.round(Number(parsed.probAltaPct || chosen.quant?.probAltaPct || 50)), 5, 95),
            riskLevel: String(parsed.riskLevel || 'Moderado'),
            marketRegime: String(parsed.marketRegime || 'Direcional'),
            headlinePtBr: String(parsed.headlinePtBr || `${chosen.symbol} selecionado pelo modelo quantitativo.`),
            reasoningPtBr: String(parsed.reasoningPtBr || ''),
            criteriaMatched: safeCriteria,
            runnerUps: safeRunnerUps,
            quantMetrics: chosen.quant,
          };
          if (aiBestPickCache.size > 30) {
            const oldest = aiBestPickCache.keys().next().value;
            if (oldest) aiBestPickCache.delete(oldest);
          }
          aiBestPickCache.set(cacheKey, { updatedAt: Date.now(), data: resultPayload });
          return {
            status: 200,
            data: resultPayload,
          };
        }
      } catch {
        // Silent quantitative fallback when Gemini is unavailable or rate-limited
      }

      const quantPayload = buildQuantBestPickFallback(enriched, category);
      aiBestPickCache.set(cacheKey, { updatedAt: Date.now(), data: quantPayload });
      return { status: 200, data: quantPayload };
    }

    // Probabilities analysis for a single asset
    const target = body.asset;
    if (!target || !target.symbol) {
      return { status: 400, error: 'Selecione um token para calcular probabilidades.' };
    }

    const quant = computeQuantitativeMetrics(target);
    const probCacheKey = `${target.id}:${target.price.toPrecision(4)}:${Math.round(target.change24h)}`;
    const cachedProb = aiProbCache.get(probCacheKey);
    if (cachedProb && Date.now() - cachedProb.updatedAt < 90_000) {
      return { status: 200, data: cachedProb.data };
    }

    if (!ai) {
      const quantProb = buildQuantProbFallback(target, quant);
      aiProbCache.set(probCacheKey, { updatedAt: Date.now(), data: quantProb });
      return { status: 200, data: quantProb };
    }

    try {
      const compactTarget = compactAssetForPrompt({ ...target, quant });
      const response = await generateContentWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: `Analise as probabilidades estatísticas de movimento nas próximas 24h para este ativo com base em suas métricas reais ao vivo e nos cálculos matemáticos em "quantModel" (softmax probabilístico já calibrado: Alta=${quant.probAltaPct}%, Lateral=${quant.probLateralPct}%, Queda=${quant.probQuedaPct}%, EV=${quant.ev24hPct}%, Vol=${quant.volatility24hPct}%, Pressão Compradora Bayesiana=${quant.buyPressurePct}%, R/R=${quant.riskReward}):\n${JSON.stringify(compactTarget)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'Você é uma IA quantitativa de probabilidades cripto e DEX. Mantenha consistência estrita com o quantModel matemático fornecido e garanta que probAltaPct + probLateralPct + probQuedaPct somem exatamente 100. Seja realista sobre liquidez e volatilidade e responda em Português do Brasil.',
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
      if (raw) {
        const parsed = extractJsonObject(raw) as {
          probAltaPct?: number;
          probLateralPct?: number;
          probQuedaPct?: number;
          confidencePct?: number;
          [key: string]: unknown;
        };

        const rawBull = Number(parsed.probAltaPct);
        const rawFlat = Number(parsed.probLateralPct);
        const rawBear = Number(parsed.probQuedaPct);
        const blendedBull = Number.isFinite(rawBull) ? 0.55 * quant.probAltaPct + 0.45 * rawBull : quant.probAltaPct;
        const blendedFlat = Number.isFinite(rawFlat) ? 0.55 * quant.probLateralPct + 0.45 * rawFlat : quant.probLateralPct;
        const blendedBear = Number.isFinite(rawBear) ? 0.55 * quant.probQuedaPct + 0.45 * rawBear : quant.probQuedaPct;
        const [probAltaPct, probLateralPct, probQuedaPct] = roundTripletTo100(blendedBull, blendedFlat, blendedBear);
        const rawConf = Number(parsed.confidencePct);
        const confidencePct = Math.round(
          clamp(Number.isFinite(rawConf) ? 0.55 * quant.confidencePct + 0.45 * rawConf : quant.confidencePct, 25, 94)
        );

        const safeSignals = Array.isArray(parsed.keySignals) ? parsed.keySignals : [];
        const probResult = {
          ...parsed,
          symbol: target.symbol,
          probAltaPct,
          probLateralPct,
          probQuedaPct,
          confidencePct,
          horizon: String(parsed.horizon || '24h'),
          riskLevel: String(parsed.riskLevel || 'Moderado'),
          bullScenarioPtBr: String(parsed.bullScenarioPtBr || 'Continuidade de fluxo comprador e rompimento de resistência.'),
          bearScenarioPtBr: String(parsed.bearScenarioPtBr || 'Realização de lucros e recuo para suporte de liquidez.'),
          rationalePtBr: String(parsed.rationalePtBr || ''),
          keySignals: safeSignals,
          quantMetrics: quant,
        };
        if (aiProbCache.size > 60) {
          const oldest = aiProbCache.keys().next().value;
          if (oldest) aiProbCache.delete(oldest);
        }
        aiProbCache.set(probCacheKey, { updatedAt: Date.now(), data: probResult });
        return {
          status: 200,
          data: probResult,
        };
      }
    } catch {
      // Silent quantitative fallback below
    }

    const quantProb = buildQuantProbFallback(target, quant);
    aiProbCache.set(probCacheKey, { updatedAt: Date.now(), data: quantProb });
    return { status: 200, data: quantProb };
  } catch (err: unknown) {
    return formatGeminiError(err);
  }
}

export interface StoredCallSignalItem {
  id: string;
  ts: number;
  signal: Record<string, unknown>;
}

const CALL_SIGNAL_TTL_MS = 120_000;
const callSignalStore = ((globalThis as Record<string, unknown>).__synqCallSignalStore ||
  new Map<string, StoredCallSignalItem[]>()) as Map<string, StoredCallSignalItem[]>;
(globalThis as Record<string, unknown>).__synqCallSignalStore = callSignalStore;

function pruneCallMailboxBucket(bucket: StoredCallSignalItem[], now: number): StoredCallSignalItem[] {
  return bucket.filter((item) => now - item.ts <= CALL_SIGNAL_TTL_MS).slice(-40);
}

export function pushCallSignalMailbox(signal: Record<string, unknown>): StoredCallSignalItem {
  const now = Date.now();
  const id = String(signal.signalId || `${now}-${crypto.randomBytes(3).toString('hex')}`);
  const entry: StoredCallSignalItem = { id, ts: now, signal };
  const keys: string[] = [];
  if (typeof signal.toUserId === 'string' && signal.toUserId.trim()) {
    keys.push(`user:${signal.toUserId.trim()}`);
  }
  if (typeof signal.callId === 'string' && signal.callId.trim()) {
    keys.push(`call:${signal.callId.trim()}`);
  }
  for (const k of keys) {
    const prev = pruneCallMailboxBucket(callSignalStore.get(k) || [], now);
    if (!prev.some((x) => x.id === entry.id)) {
      prev.push(entry);
    }
    callSignalStore.set(k, prev);
  }
  return entry;
}

export function readCallSignalMailbox(opts: {
  userId?: string;
  callId?: string;
  since?: number;
}): StoredCallSignalItem[] {
  const now = Date.now();
  const since = Number(opts.since || 0) || 0;
  const out: StoredCallSignalItem[] = [];
  const seen = new Set<string>();
  const keys: string[] = [];
  if (opts.userId?.trim()) keys.push(`user:${opts.userId.trim()}`);
  if (opts.callId?.trim()) keys.push(`call:${opts.callId.trim()}`);
  for (const k of keys) {
    const cleaned = pruneCallMailboxBucket(callSignalStore.get(k) || [], now);
    callSignalStore.set(k, cleaned);
    for (const item of cleaned) {
      if (item.ts >= since && !seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

function sendJson(res: ServerlessRes, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data === undefined ? {} : data));
}

function sendHtml(res: ServerlessRes, statusCode: number, html: string): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}

const ALLOWED_CALL_SIGNAL_TYPES = new Set([
  'call:invite',
  'call:ringing',
  'call:accept',
  'call:reject',
  'call:end',
  'call:offer',
  'call:answer',
  'call:ice',
  'call:media-state',
]);

function stripUnsafeObjectKeys<T>(val: T, depth = 0): T {
  if (depth > 8 || val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 120).map((item) => stripUnsafeObjectKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = stripUnsafeObjectKeys(v, depth + 1);
  }
  return clean as T;
}

const apiRateBuckets = ((globalThis as Record<string, unknown>).__synqRateBuckets ||
  new Map<string, { count: number; resetAt: number }>()) as Map<
  string,
  { count: number; resetAt: number }
>;
(globalThis as Record<string, unknown>).__synqRateBuckets = apiRateBuckets;

function checkApiRateLimit(
  req: ServerlessReq,
  bucket: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
  const ip = fwd || req.socket?.remoteAddress || 'anon';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  if (apiRateBuckets.size > 4000) {
    for (const [k, v] of apiRateBuckets.entries()) {
      if (v.resetAt <= now) apiRateBuckets.delete(k);
    }
  }
  const entry = apiRateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    apiRateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function getCallerToken(req: ServerlessReq): string {
  const authHeader = String(req.headers.authorization || '');
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function resolveSafeHostOrigin(req: ServerlessReq): string {
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0]?.trim();
  const host = (fwdHost || String(req.headers.host || '')).trim();
  if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return '';
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0]?.trim().toLowerCase();
  const proto = protoHeader === 'http' || protoHeader === 'https' ? protoHeader : 'https';
  return `${proto}://${host}`;
}

async function readJsonBody(req: ServerlessReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return stripUnsafeObjectKeys(req.body as Record<string, unknown>);
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? stripUnsafeObjectKeys(parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 8 * 1024 * 1024) {
      throw new Error('Payload muito grande.');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? stripUnsafeObjectKeys(parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function normalizeHandle(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._]/g, '');
  return `@${cleaned || 'user'}`;
}

function buildUserFromSupabase(
  sbUser: {
    id: string;
    email?: string;
    is_anonymous?: boolean;
    user_metadata?: Record<string, unknown>;
  },
  profileRow?: Record<string, unknown> | null
) {
  const cleanEmail = (
    (profileRow?.email ? String(profileRow.email) : '') ||
    sbUser.email ||
    ''
  )
    .trim()
    .toLowerCase();
  const founder = cleanEmail === FOUNDER_EMAIL || Boolean(profileRow?.is_founder);
  const metaHandle = String(profileRow?.username || sbUser.user_metadata?.username || '').trim();
  const handle = metaHandle
    ? normalizeHandle(metaHandle)
    : normalizeHandle(cleanEmail.split('@')[0] || 'user');
  const name =
    String(profileRow?.display_name || sbUser.user_metadata?.display_name || '').trim() ||
    (founder ? 'Fundador SYNQ' : handle.slice(1));

  const remoteTier = String(profileRow?.badge_tier || '');
  const badgeTier = founder
    ? ('platinum' as const)
    : remoteTier === 'blue' || remoteTier === 'monochrome' || remoteTier === 'gold'
      ? remoteTier
      : profileRow?.is_verified
        ? ('blue' as const)
        : ('none' as const);

  return {
    id: sbUser.id,
    name,
    handle,
    email: founder ? FOUNDER_EMAIL : cleanEmail,
    avatar: profileRow?.avatar_url ? String(profileRow.avatar_url) : undefined,
    banner: profileRow?.banner_url ? String(profileRow.banner_url) : '',
    bio: profileRow?.bio ? String(profileRow.bio) : '',
    statusBubble:
      (profileRow?.status_bubble as Record<string, unknown>) || {
        emoji: '🌑',
        text: '',
      },
    link: profileRow?.link ? String(profileRow.link) : '',
    bioSong: profileRow?.bio_song || undefined,
    spotifyActivity:
      (profileRow?.spotify_activity as Record<string, unknown>) || EMPTY_SPOTIFY_ACTIVITY,
    connections: Array.isArray(profileRow?.connections)
      ? profileRow.connections
      : DEFAULT_CONNECTIONS,
    badges: founder ? [{ id: 'badge-founder', label: 'Fundador', dataUrl: OWNER_BADGE_SVG }] : [],
    followersList: Array.isArray(profileRow?.followers_list) ? profileRow.followers_list : [],
    followingList: Array.isArray(profileRow?.following_list) ? profileRow.following_list : [],
    role: founder
      ? ('owner' as const)
      : profileRow?.role === 'moderator'
        ? ('moderator' as const)
        : profileRow?.role === 'owner'
          ? ('owner' as const)
          : ('user' as const),
    badgeTier,
    verified: badgeTier !== 'none',
    isFounder: founder,
    isOfficial: false,
    isGhost: false,
    suspended: founder ? false : Boolean(profileRow?.suspended || profileRow?.banned),
    banned: founder ? false : Boolean(profileRow?.banned),
    suspendedReason:
      founder || !profileRow?.suspended_reason ? undefined : String(profileRow.suspended_reason),
    warningMessage:
      founder || !profileRow?.warning_message ? undefined : String(profileRow.warning_message),
    warningAt:
      founder || !profileRow?.warning_at ? undefined : Number(profileRow.warning_at),
    settings: (profileRow?.settings as Record<string, unknown>) || {},
    createdAt: profileRow?.created_at
      ? new Date(String(profileRow.created_at)).getTime()
      : Date.now(),
  };
}

async function fetchSupabaseUser(accessToken: string) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) return null;
  return (await res.json()) as {
    id: string;
    email?: string;
    is_anonymous?: boolean;
    user_metadata?: Record<string, unknown>;
  };
}

async function fetchSupabaseProfile(userId: string, authKey?: string) {
  try {
    const keyToUse = authKey || SUPABASE_KEY;
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?select=*&id=eq.${encodeURIComponent(userId)}&limit=1`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${keyToUse}`,
        },
      }
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    return rows[0] || null;
  } catch {
    return null;
  }
}

export default async function handler(req: ServerlessReq, res: ServerlessRes): Promise<void> {
  try {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  const urlObj = new URL(req.url || '/', 'https://vercel.local');
  const rawQueryPath =
    urlObj.searchParams.get('__path') ||
    (typeof req.query?.__path === 'string'
      ? req.query.__path
      : Array.isArray(req.query?.__path)
        ? req.query.__path[0]
        : '');
  const rawPathname = urlObj.pathname.replace(/\/+$/, '') || '/';
  const pathname =
    /^\/api(?:\/index(?:\.[cm]?[jt]s)?)?$/i.test(rawPathname) && rawQueryPath
      ? `/api/${rawQueryPath.replace(/^\/+/, '').replace(/\/+$/, '')}`
      : rawPathname;
  const method = (req.method || 'GET').toUpperCase();

  if (pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      brand: 'SYNQ',
      runtime: 'vercel',
      realtimeWs: false,
    });
    return;
  }

  if (pathname === '/api/oauth/spotify/callback') {
    const code = urlObj.searchParams.get('code') || '';
    const state = urlObj.searchParams.get('state') || '';
    const error = urlObj.searchParams.get('error') || '';
    const payloadJson = JSON.stringify({
      type: 'SPOTIFY_OAUTH_CALLBACK',
      code,
      state,
      error,
    }).replace(/</g, '\\u003c');

    const targetOriginJson = JSON.stringify(resolveSafeHostOrigin(req)).replace(/</g, '\\u003c');

    sendHtml(
      res,
      200,
      `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SYNQ · Spotify</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0B0D;color:#F5F5F7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center;padding:24px}
    .card{max-width:340px;background:#131317;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:24px}
    h1{font-size:16px;margin:0 0 8px}
    p{font-size:13px;color:#9A9AA6;margin:0 0 16px;line-height:1.5}
    button{background:#fff;color:#000;border:0;border-radius:999px;padding:10px 18px;font-weight:600;font-size:13px;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>${error ? 'Autorização cancelada' : 'Spotify conectado'}</h1>
    <p>${error ? 'Você pode fechar esta janela e tentar novamente no SYNQ.' : 'Concluindo conexão com sua conta SYNQ…'}</p>
    <button onclick="window.close()">Fechar janela</button>
  </div>
  <script>
    try {
      if (window.opener && !window.opener.closed) {
        var dest = ${targetOriginJson} || window.location.origin;
        window.opener.postMessage(${payloadJson}, dest);
      }
    } catch (e) {}
    setTimeout(function(){ try { window.close(); } catch (e) {} }, 350);
  </script>
</body>
</html>`
    );
    return;
  }

  if (pathname === '/api/crypto/markets') {
    if (!checkApiRateLimit(req, 'crypto-markets', 120, 60_000)) {
      sendJson(res, 429, { error: 'Muitas consultas em sequência. Aguarde alguns segundos.', assets: [] });
      return;
    }
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    const mode = urlObj.searchParams.get('mode') || 'all';
    const q = urlObj.searchParams.get('q') || '';
    try {
      const payload = await fetchLiveMarkets({ mode, q });
      sendJson(res, 200, payload);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Serviço de cotações indisponível no momento.';
      sendJson(res, 503, { error: msg, assets: [] });
    }
    return;
  }

  if (pathname === '/api/calls/signal') {
    if (!checkApiRateLimit(req, 'calls-signal', 90, 10_000)) {
      sendJson(res, 429, { error: 'Muitos sinais de chamada em sequência.' });
      return;
    }
    const token = getCallerToken(req);
    const sbUser = token ? await fetchSupabaseUser(token) : null;
    if (!sbUser) {
      sendJson(res, 401, { error: 'Sessão obrigatória para sinalização de chamadas.' });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const signal = (body.signal || body) as Record<string, unknown>;
      const sigType = typeof signal?.type === 'string' ? signal.type.trim() : '';
      if (!signal || typeof signal !== 'object' || !ALLOWED_CALL_SIGNAL_TYPES.has(sigType)) {
        sendJson(res, 400, { error: 'Sinal de chamada inválido.' });
        return;
      }
      if (typeof signal.fromId === 'string' && signal.fromId.trim() && signal.fromId.trim() !== sbUser.id) {
        sendJson(res, 403, { error: 'Identidade de chamada não corresponde à sessão atual.' });
        return;
      }
      const sanitizedSignal: Record<string, unknown> = {
        ...signal,
        type: sigType,
        fromId: sbUser.id,
        callId: typeof signal.callId === 'string' ? signal.callId.trim().slice(0, 120) : '',
        toId: typeof signal.toId === 'string' ? signal.toId.trim().slice(0, 120) : '',
      };
      const entry = pushCallSignalMailbox(sanitizedSignal);
      sendJson(res, 200, { ok: true, id: entry.id, ts: entry.ts });
      return;
    }
    if (method === 'GET') {
      const requestedUserId = urlObj.searchParams.get('userId') || undefined;
      const callId = urlObj.searchParams.get('callId') || undefined;
      if (requestedUserId && requestedUserId !== sbUser.id) {
        sendJson(res, 403, { error: 'Sem permissão para ler sinais de outro usuário.' });
        return;
      }
      const since = Number(urlObj.searchParams.get('since') || 0) || 0;
      const rawSignals = readCallSignalMailbox({
        userId: callId ? undefined : sbUser.id,
        callId,
        since,
      });
      const signals = rawSignals.filter((item) => {
        const sig = item.signal;
        return (
          sig.toId === sbUser.id ||
          sig.fromId === sbUser.id ||
          sig.toUserId === sbUser.id
        );
      });
      sendJson(res, 200, { signals, now: Date.now() });
      return;
    }
  }

  if (pathname === '/api/crypto/ai-analyze' && method === 'POST') {
    const body = await readJsonBody(req);
    const result = await runCryptoGeminiAnalysis(body as {
      action?: string;
      category?: string;
      asset?: CryptoAssetPayload;
      assets?: CryptoAssetPayload[];
    });
    if (result.error) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, result.data);
    return;
  }

  if (pathname.startsWith('/api/cinema/')) {
    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      '';
    const authHeader = String(req.headers.authorization || '');
    const callerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    const loadRemoteCinema = async (): Promise<CinemaState | null> => {
      try {
        const resCinema = await fetch(
          `${SUPABASE_URL}/rest/v1/cinema_state?select=state&id=eq.global&limit=1`,
          {
            headers: {
              apikey: serviceKey || SUPABASE_KEY,
              Authorization: `Bearer ${serviceKey || callerToken || SUPABASE_KEY}`,
            },
          }
        );
        if (resCinema.ok) {
          const rows = (await resCinema.json()) as Array<{ state?: CinemaState }>;
          if (rows[0]?.state && Array.isArray(rows[0].state.candidates)) {
            return rows[0].state;
          }
        }
      } catch {
        // fallback cleanly to in-memory cache
      }
      return null;
    };

    const saveRemoteCinema = async (stateToSave: CinemaState, syncScreening = false): Promise<void> => {
      (globalThis as Record<string, unknown>).__synqCinemaState = stateToSave;
      const writeToken = serviceKey || callerToken;
      if (!writeToken) return;
      try {
        await fetch(`${SUPABASE_URL}/rest/v1/cinema_state`, {
          method: 'POST',
          headers: {
            apikey: serviceKey || SUPABASE_KEY,
            Authorization: `Bearer ${writeToken}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify({
            id: 'global',
            state: stateToSave,
            updated_at: new Date().toISOString(),
          }),
        }).catch(() => undefined);

        if (syncScreening && stateToSave.nowScreening) {
          const wpSync = buildWatchPartySyncFromScreening(stateToSave.nowScreening);
          if (wpSync) {
            await fetch(`${SUPABASE_URL}/rest/v1/watch_party_rooms`, {
              method: 'POST',
              headers: {
                apikey: serviceKey || SUPABASE_KEY,
                Authorization: `Bearer ${writeToken}`,
                'Content-Type': 'application/json',
                Prefer: 'resolution=merge-duplicates',
              },
              body: JSON.stringify({
                room_id: wpSync.roomId,
                video_url: wpSync.videoUrl,
                title: wpSync.title,
                playing: true,
                playback_time: 0,
                room_shutdown: false,
                updated_at: new Date().toISOString(),
              }),
            }).catch(() => undefined);
          }
        }
      } catch {
        // non-fatal remote save
      }
    };

    const gCache = (globalThis as Record<string, unknown>).__synqCinemaState as CinemaState | undefined;
    let currentState = (await loadRemoteCinema()) || gCache || buildEmptyCinemaState();
    const ticked = tickCinemaStateSync(currentState);
    currentState = ticked.state;
    if (ticked.advanced) {
      await saveRemoteCinema(currentState, true);
    }

    if (pathname === '/api/cinema/state' && method === 'GET') {
      if (currentState.candidates.length === 0) {
        const curated = await runAutonomousCinemaCuration(currentState, false);
        if (curated.state) {
          currentState = curated.state;
          await saveRemoteCinema(currentState, true);
          sendJson(res, 200, { state: currentState });
          return;
        }
        sendJson(res, curated.status || 503, { error: curated.error || 'Falha ao iniciar Cinema IA.', state: currentState });
        return;
      }
      const healed = await healCinemaStateIfNeeded(currentState);
      currentState = healed.state;
      if (healed.changed) {
        await saveRemoteCinema(currentState, true);
      }
      sendJson(res, 200, { state: currentState });
      return;
    }

    if (pathname === '/api/cinema/curate' && method === 'POST') {
      const curated = await runAutonomousCinemaCuration(currentState, true);
      if (curated.error || !curated.state) {
        sendJson(res, curated.status || 503, { error: curated.error || 'Falha ao atualizar programação.' });
        return;
      }
      currentState = curated.state;
      await saveRemoteCinema(currentState, false);
      sendJson(res, 200, { state: currentState });
      return;
    }

    if (pathname === '/api/cinema/vote' && method === 'POST') {
      const body = await readJsonBody(req);
      const candidateId = String(body.candidateId || '').trim();
      let voterId = String(body.userId || '').trim();
      if (callerToken) {
        const sbUser = await fetchSupabaseUser(callerToken);
        if (sbUser?.id) voterId = sbUser.id;
      }
      if (!candidateId || !voterId) {
        sendJson(res, 400, { error: 'Faça login para votar na programação do Cinema.' });
        return;
      }
      currentState = applyVoteToCinemaState(currentState, candidateId, voterId);
      await saveRemoteCinema(currentState, false);
      sendJson(res, 200, { state: currentState });
      return;
    }

    if (pathname === '/api/cinema/advance' && method === 'POST') {
      const { nextState, changedScreening } = advanceCinemaRoundInState(currentState);
      currentState = nextState;
      await saveRemoteCinema(currentState, changedScreening);
      sendJson(res, 200, { state: currentState });
      return;
    }

    if (pathname === '/api/cinema/catalog' && method === 'GET') {
      const urlObj = new URL(req.url || '/api/cinema/catalog', 'http://localhost');
      const query = urlObj.searchParams.get('q') || '';
      const rawCat = urlObj.searchParams.get('category') || 'all';
      const category: 'all' | 'Grátis' | CinemaCategory =
        rawCat === 'Filme' ||
        rawCat === 'Série' ||
        rawCat === 'Anime' ||
        rawCat === 'Ao Vivo' ||
        rawCat === 'Grátis'
          ? rawCat
          : 'all';
      const cursor = urlObj.searchParams.get('cursor') || undefined;
      const page = Number(urlObj.searchParams.get('page') || 1) || 1;
      const dubbedOnly = urlObj.searchParams.get('dubbed') === 'strict';
      const catalog = await fetchCinemaCatalog({ query, category, cursor, page, dubbedOnly });
      sendJson(res, 200, catalog);
      return;
    }

    if (pathname === '/api/cinema/probe-streams' && method === 'GET') {
      const imdbId = urlObj.searchParams.get('imdbId') || '';
      const tmdbId = urlObj.searchParams.get('tmdbId') || '';
      const rawCat = urlObj.searchParams.get('category') || 'Filme';
      const category: CinemaCategory =
        rawCat === 'Anime' || rawCat === 'Série' || rawCat === 'Ao Vivo' ? rawCat : 'Filme';
      const season = Number(urlObj.searchParams.get('season') || 1) || 1;
      const episode = Number(urlObj.searchParams.get('episode') || 1) || 1;
      const probed = await probeCinemaAddonStreams({ imdbId, tmdbId, category, season, episode });
      sendJson(res, 200, probed);
      return;
    }

    if (pathname === '/api/cinema/resolve-trailer' && method === 'POST') {
      const body = await readJsonBody(req);
      const title = String(body.title || '').trim();
      if (!title) {
        sendJson(res, 400, { error: 'Título obrigatório para buscar trailer.' });
        return;
      }
      const rawCat = String(body.category || 'Filme');
      const category: CinemaCategory =
        rawCat === 'Anime' || rawCat === 'Série' || rawCat === 'Ao Vivo' ? rawCat : 'Filme';
      const resolved = await resolveCinemaTrailerLive({
        title,
        originalTitle: typeof body.originalTitle === 'string' ? body.originalTitle : undefined,
        category,
        existingYoutubeId: typeof body.existingYoutubeId === 'string' ? body.existingYoutubeId : undefined,
        existingImdbId: typeof body.existingImdbId === 'string' ? body.existingImdbId : undefined,
        existingTmdbId: typeof body.existingTmdbId === 'string' ? body.existingTmdbId : undefined,
        preferDubbed: body.preferDubbed !== false,
        mode: body.mode === 'full' ? 'full' : 'trailer',
        forceReplace: Boolean(body.forceReplace),
      });
      sendJson(res, 200, resolved);
      return;
    }

    if (pathname === '/api/cinema/nominate' && method === 'POST') {
      const body = await readJsonBody(req);
      const candidateInput = (body.candidate || {}) as Partial<CinemaCandidate>;
      if (!candidateInput.title) {
        sendJson(res, 400, { error: 'Título inválido para indicação.' });
        return;
      }
      let voterId = String(body.userId || '').trim();
      if (callerToken) {
        const sbUser = await fetchSupabaseUser(callerToken);
        if (sbUser?.id) voterId = sbUser.id;
      }
      const { nextState, candidate, changedScreening } = await nominateCandidateToCinemaState(
        currentState,
        candidateInput,
        voterId,
        Boolean(body.autoScreen)
      );
      currentState = nextState;
      await saveRemoteCinema(currentState, changedScreening);
      sendJson(res, 200, { state: currentState, candidate });
      return;
    }
  }

  if (pathname === '/api/auth/me') {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      sendJson(res, 401, { user: null });
      return;
    }
    const sbUser = await fetchSupabaseUser(token);
    if (!sbUser) {
      sendJson(res, 401, { user: null });
      return;
    }
    const profileRow = await fetchSupabaseProfile(sbUser.id, token);
    sendJson(res, 200, { user: buildUserFromSupabase(sbUser, profileRow), token });
    return;
  }

  if (pathname === '/api/auth/supabase-bridge' && method === 'POST') {
    const body = await readJsonBody(req);
    const accessToken = String(body.accessToken || '').trim();
    if (!accessToken) {
      sendJson(res, 400, { error: 'Token Supabase inválido.' });
      return;
    }
    const sbUser = await fetchSupabaseUser(accessToken);
    if (!sbUser) {
      sendJson(res, 401, { error: 'Sessão Supabase inválida ou expirada.' });
      return;
    }
    if (!sbUser.email) {
      sendJson(res, 410, { error: 'Modo ID Fantasma foi desativado permanentemente.' });
      return;
    }
    const profileRow = await fetchSupabaseProfile(sbUser.id, accessToken);
    const user = buildUserFromSupabase(sbUser, profileRow);
    sendJson(res, 200, { user, token: accessToken });
    return;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    if (!checkApiRateLimit(req, 'auth-login', 20, 60_000)) {
      sendJson(res, 429, { error: 'Muitas tentativas de login. Aguarde 1 minuto e tente novamente.' });
      return;
    }
    const body = await readJsonBody(req);
    const identifier = String(body.identifier || '').trim().toLowerCase();
    const password = String(body.password || '').trim();
    if (!identifier || !password) {
      sendJson(res, 400, { error: 'Informe seu e-mail e senha.' });
      return;
    }

    let email = identifier;
    if (!identifier.includes('@') || identifier.startsWith('@')) {
      const handle = identifier.startsWith('@') ? identifier : `@${identifier}`;
      try {
        const lookup = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?select=email&username=ilike.${encodeURIComponent(handle)}&limit=1`,
          { headers: { apikey: SUPABASE_KEY } }
        );
        if (lookup.ok) {
          const rows = (await lookup.json()) as Array<{ email?: string }>;
          if (rows[0]?.email) email = rows[0].email.toLowerCase();
        }
      } catch {
        // ignore lookup errors when schema not created
      }
    }

    if (!email.includes('@') || email.startsWith('@')) {
      sendJson(res, 401, {
        error: 'Informe o e-mail da sua conta para entrar ou clique em "Criar Conta".',
        code: 'ACCOUNT_NOT_FOUND',
      });
      return;
    }

    const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });
    const sbData = (await sbRes.json().catch(() => ({}))) as {
      access_token?: string;
      user?: { id: string; email?: string; user_metadata?: Record<string, unknown> };
      error_description?: string;
      msg?: string;
    };
    if (!sbRes.ok || !sbData.user || !sbData.access_token) {
      sendJson(res, 401, {
        error:
          'E-mail ou senha incorretos. Se ainda não criou sua conta na nuvem, clique em "Criar Conta" ou em "Esqueceu a senha?".',
        code: 'INVALID_CREDENTIALS',
      });
      return;
    }

    const profileRow = await fetchSupabaseProfile(sbData.user.id, sbData.access_token);
    sendJson(res, 200, {
      user: buildUserFromSupabase(sbData.user, profileRow),
      token: sbData.access_token,
    });
    return;
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    if (!checkApiRateLimit(req, 'auth-register', 15, 60_000)) {
      sendJson(res, 429, { error: 'Muitas criações de conta em sequência. Aguarde um minuto.' });
      return;
    }
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '').trim();
    const name = String(body.name || '').trim();
    const handle = normalizeHandle(String(body.handle || email.split('@')[0] || 'user'));

    if (!email || !email.includes('@')) {
      sendJson(res, 400, { error: 'Informe um e-mail válido.' });
      return;
    }
    if (password.length < 6) {
      sendJson(res, 400, { error: 'A senha precisa ter pelo menos 6 caracteres.' });
      return;
    }
    if (handle === OFFICIAL_HANDLE || handle.startsWith('@synq.')) {
      sendJson(res, 403, { error: 'Este @handle é reservado para contas oficiais SYNQ.' });
      return;
    }

    const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        data: { username: handle, display_name: name || handle.slice(1) },
      }),
    });
    const sbData = (await sbRes.json().catch(() => ({}))) as {
      access_token?: string;
      user?: { id: string; email?: string; user_metadata?: Record<string, unknown> };
      msg?: string;
      error_description?: string;
    };
    if (!sbRes.ok || !sbData.user) {
      const msg = String(sbData.msg || sbData.error_description || '').toLowerCase();
      if (msg.includes('already registered')) {
        sendJson(res, 409, {
          error: 'Este e-mail já está cadastrado. Use Entrar ou clique em "Esqueceu a senha?".',
          code: 'EMAIL_EXISTS',
        });
        return;
      }
      sendJson(res, 400, { error: sbData.msg || sbData.error_description || 'Não foi possível criar a conta.' });
      return;
    }

    const profileRow = sbData.access_token
      ? await fetchSupabaseProfile(sbData.user.id, sbData.access_token)
      : null;
    sendJson(res, 200, {
      user: buildUserFromSupabase(sbData.user, profileRow),
      token: sbData.access_token || '',
    });
    return;
  }

  if (pathname === '/api/auth/ghost' && method === 'POST') {
    sendJson(res, 410, { error: 'Modo ID Fantasma foi desativado permanentemente.' });
    return;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/auth/update-password' && method === 'POST') {
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const body = await readJsonBody(req);
    const password = String(body.password || '').trim();
    if (!token) {
      sendJson(res, 401, { error: 'Sessão inválida.' });
      return;
    }
    if (password.length < 6) {
      sendJson(res, 400, { error: 'A nova senha precisa ter pelo menos 6 caracteres.' });
      return;
    }
    const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password }),
    });
    if (!sbRes.ok) {
      sendJson(res, 400, { error: 'Não foi possível atualizar a senha.' });
      return;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/bootstrap') {
    sendJson(res, 200, {
      brandName: 'SYNQ',
      accounts: [
        {
          id: 'synq-official',
          name: 'SYNQ Official',
          handle: '@synq.official',
          email: '',
          avatar: APP_LOGO,
          banner: '',
          bio: 'Canal oficial principal e anúncios da plataforma SYNQ.',
          statusBubble: { emoji: '🌑', text: '' },
          link: '',
          spotifyActivity: EMPTY_SPOTIFY_ACTIVITY,
          connections: DEFAULT_CONNECTIONS,
          badges: [{ id: 'badge-founder', label: 'Oficial', dataUrl: OWNER_BADGE_SVG }],
          followersList: [],
          followingList: [],
          role: 'owner',
          badgeTier: 'platinum',
          verified: true,
          isOfficial: true,
          authorizedUserIds: [],
          createdAt: Date.now(),
        },
      ],
      posts: [],
      stories: [],
      highlights: [],
      chats: [],
      chatNotes: [],
      reports: [],
      requests: [],
      officialAnnouncements: [],
      notifications: [],
      sentinelaAlerts: [],
    });
    return;
  }

  if (pathname === '/api/profiles/search') {
    const q = (urlObj.searchParams.get('q') || '').trim();
    try {
      const filter = q
        ? `&or=(username.ilike.*${encodeURIComponent(q)}*,display_name.ilike.*${encodeURIComponent(q)}*)`
        : '';
      const fullPublicCols =
        'id,username,display_name,avatar_url,banner_url,bio,link,is_verified,is_founder,badge_tier,role,followers_list,following_list,connections,spotify_activity,status_bubble,bio_song,settings,suspended,banned,suspended_reason,warning_message,warning_at,created_at';
      const corePublicCols =
        'id,username,display_name,avatar_url,banner_url,bio,link,is_verified,is_founder,badge_tier,role,followers_list,following_list,connections,spotify_activity,status_bubble,bio_song,settings,created_at';
      let r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=${fullPublicCols}&limit=30${filter}`, {
        headers: { apikey: SUPABASE_KEY },
      });
      if (!r.ok && r.status === 400) {
        r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=${corePublicCols}&limit=30${filter}`, {
          headers: { apikey: SUPABASE_KEY },
        });
      }
      if (r.ok) {
        const rows = (await r.json()) as Array<Record<string, unknown>>;
        const profiles = rows
          .filter((row) => {
            if (!(row.is_founder || (!row.suspended && !row.banned))) return false;
            const handle = String(row.username || '').trim().toLowerCase();
            const dName = String(row.display_name || '').trim();
            if (handle.startsWith('@ghost_') || String(row.id || '').startsWith('ghost-')) return false;
            if (!row.is_founder && /^fantasma\s/i.test(dName)) return false;
            return true;
          })
          .map((row) => ({
            id: String(row.id),
            name: String(row.display_name || row.username || 'Usuário'),
            handle: String(row.username || '@user'),
            email: '',
            avatar: row.avatar_url ? String(row.avatar_url) : undefined,
            banner: row.banner_url ? String(row.banner_url) : '',
            bio: String(row.bio || ''),
            statusBubble: (row.status_bubble as Record<string, unknown>) || { emoji: '', text: '' },
            link: String(row.link || ''),
            spotifyActivity: (row.spotify_activity as Record<string, unknown>) || EMPTY_SPOTIFY_ACTIVITY,
            connections: Array.isArray(row.connections) ? row.connections : DEFAULT_CONNECTIONS,
            badges: [],
            followersList: Array.isArray(row.followers_list) ? row.followers_list : [],
            followingList: Array.isArray(row.following_list) ? row.following_list : [],
            settings: {
              privateAccount: Boolean((row.settings as Record<string, unknown> | null)?.privateAccount),
            },
            role: row.is_founder ? 'owner' : row.role === 'moderator' ? 'moderator' : 'user',
            isFounder: Boolean(row.is_founder),
            badgeTier: String(row.badge_tier || 'none'),
            verified: Boolean(row.is_verified),
            createdAt: row.created_at ? new Date(String(row.created_at)).getTime() : Date.now(),
          }));
        sendJson(res, 200, { profiles });
        return;
      }
    } catch {
      // ignore if schema not applied
    }
    sendJson(res, 200, { profiles: [] });
    return;
  }

  if (pathname === '/api/admin/action' && method === 'POST') {
    if (!checkApiRateLimit(req, 'admin-action', 40, 60_000)) {
      sendJson(res, 429, { error: 'Limite de requisições administrativas excedido.' });
      return;
    }
    const token = getCallerToken(req);
    if (!token) {
      sendJson(res, 401, { error: 'Sessão inválida.' });
      return;
    }
    const sbUser = await fetchSupabaseUser(token);
    if (!sbUser) {
      sendJson(res, 401, { error: 'Sessão Supabase expirada.' });
      return;
    }

    const callerEmail = (sbUser.email || '').trim().toLowerCase();
    const callerIsFounder = callerEmail === FOUNDER_EMAIL;
    const callerProfile = !callerIsFounder ? await fetchSupabaseProfile(sbUser.id, token) : null;
    if (!callerIsFounder && (callerProfile?.suspended || callerProfile?.banned)) {
      sendJson(res, 403, { error: 'Conta suspensa ou banida não pode executar ações administrativas.' });
      return;
    }
    const callerIsModerator = !callerIsFounder && callerProfile?.role === 'moderator';

    if (!callerIsFounder && !callerIsModerator) {
      sendJson(res, 403, { error: 'Acesso restrito ao Fundador ou Moderadores.' });
      return;
    }

    const body = await readJsonBody(req);
    const action = String(body.action || '');
    const payload = (body.payload && typeof body.payload === 'object'
      ? body.payload
      : {}) as Record<string, unknown>;

    const founderOnlyActions = new Set([
      'set_role',
      'set_brand',
      'create_official',
      'grant_official',
      'revoke_official',
    ]);
    if (!callerIsFounder && founderOnlyActions.has(action)) {
      sendJson(res, 403, { error: 'Esta ação administrativa é exclusiva do Fundador.' });
      return;
    }

    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      '';
    const targetId = payload.targetUserId ? String(payload.targetUserId) : '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId);

    if (isUuid) {
      const targetProfile = await fetchSupabaseProfile(targetId, serviceKey || token);
      if (targetProfile?.is_founder || String(targetProfile?.email || '').toLowerCase() === FOUNDER_EMAIL) {
        sendJson(res, 403, { error: 'A conta Fundador é protegida.' });
        return;
      }
      if (
        !callerIsFounder &&
        targetProfile &&
        (targetProfile.role === 'owner' || targetProfile.role === 'moderator')
      ) {
        sendJson(res, 403, { error: 'Moderadores não podem alterar outros moderadores ou administradores.' });
        return;
      }
    }

    const writeAuthToken = serviceKey || token;
    const writeApiKey = serviceKey || SUPABASE_KEY;

    if (isUuid && writeAuthToken) {
      const adminHeaders = {
        apikey: writeApiKey,
        Authorization: `Bearer ${writeAuthToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      };

      if (action === 'delete_user') {
        try {
          const reasonText = String(payload.reason || 'Conta excluída pela administração.');
          try {
            const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_moderate_user`, {
              method: 'POST',
              headers: {
                apikey: writeApiKey,
                Authorization: `Bearer ${writeAuthToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                target_user_id: targetId,
                action_type: 'delete',
                reason: reasonText,
              }),
            });
            if (rpcRes.ok) {
              if (serviceKey) {
                await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
                  method: 'DELETE',
                  headers: {
                    apikey: serviceKey,
                    Authorization: `Bearer ${serviceKey}`,
                  },
                }).catch(() => undefined);
              }
              sendJson(res, 200, { ok: true, persistedCloud: true });
              return;
            }
          } catch {
            // fall through to direct REST cleanup
          }

          const targetProfile = await fetchSupabaseProfile(targetId, writeAuthToken);
          const targetEmail = String(targetProfile?.email || '').trim().toLowerCase();
          if (targetEmail !== FOUNDER_EMAIL) {
            await fetch(`${SUPABASE_URL}/rest/v1/account_bans`, {
              method: 'POST',
              headers: {
                apikey: writeApiKey,
                Authorization: `Bearer ${writeAuthToken}`,
                'Content-Type': 'application/json',
                Prefer: 'resolution=merge-duplicates',
              },
              body: JSON.stringify({
                id: targetId,
                email: targetEmail || null,
                action_type: 'deleted',
                reason: reasonText,
              }),
            }).catch(() => undefined);
          }

          await Promise.all([
            fetch(`${SUPABASE_URL}/rest/v1/likes?user_id=eq.${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
            fetch(`${SUPABASE_URL}/rest/v1/comments?author_id=eq.${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
            fetch(`${SUPABASE_URL}/rest/v1/follows?or=(follower_id.eq.${encodeURIComponent(targetId)},following_id.eq.${encodeURIComponent(targetId)})`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
            fetch(`${SUPABASE_URL}/rest/v1/posts?author_id=eq.${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
            fetch(`${SUPABASE_URL}/rest/v1/stories?author_id=eq.${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
            fetch(`${SUPABASE_URL}/rest/v1/highlights?owner_id=eq.${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
            fetch(`${SUPABASE_URL}/rest/v1/chat_notes?user_id=eq.${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: adminHeaders,
            }).catch(() => undefined),
          ]);

          const delProfile = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`,
            { method: 'DELETE', headers: adminHeaders }
          );
          if (serviceKey) {
            await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
              method: 'DELETE',
              headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
              },
            }).catch(() => undefined);
          }

          if (delProfile.ok) {
            sendJson(res, 200, { ok: true, persistedCloud: true });
            return;
          }
        } catch {
          // fall through
        }
      }

      let patchBody: Record<string, unknown> | null = null;
      if (action === 'set_badge') {
        const rawTier = String(payload.tier || 'none');
        const safeTier =
          rawTier === 'blue' || rawTier === 'monochrome' || rawTier === 'gold'
            ? rawTier
            : rawTier === 'platinum'
              ? 'gold'
              : 'none';
        try {
          const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_set_badge_tier`, {
            method: 'POST',
            headers: {
              apikey: writeApiKey,
              Authorization: `Bearer ${writeAuthToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ target_user_id: targetId, new_tier: safeTier }),
          });
          if (rpcRes.ok) {
            sendJson(res, 200, { ok: true, persistedCloud: true });
            return;
          }
        } catch {
          // fallback to direct PATCH below
        }
        patchBody = { badge_tier: safeTier, is_verified: safeTier !== 'none' };
      } else if (action === 'set_role') {
        const nextRole = payload.role === 'moderator' ? 'moderator' : 'user';
        try {
          const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_set_user_role`, {
            method: 'POST',
            headers: {
              apikey: writeApiKey,
              Authorization: `Bearer ${writeAuthToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ target_user_id: targetId, new_role: nextRole }),
          });
          if (rpcRes.ok) {
            sendJson(res, 200, { ok: true, persistedCloud: true });
            return;
          }
        } catch {
          // fallback to direct PATCH
        }
        patchBody = { role: nextRole };
      } else if (action === 'suspend_user' || action === 'ban_user' || action === 'warn_user') {
        const modType =
          action === 'ban_user'
            ? 'ban'
            : action === 'warn_user'
              ? 'warn'
              : payload.suspended
                ? 'suspend'
                : 'unsuspend';
        const modReason = String(
          payload.reason ||
            (modType === 'ban'
              ? 'Conta banida permanentemente pela administração.'
              : modType === 'warn'
                ? 'Aviso oficial da administração SYNQ.'
                : payload.suspended
                  ? 'Conta suspensa pela administração.'
                  : '')
        );
        try {
          const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_moderate_user`, {
            method: 'POST',
            headers: {
              apikey: writeApiKey,
              Authorization: `Bearer ${writeAuthToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              target_user_id: targetId,
              action_type: modType,
              reason: modReason,
            }),
          });
          if (rpcRes.ok) {
            sendJson(res, 200, { ok: true, persistedCloud: true });
            return;
          }
        } catch {
          // fallback to direct PATCH below
        }
        if (action === 'suspend_user') {
          const suspended = Boolean(payload.suspended);
          patchBody = {
            suspended,
            banned: false,
            suspended_reason: suspended ? modReason : null,
          };
        } else if (action === 'ban_user') {
          patchBody = {
            suspended: true,
            banned: true,
            suspended_reason: modReason,
          };
        } else {
          patchBody = {
            warning_message: modReason,
            warning_at: new Date().toISOString(),
          };
        }
      }

      if (patchBody) {
        try {
          const idFilter =
            action === 'set_badge' && callerIsFounder
              ? `id=eq.${encodeURIComponent(targetId)}`
              : `id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`;
          const patchRes = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?${idFilter}`,
            {
              method: 'PATCH',
              headers: adminHeaders,
              body: JSON.stringify(patchBody),
            }
          );
          if (patchRes.ok) {
            if (action === 'ban_user') {
              const targetProfile = await fetchSupabaseProfile(targetId, writeAuthToken);
              const targetEmail = String(targetProfile?.email || '').trim().toLowerCase();
              if (targetEmail !== FOUNDER_EMAIL) {
                await fetch(`${SUPABASE_URL}/rest/v1/account_bans`, {
                  method: 'POST',
                  headers: {
                    apikey: writeApiKey,
                    Authorization: `Bearer ${writeAuthToken}`,
                    'Content-Type': 'application/json',
                    Prefer: 'resolution=merge-duplicates',
                  },
                  body: JSON.stringify({
                    id: targetId,
                    email: targetEmail || null,
                    action_type: 'banned',
                    reason: String(payload.reason || 'Conta banida permanentemente pela administração.'),
                  }),
                }).catch(() => undefined);
              }
            } else if (action === 'suspend_user' && !payload.suspended) {
              await fetch(
                `${SUPABASE_URL}/rest/v1/account_bans?id=eq.${encodeURIComponent(targetId)}`,
                { method: 'DELETE', headers: adminHeaders }
              ).catch(() => undefined);
            }
            sendJson(res, 200, { ok: true, persistedCloud: true });
            return;
          }
        } catch {
          // fall through to skippedCloud
        }
      }
    }

    sendJson(res, 200, { ok: true, skippedCloud: true });
    return;
  }

  // Delete own account (or Founder deleting a non-founder account)
  if (pathname.startsWith('/api/profiles/') && method === 'DELETE') {
    const targetId = decodeURIComponent(pathname.slice('/api/profiles/'.length).replace(/\/+$/, ''));
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      sendJson(res, 401, { error: 'Sessão inválida para excluir conta.' });
      return;
    }
    const sbUser = await fetchSupabaseUser(token);
    if (!sbUser) {
      sendJson(res, 401, { error: 'Sessão expirada.' });
      return;
    }
    const callerEmail = (sbUser.email || '').trim().toLowerCase();
    const callerIsFounder = callerEmail === FOUNDER_EMAIL;
    if (sbUser.id !== targetId && !callerIsFounder) {
      sendJson(res, 403, { error: 'Sem permissão para excluir esta conta.' });
      return;
    }

    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      '';
    const writeToken = serviceKey || token;
    const writeKey = serviceKey || SUPABASE_KEY;

    const targetProfile = await fetchSupabaseProfile(targetId, writeToken);
    const targetEmail = String(targetProfile?.email || (sbUser.id === targetId ? callerEmail : '')).trim().toLowerCase();
    if (targetProfile?.is_founder || targetProfile?.is_official || targetEmail === FOUNDER_EMAIL) {
      sendJson(res, 403, { error: 'Contas Fundador ou Oficiais são protegidas contra exclusão.' });
      return;
    }

    if (sbUser.id === targetId) {
      try {
        const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/delete_own_account`, {
          method: 'POST',
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: '{}',
        });
        if (rpcRes.ok) {
          sendJson(res, 200, { ok: true, persistedCloud: true });
          return;
        }
      } catch {
        // fall through to cascade delete
      }
    }

    const adminHeaders = {
      apikey: writeKey,
      Authorization: `Bearer ${writeToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    };

    try {
      await fetch(`${SUPABASE_URL}/rest/v1/account_bans`, {
        method: 'POST',
        headers: {
          apikey: writeKey,
          Authorization: `Bearer ${writeToken}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: targetId,
          email: targetEmail || null,
          action_type: 'deleted',
          reason: sbUser.id === targetId ? 'Conta excluída pelo próprio usuário.' : 'Conta excluída pela administração.',
        }),
      }).catch(() => undefined);

      await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/likes?user_id=eq.${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
        fetch(`${SUPABASE_URL}/rest/v1/comments?author_id=eq.${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
        fetch(`${SUPABASE_URL}/rest/v1/follows?or=(follower_id.eq.${encodeURIComponent(targetId)},following_id.eq.${encodeURIComponent(targetId)})`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
        fetch(`${SUPABASE_URL}/rest/v1/posts?author_id=eq.${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
        fetch(`${SUPABASE_URL}/rest/v1/stories?author_id=eq.${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
        fetch(`${SUPABASE_URL}/rest/v1/highlights?owner_id=eq.${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
        fetch(`${SUPABASE_URL}/rest/v1/chat_notes?user_id=eq.${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: adminHeaders,
        }).catch(() => undefined),
      ]);

      const delProfile = await fetch(
        `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`,
        { method: 'DELETE', headers: adminHeaders }
      );

      if (serviceKey) {
        await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        }).catch(() => undefined);
      }

      if (delProfile.ok) {
        sendJson(res, 200, { ok: true, persistedCloud: true });
        return;
      }
      sendJson(res, 500, { error: 'Execute o script supabase/schema.sql no Supabase para habilitar exclusão na nuvem.' });
      return;
    } catch {
      sendJson(res, 500, { error: 'Erro ao excluir conta na nuvem.' });
      return;
    }
  }

  const chatMsgMatch = pathname.match(/^\/api\/chats\/([^/]+)\/messages\/([^/]+)$/);
  if (chatMsgMatch && method === 'DELETE') {
    const chatId = decodeURIComponent(chatMsgMatch[1]);
    const msgId = decodeURIComponent(chatMsgMatch[2]);
    const token = getCallerToken(req);
    if (!token) {
      sendJson(res, 401, { error: 'Sessão obrigatória para apagar mensagens.' });
      return;
    }
    const sbUser = await fetchSupabaseUser(token);
    if (!sbUser) {
      sendJson(res, 401, { error: 'Sessão expirada.' });
      return;
    }
    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      '';
    const writeToken = serviceKey || token;
    const writeKey = serviceKey || SUPABASE_KEY;
    const callerEmail = (sbUser.email || '').trim().toLowerCase();
    const callerIsFounder = callerEmail === FOUNDER_EMAIL;
    const callerProfile = !callerIsFounder ? await fetchSupabaseProfile(sbUser.id, token) : null;
    const callerIsActiveMod =
      !callerIsFounder &&
      callerProfile?.role === 'moderator' &&
      !callerProfile?.suspended &&
      !callerProfile?.banned;

    try {
      const readHeaders = { apikey: writeKey, Authorization: `Bearer ${writeToken}` };
      const [msgRes, chatRes] = await Promise.all([
        fetch(
          `${SUPABASE_URL}/rest/v1/chat_messages?select=id,sender_id,chat_id&id=eq.${encodeURIComponent(msgId)}&chat_id=eq.${encodeURIComponent(chatId)}&limit=1`,
          { headers: readHeaders }
        ),
        fetch(
          `${SUPABASE_URL}/rest/v1/chats?select=id,owner_id,is_official,participant_ids&id=eq.${encodeURIComponent(chatId)}&limit=1`,
          { headers: readHeaders }
        ),
      ]);
      const msgRows = msgRes.ok ? ((await msgRes.json()) as Array<{ id: string; sender_id?: string }>) : [];
      const chatRows = chatRes.ok
        ? ((await chatRes.json()) as Array<{
            id: string;
            owner_id?: string;
            is_official?: boolean;
            participant_ids?: unknown;
          }>)
        : [];
      const targetMsg = msgRows[0];
      const targetChat = chatRows[0];

      if (!targetMsg) {
        sendJson(res, 200, { ok: true, mode: 'vercel', msgId });
        return;
      }

      const isParticipant =
        Boolean(targetChat) &&
        (targetChat.owner_id === sbUser.id ||
          (Array.isArray(targetChat.participant_ids) && targetChat.participant_ids.includes(sbUser.id)));
      const canDelete =
        callerIsFounder ||
        callerIsActiveMod ||
        targetMsg.sender_id === sbUser.id ||
        (Boolean(targetChat) && !targetChat.is_official && isParticipant);

      if (!canDelete) {
        sendJson(res, 403, { error: 'Sem permissão para apagar esta mensagem.' });
        return;
      }

      const delRes = await fetch(
        `${SUPABASE_URL}/rest/v1/chat_messages?id=eq.${encodeURIComponent(msgId)}&chat_id=eq.${encodeURIComponent(chatId)}`,
        {
          method: 'DELETE',
          headers: readHeaders,
        }
      );
      if (delRes.ok) {
        sendJson(res, 200, { ok: true, deleted: true, msgId });
        return;
      }
    } catch {
      // fall through cleanly
    }
    sendJson(res, 200, { ok: true, mode: 'vercel', msgId });
    return;
  }

  // Graceful acknowledgement for state-sync endpoints handled primarily via Supabase client on Vercel
  if (
    pathname.startsWith('/api/posts') ||
    pathname.startsWith('/api/stories') ||
    pathname.startsWith('/api/highlights') ||
    pathname.startsWith('/api/chats') ||
    pathname.startsWith('/api/notes') ||
    pathname.startsWith('/api/profiles') ||
    pathname.startsWith('/api/watch-party') ||
    pathname.startsWith('/api/requests') ||
    pathname.startsWith('/api/reports') ||
    pathname.startsWith('/api/notifications') ||
    pathname.startsWith('/api/announcements') ||
    pathname.startsWith('/api/sentinela')
  ) {
    sendJson(res, 200, { ok: true, mode: 'vercel' });
    return;
  }

  sendJson(res, 404, { error: 'Rota de API não encontrada.' });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno no servidor.';
    if (!res.headersSent) {
      sendJson(res, 500, { error: msg });
    }
  }
}
