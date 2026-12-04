import type { CryptoAsset } from '@/store';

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

function formatCompactUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '$0';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(2)}M`;
  if (val >= 1e3) return `$${(val / 1e3).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function buildSparkline(current: number, change24h: number): number[] {
  const safePrice = current > 0 ? current : 1;
  const start = safePrice / Math.max(0.1, 1 + change24h / 100);
  const points: number[] = [];
  for (let i = 0; i < 16; i += 1) {
    const t = i / 15;
    const wave = Math.sin(i * 1.15) * (Math.abs(change24h) * 0.002 + 0.005);
    points.push(Number((start + (safePrice - start) * t + safePrice * wave).toPrecision(5)));
  }
  points.push(safePrice);
  return points;
}

interface DexPairClient {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  txns?: { h24?: { buys?: number; sells?: number } };
  volume?: { h24?: number };
  priceChange?: { m5?: number; h1?: number; h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: { imageUrl?: string };
}

function mapDexPair(pair: DexPairClient, iconUrl?: string): CryptoAsset | null {
  const price = Number(pair.priceUsd || 0);
  const symbol = String(pair.baseToken?.symbol || '').trim().toUpperCase();
  const name = String(pair.baseToken?.name || symbol).trim();
  const tokenAddress = String(pair.baseToken?.address || '').trim();
  const chainId = String(pair.chainId || 'dex').toLowerCase();
  if (!price || !symbol || !tokenAddress) return null;

  const liqUsd = Number(pair.liquidity?.usd || 0);
  const volUsd = Number(pair.volume?.h24 || 0);
  const fdvUsd = Number(pair.fdv || pair.marketCap || 0);
  const change24h = Number((pair.priceChange?.h24 ?? 0).toFixed(2));
  const change1h = typeof pair.priceChange?.h1 === 'number' ? Number(pair.priceChange.h1.toFixed(2)) : undefined;
  const change5m = typeof pair.priceChange?.m5 === 'number' ? Number(pair.priceChange.m5.toFixed(2)) : undefined;

  return {
    id: `dex:${chainId}:${tokenAddress}`,
    symbol,
    name,
    price,
    change24h,
    change1h,
    change5m,
    marketCap: fdvUsd > 0 ? formatCompactUsd(fdvUsd) : formatCompactUsd(liqUsd),
    volume24h: formatCompactUsd(volUsd),
    volume24hUsd: volUsd,
    marketCapUsd: fdvUsd > 0 ? fdvUsd : liqUsd,
    high24h: price * (1 + Math.max(0.03, Math.abs(change24h) / 100)),
    low24h: price * Math.max(0.2, 1 - Math.max(0.03, Math.abs(change24h) / 100)),
    sparkline: buildSparkline(price, change24h),
    starred: false,
    category: 'meme',
    source: 'dexscreener',
    chainId,
    dexId: pair.dexId,
    pairAddress: pair.pairAddress,
    tokenAddress,
    dexUrl:
      pair.url ||
      (pair.pairAddress ? `https://dexscreener.com/${chainId}/${pair.pairAddress}` : undefined),
    logoUrl: pair.info?.imageUrl || iconUrl,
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

export async function fetchDirectLiveCryptoMarkets(): Promise<CryptoAsset[]> {
  const [cgRes, boostRes] = await Promise.allSettled([
    fetch(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=35&page=1&sparkline=true&price_change_percentage=1h,24h',
      { signal: AbortSignal.timeout(7000) }
    ),
    fetch('https://api.dexscreener.com/token-boosts/top/v1', {
      signal: AbortSignal.timeout(6500),
    }),
  ]);

  const majors: CryptoAsset[] = [];
  if (cgRes.status === 'fulfilled' && cgRes.value.ok) {
    const rows = (await cgRes.value.json().catch(() => [])) as Array<{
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
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (!Number(r.current_price)) continue;
        const sym = String(r.symbol || '').toUpperCase();
        const price = Number(r.current_price);
        const change24h = Number((r.price_change_percentage_24h || 0).toFixed(2));
        const rawSpark = r.sparkline_in_7d?.price ?? [];
        const sliced = rawSpark.length > 24 ? rawSpark.slice(-24) : rawSpark;
        majors.push({
          id: r.id,
          symbol: sym,
          name: r.name,
          price,
          change24h,
          change1h:
            typeof r.price_change_percentage_1h_in_currency === 'number'
              ? Number(r.price_change_percentage_1h_in_currency.toFixed(2))
              : undefined,
          marketCap: formatCompactUsd(Number(r.market_cap || 0)),
          volume24h: formatCompactUsd(Number(r.total_volume || 0)),
          volume24hUsd: Number(r.total_volume || 0),
          marketCapUsd: Number(r.market_cap || 0),
          high24h: Number(r.high_24h || price * 1.03),
          low24h: Number(r.low_24h || price * 0.97),
          sparkline: sliced.length >= 2 ? sliced : buildSparkline(price, change24h),
          starred: false,
          category: KNOWN_MEME_SYMBOLS.has(sym) ? 'meme' : 'major',
          source: 'coingecko',
          logoUrl: r.image,
        });
      }
    }
  }

  const memes: CryptoAsset[] = [];
  if (boostRes.status === 'fulfilled' && boostRes.value.ok) {
    const boosts = (await boostRes.value.json().catch(() => [])) as Array<{
      chainId?: string;
      tokenAddress?: string;
      icon?: string;
    }>;
    if (Array.isArray(boosts) && boosts.length > 0) {
      const iconMap = new Map<string, string>();
      const byChain = new Map<string, string[]>();
      for (const b of boosts.slice(0, 24)) {
        const chain = String(b.chainId || '').toLowerCase();
        const addr = String(b.tokenAddress || '').trim();
        if (!chain || !addr) continue;
        if (b.icon) iconMap.set(`${chain}:${addr.toLowerCase()}`, b.icon);
        const list = byChain.get(chain) ?? [];
        if (list.length < 15) list.push(addr);
        byChain.set(chain, list);
      }

      const pairBatches = await Promise.allSettled(
        Array.from(byChain.entries()).slice(0, 3).map(async ([chain, addrs]) => {
          const r = await fetch(
            `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${addrs.join(',')}`,
            { signal: AbortSignal.timeout(6500) }
          );
          if (!r.ok) return [] as DexPairClient[];
          return (await r.json().catch(() => [])) as DexPairClient[];
        })
      );

      const seen = new Set<string>();
      for (const res of pairBatches) {
        if (res.status !== 'fulfilled' || !Array.isArray(res.value)) continue;
        for (const pair of res.value) {
          const chain = String(pair.chainId || '').toLowerCase();
          const addr = String(pair.baseToken?.address || '').toLowerCase();
          const mapped = mapDexPair(pair, iconMap.get(`${chain}:${addr}`));
          if (!mapped || seen.has(mapped.id)) continue;
          seen.add(mapped.id);
          memes.push(mapped);
        }
      }
    }
  }

  const combined: CryptoAsset[] = [];
  const seenIds = new Set<string>();
  for (const m of [...majors.slice(0, 12), ...memes.slice(0, 18), ...majors.slice(12), ...memes.slice(18)]) {
    if (seenIds.has(m.id)) continue;
    seenIds.add(m.id);
    combined.push(m);
  }
  return combined;
}

export async function searchDirectDexScreener(query: string): Promise<CryptoAsset[]> {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query.trim())}`,
      { signal: AbortSignal.timeout(6500) }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as { pairs?: DexPairClient[] };
    const pairs = Array.isArray(json.pairs) ? json.pairs : [];
    const out: CryptoAsset[] = [];
    const seen = new Set<string>();
    for (const pair of pairs.slice(0, 30)) {
      const mapped = mapDexPair(pair);
      if (!mapped || seen.has(mapped.id)) continue;
      seen.add(mapped.id);
      out.push(mapped);
    }
    return out;
  } catch {
    return [];
  }
}
