import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type CinemaCategory = 'Filme' | 'Série' | 'Anime' | 'Ao Vivo';
export type CinemaPosterMotif = 'cyber' | 'cosmic' | 'noir' | 'crimson' | 'mecha' | 'fantasy';

export interface CinemaPosterSpec {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  motif: CinemaPosterMotif;
  taglinePtBr: string;
  badgeLabelPtBr: string;
}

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
  posterSpec: CinemaPosterSpec;
  voterIds: string[];
  votesCount: number;
}

export interface CinemaHistoryEntry {
  roundNumber: number;
  winnerId: string;
  winnerTitle: string;
  category: CinemaCategory;
  trailerYoutubeId: string;
  endedAt: number;
  votes: number;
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
  history: CinemaHistoryEntry[];
}

export const CINEMA_ROUND_MS = 15 * 60 * 1000;
export const CINEMA_WATCH_PARTY_ROOM_ID = 'cinema';

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

let inFlightCuration: Promise<{
  state?: CinemaState;
  error?: string;
  status?: number;
}> | null = null;

function createGeminiCinemaClient(): { ai?: GoogleGenAI; error?: string } {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      error:
        'Chave Gemini (GEMINI_API_KEY) não configurada no servidor. Configure a chave para ativar a curadoria autônoma do Cinema.',
    };
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return { ai };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function extractYoutubeIdFromAny(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_REGEX.test(trimmed)) return trimmed;
  const match =
    trimmed.match(/[?&]v=([A-Za-z0-9_-]{11})/) ||
    trimmed.match(/youtu\.be\/([A-Za-z0-9_-]{11})/) ||
    trimmed.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{11})/) ||
    trimmed.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/) ||
    trimmed.match(/youtube-nocookie\.com\/embed\/([A-Za-z0-9_-]{11})/);
  return match?.[1] ?? null;
}

function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed) || /^#[0-9a-f]{3}$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function sanitizeMotif(raw: unknown, category: CinemaCategory): CinemaPosterMotif {
  const valid: CinemaPosterMotif[] = ['cyber', 'cosmic', 'noir', 'crimson', 'mecha', 'fantasy'];
  if (typeof raw === 'string' && valid.includes(raw as CinemaPosterMotif)) {
    return raw as CinemaPosterMotif;
  }
  if (category === 'Ao Vivo') return 'cyber';
  if (category === 'Anime') return 'mecha';
  if (category === 'Série') return 'noir';
  return 'cosmic';
}

function slugifyId(title: string, category: CinemaCategory, idx: number): string {
  const slug = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return `cin-${category.toLowerCase().slice(0, 3)}-${slug || idx}-${idx}`;
}

export interface YoutubeOembedMeta {
  ok: boolean;
  title?: string;
  authorName?: string;
}

const youtubeOembedCache = new Map<string, YoutubeOembedMeta & { expiresAt: number }>();

const UNOFFICIAL_TRAILER_RE =
  /trailers?\s*exclusiv|trailers?\s*br\b|mundo\s*dos\s*trailers|canal\s*dos\s*trailers|cine\s*trailer|screen\s*culture|kh\s*studio|royal\s*trailer|teaser\s*pro|fan[\s-]?made|concept\s*trailer|top\s*trailers|trailer\s*city|fandub|dublagem\s*de\s*f[aã]|rapid\s*trailer|trailer\s*spot|one\s*media\b|joblo|kinocheck|\b(react|review|an[aá]lise|explicado|resumo|parody|ai\s*trailer|fake)\b/i;

const OFFICIAL_PTBR_CHANNEL_RE =
  /sony\s*pictures\s*brasil|warner\s*bros\.?\s*(pictures\s*)?brasil|universal\s*pictures\s*brasil|paramount\s*(pictures\s*)?brasil|disney\s*(brasil|plus)|20th\s*century\s*(studios\s*)?brasil|marvel\s*brasil|dc\s*brasil|netflix\s*brasil|prime\s*video\s*brasil|max\s*brasil|hbo\s*(brasil|max)|apple\s*tv|paris\s*filmes|diamond\s*films|imagem\s*filmes|globoplay|playarte|crunchyroll\s*brasil|star\+|telecine|lionsgate\s*brasil/i;

const OFFICIAL_GLOBAL_CHANNEL_RE =
  /warner\s*bros|universal\s*pictures|sony\s*pictures|paramount\s*pictures|walt\s*disney|marvel\s*entertainment|20th\s*century|netflix|prime\s*video|amazon\s*mgm|hbo|max\b|apple\s*tv|a24|lionsgate|blumhouse|focus\s*features|neon|searchlight|mgm|pixar|dreamworks|illumination|peacock|hulu|showtime|starz|fx\s*networks|amc|syfy|legendary|miramax|studio\s*canal|dc\b/i;

const OFFICIAL_ANIME_CHANNEL_RE =
  /crunchyroll|toho(\s*animation)?|aniplex|kadokawa|mappa|bandai(\s*namco)?|shonen\s*jump|jump\s*comics|viz\s*media|pony\s*canyon|avex|ufotable|kyoto\s*animation|bones|studio\s*ghibli|trigger|wit\s*studio|cloverworks|toei\s*animation|kodansha|tms\s*entertainment|shochiku|king\s*records|netflix\s*anime/i;

export function isUnofficialTrailerSource(authorName?: string, videoTitle?: string): boolean {
  const author = String(authorName || '').trim();
  const title = String(videoTitle || '').trim();
  if (author && UNOFFICIAL_TRAILER_RE.test(author)) return true;
  if (title && UNOFFICIAL_TRAILER_RE.test(title)) return true;
  return false;
}

function normalizeMatchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'com', 'dos', 'das', 'para', 'por', 'filme', 'movie', 'serie', 'series', 'anime'].includes(w));
}

function isRelevantTrailerTitle(videoTitle: string, targetTitle: string, originalTitle?: string): boolean {
  const normVid = videoTitle
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const titleTokens = [
    ...normalizeMatchTokens(targetTitle),
    ...(originalTitle ? normalizeMatchTokens(originalTitle) : []),
  ];
  if (titleTokens.length === 0) return true;
  return titleTokens.some((tok) => normVid.includes(tok));
}

function scoreOfficialTrailerMeta(
  authorName?: string,
  videoTitle?: string,
  category: CinemaCategory = 'Filme',
  mode: 'trailer' | 'full' = 'trailer',
  targetTitle?: string,
  originalTitle?: string
): number {
  const author = String(authorName || '').trim();
  const title = String(videoTitle || '').trim();
  if (isUnofficialTrailerSource(author, title)) return -1000;

  if (mode === 'trailer') {
    if (/\b(filme\s*completo|full\s*movie|epis[oó]dio\s*completo|opening|ending|soundtrack|ost|trilha\s*sonora)\b/i.test(title)) {
      return -1000;
    }
    if (!/\b(trailer|teaser|pv|pr[eé]via|sneak\s*peek|official\s*clip)\b/i.test(title)) {
      return -1000;
    }
    if (targetTitle && !isRelevantTrailerTitle(title, targetTitle, originalTitle)) {
      return -1000;
    }
  }

  let score = 0;
  if (OFFICIAL_PTBR_CHANNEL_RE.test(author)) score += 450;
  else if (category === 'Anime' && OFFICIAL_ANIME_CHANNEL_RE.test(author)) score += 380;
  else if (OFFICIAL_GLOBAL_CHANNEL_RE.test(author)) score += 350;
  else if (/\b(official|oficial)\b/i.test(author) && /\b(pictures|studios?|entertainment|animation)\b/i.test(author)) score += 160;
  else return -200;

  if (/\b(official|oficial)\b/i.test(title)) score += 40;
  if (/\b(dublado|portugu[eê]s|pt-br)\b/i.test(`${author} ${title}`)) score += 25;
  return score;
}

export async function fetchYoutubeOembedMeta(youtubeId: string): Promise<YoutubeOembedMeta> {
  const clean = extractYoutubeIdFromAny(youtubeId);
  if (!clean) return { ok: false };
  const cached = youtubeOembedCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: cached.ok, title: cached.title, authorName: cached.authorName };
  }
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${clean}`)}&format=json`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) {
      youtubeOembedCache.set(clean, { ok: false, expiresAt: Date.now() + 15 * 60 * 1000 });
      return { ok: false };
    }
    const json = (await res.json()) as { title?: string; author_name?: string };
    const meta: YoutubeOembedMeta = {
      ok: true,
      title: String(json.title || '').trim(),
      authorName: String(json.author_name || '').trim(),
    };
    youtubeOembedCache.set(clean, {
      ...meta,
      expiresAt: Date.now() + 6 * 60 * 60 * 1000,
    });
    return meta;
  } catch {
    return { ok: false };
  }
}

export async function isYoutubePlayablePublic(youtubeId: string): Promise<boolean> {
  const meta = await fetchYoutubeOembedMeta(youtubeId);
  return meta.ok;
}

async function fetchItunesBrPreviewMp4(query: string): Promise<{
  previewUrl?: string;
  artworkUrl?: string;
}> {
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=br&media=movie&limit=2`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return {};
    const json = (await res.json()) as {
      results?: Array<{ previewUrl?: string; artworkUrl100?: string }>;
    };
    const hit = json.results?.find((r) => typeof r.previewUrl === 'string' && r.previewUrl.startsWith('http'));
    if (!hit) return {};
    return {
      previewUrl: hit.previewUrl,
      artworkUrl: hit.artworkUrl100 ? hit.artworkUrl100.replace('100x100bb', '600x900bb') : undefined,
    };
  } catch {
    return {};
  }
}

interface LiveCinemaSeed {
  title: string;
  originalTitle?: string;
  suggestedCategory: CinemaCategory;
  year: number;
  genres: string;
  synopsis: string;
  trailerYoutubeId: string;
  coverImageUrl?: string;
  backdropUrl?: string;
  watchOffers?: CinemaWatchOffer[];
  source: string;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function cleanTrailerTitle(rawTitle: string): string {
  return decodeXmlEntities(rawTitle)
    .replace(/\|.*$/g, '')
    .replace(/\b(Official|Teaser|Trailer|Final|Sneak Peek|Clip|Season \d+ Teaser|Only in Theaters|Now Playing|Netflix|Prime Video|Warner Bros\.?)\b/gi, '')
    .replace(/\(\d{4}\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[-–—:\s]+$/g, '')
    .trim();
}

async function fetchAnilistTrendingAnimes(): Promise<LiveCinemaSeed[]> {
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: `{
          Page(perPage: 12) {
            media(type: ANIME, sort: TRENDING_DESC, status_in: [RELEASING, NOT_YET_RELEASED], isAdult: false) {
              title { romaji english native }
              genres
              seasonYear
              coverImage { extraLarge large }
              bannerImage
              trailer { id site }
              description(asHtml: false)
            }
          }
        }`,
      }),
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: {
        Page?: {
          media?: Array<{
            title?: { romaji?: string; english?: string; native?: string };
            genres?: string[];
            seasonYear?: number;
            coverImage?: { extraLarge?: string; large?: string };
            bannerImage?: string;
            trailer?: { id?: string; site?: string };
            description?: string;
          }>;
        };
      };
    };
    const items = json.data?.Page?.media ?? [];
    const out: LiveCinemaSeed[] = [];
    for (const item of items) {
      const title = (item.title?.english || item.title?.romaji || '').trim();
      const ytId =
        item.trailer?.site === 'youtube' ? extractYoutubeIdFromAny(item.trailer.id) : null;
      if (!title || !ytId) continue;
      out.push({
        title,
        originalTitle: item.title?.native || item.title?.romaji || undefined,
        suggestedCategory: 'Anime',
        year: Number(item.seasonYear) || new Date().getFullYear(),
        genres: (item.genres || []).slice(0, 2).join(' · ') || 'Anime',
        synopsis: String(item.description || '').replace(/<[^>]+>/g, '').slice(0, 260),
        trailerYoutubeId: ytId,
        coverImageUrl: item.coverImage?.extraLarge || item.coverImage?.large || undefined,
        backdropUrl:
          item.bannerImage || item.coverImage?.extraLarge || item.coverImage?.large || undefined,
        source: 'AniList',
      });
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchYoutubeOfficialChannelFeeds(): Promise<LiveCinemaSeed[]> {
  const channels: Array<{
    name: string;
    channelId: string;
    defaultCategory: CinemaCategory;
  }> = [
    { name: 'Warner Bros', channelId: 'UCjmJDM5pRKbUlVIzDYYWb6g', defaultCategory: 'Filme' },
    { name: 'Universal Pictures', channelId: 'UCq0OueAsdxH6b8nyAspwViw', defaultCategory: 'Filme' },
    { name: 'Sony Pictures', channelId: 'UCz97F7dMxBNOfGYu3rx8aCw', defaultCategory: 'Filme' },
    { name: 'Netflix', channelId: 'UCWOA1ZGywLbqmigxE4Qlvuw', defaultCategory: 'Série' },
    { name: 'Prime Video', channelId: 'UCQJWtTnAHhEG5w4uN0udnUQ', defaultCategory: 'Série' },
    { name: 'Crunchyroll', channelId: 'UC6pGDc4bFGD1_36IKv3FnYg', defaultCategory: 'Anime' },
  ];

  const settled = await Promise.allSettled(
    channels.map(async (ch) => {
      const res = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (!res.ok) return [] as LiveCinemaSeed[];
      const xml = await res.text();
      const matches = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 8);
      const list: LiveCinemaSeed[] = [];
      for (const m of matches) {
        const block = m[1];
        const vid = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
        const rawTitle = block.match(/<title>([^<]+)<\/title>/)?.[1]?.trim() || '';
        const desc = block.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1]?.trim() || '';
        const pub = block.match(/<published>([^<]+)<\/published>/)?.[1] || '';
        if (!vid || !YOUTUBE_ID_REGEX.test(vid) || !rawTitle) continue;
        if (/#shorts/i.test(rawTitle) || /\bClip\b/i.test(rawTitle)) continue;

        const isTrailerish = /\b(trailer|teaser|sneak peek|season|temporada|filme|movie|official)\b/i.test(rawTitle);
        if (!isTrailerish && list.length >= 2) continue;

        const cleaned = cleanTrailerTitle(rawTitle);
        const displayTitle = cleaned.length >= 3 ? cleaned : decodeXmlEntities(rawTitle).slice(0, 60);
        const yearMatch = pub.match(/^(\d{4})/);

        list.push({
          title: displayTitle,
          suggestedCategory: ch.defaultCategory,
          year: yearMatch ? Number(yearMatch[1]) : new Date().getFullYear(),
          genres: ch.defaultCategory === 'Anime' ? 'Anime · Estreia' : 'Lançamento Oficial',
          synopsis: decodeXmlEntities(desc).replace(/\s+/g, ' ').slice(0, 260),
          trailerYoutubeId: vid,
          coverImageUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          backdropUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          source: ch.name,
        });
        if (list.length >= 3) break;
      }
      return list;
    })
  );

  const out: LiveCinemaSeed[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') out.push(...r.value);
  }
  return out;
}

interface JustWatchClip {
  externalId?: string;
  name?: string;
}

interface JustWatchOffer {
  monetizationType?: string;
  standardWebURL?: string;
  package?: { clearName?: string };
}

interface JustWatchEdge {
  node?: {
    id?: string;
    objectType?: 'MOVIE' | 'SHOW';
    content?: {
      title?: string;
      originalTitle?: string;
      originalReleaseYear?: number;
      shortDescription?: string;
      posterUrl?: string;
      backdrops?: Array<{ backdropUrl?: string }>;
      genres?: Array<{ shortName?: string; translation?: string }>;
      scoring?: { imdbScore?: number | null };
      clips?: JustWatchClip[];
    };
    offers?: JustWatchOffer[];
  };
}

function pickBestPtBrClip(clips?: JustWatchClip[]): {
  youtubeId: string;
  dubbedPtBr: boolean;
  languageLabel: string;
} {
  if (!Array.isArray(clips) || clips.length === 0) {
    return { youtubeId: '', dubbedPtBr: false, languageLabel: 'PT-BR / Trailer' };
  }
  let best: { id: string; score: number; dubbed: boolean; label: string } | null = null;
  for (const clip of clips) {
    const id = extractYoutubeIdFromAny(clip.externalId);
    if (!id) continue;
    const name = String(clip.name || '').trim();
    const isDub = /\b(dublado|dub|áudio\s+pt|pt-br|portugu[eê]s|versão\s+brasileira)\b/i.test(name);
    const isLeg = /\blegendado\b/i.test(name);
    const isTrailer = /\b(trailer|teaser|oficial|brasileiro)\b/i.test(name);
    const score = (isDub ? 100 : 0) + (isTrailer ? 30 : 0) + (isLeg ? -15 : 10);
    const label = isDub ? 'Dublado PT-BR' : isLeg ? 'Legendado PT-BR' : 'Oficial BR';
    if (!best || score > best.score) {
      best = { id, score, dubbed: isDub, label };
    }
  }
  return best
    ? { youtubeId: best.id, dubbedPtBr: best.dubbed, languageLabel: best.label }
    : { youtubeId: '', dubbedPtBr: false, languageLabel: 'PT-BR / Trailer' };
}

function buildPosterSpecDeterministic(
  title: string,
  category: CinemaCategory,
  dubbedPtBr: boolean
): CinemaPosterSpec {
  const palettes: Array<[string, string, string, CinemaPosterMotif]> = [
    ['#0F172A', '#050507', '#00D18F', 'cyber'],
    ['#1A1025', '#060509', '#A855F7', 'cosmic'],
    ['#1C1214', '#060506', '#EF4444', 'crimson'],
    ['#101926', '#05070B', '#38BDF8', 'mecha'],
    ['#18181B', '#050507', '#F59E0B', 'noir'],
    ['#0D1F1A', '#050807', '#34D399', 'fantasy'],
  ];
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  const [primaryColor, secondaryColor, accentColor, defaultMotif] = palettes[hash % palettes.length];
  const motif = category === 'Anime' ? 'mecha' : category === 'Série' ? 'noir' : defaultMotif;
  return {
    primaryColor,
    secondaryColor,
    accentColor,
    motif,
    taglinePtBr: dubbedPtBr ? 'Disponível Dublado PT-BR' : 'Lançamento no Catálogo SYNQ',
    badgeLabelPtBr: dubbedPtBr ? 'Dublado PT-BR' : category,
  };
}

function buildJustWatchPosterUrl(posterPath?: string, profile = 's592'): string | undefined {
  if (!posterPath || typeof posterPath !== 'string') return undefined;
  const clean = posterPath.replace('{profile}', profile).replace('{format}', 'jpg');
  if (clean.startsWith('http')) return clean;
  if (clean.startsWith('/')) return `https://images.justwatch.com${clean}`;
  return undefined;
}

function normalizeJustWatchOffers(rawOffers?: JustWatchOffer[]): CinemaWatchOffer[] {
  if (!Array.isArray(rawOffers)) return [];
  const seen = new Set<string>();
  const priorityOrder: Record<string, number> = { FREE: 0, ADS: 1, FLATRATE: 2, RENT: 3, BUY: 4 };
  const sorted = [...rawOffers].sort(
    (a, b) =>
      (priorityOrder[String(a.monetizationType || 'FLATRATE')] ?? 5) -
      (priorityOrder[String(b.monetizationType || 'FLATRATE')] ?? 5)
  );
  const out: CinemaWatchOffer[] = [];
  for (const offer of sorted) {
    const provider = String(offer.package?.clearName || '').replace(/\s+with\s+Ads$/i, '').trim();
    const url = String(offer.standardWebURL || '').trim();
    if (!provider || !url || !url.startsWith('http')) continue;
    const key = provider.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const m = String(offer.monetizationType || '').toUpperCase();
    const type: CinemaWatchOffer['type'] =
      m === 'FREE' ? 'free' : m === 'ADS' ? 'ads' : m === 'RENT' || m === 'BUY' ? 'rent' : 'stream';
    out.push({ provider, type, url });
    if (out.length >= 4) break;
  }
  return out;
}

async function fetchJustWatchBrazilCatalog(options: {
  query?: string;
  category?: 'all' | CinemaCategory;
  cursor?: string;
  first?: number;
}): Promise<{
  items: CinemaCandidate[];
  totalCount: number;
  hasNextPage: boolean;
  endCursor?: string;
}> {
  try {
    const first = clamp(options.first ?? 24, 6, 40);
    const filter: Record<string, unknown> = {};
    if (options.query?.trim()) {
      filter.searchQuery = options.query.trim();
    }
    if (options.category === 'Filme') {
      filter.objectTypes = ['MOVIE'];
    } else if (options.category === 'Série') {
      filter.objectTypes = ['SHOW'];
    } else if (options.category === 'Anime') {
      filter.objectTypes = ['MOVIE', 'SHOW'];
      filter.genres = ['ani'];
    } else {
      filter.objectTypes = ['MOVIE', 'SHOW'];
    }

    const res = await fetch('https://apis.justwatch.com/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: `query GetBrazilCatalog($country: Country!, $language: Language!, $first: Int!, $after: String, $filter: TitleFilter) {
          popularTitles(country: $country, first: $first, after: $after, filter: $filter) {
            totalCount
            pageInfo { endCursor hasNextPage }
            edges {
              node {
                id
                objectType
                content(country: $country, language: $language) {
                  title
                  originalTitle
                  originalReleaseYear
                  shortDescription
                  posterUrl
                  backdrops { backdropUrl }
                  genres { shortName translation(language: $language) }
                  scoring { imdbScore }
                  clips(providers: [YOUTUBE]) { externalId name }
                }
                offers(country: $country, platform: WEB) {
                  monetizationType
                  standardWebURL
                  package { clearName }
                }
              }
            }
          }
        }`,
        variables: {
          country: 'BR',
          language: 'pt',
          first,
          after: options.cursor || null,
          filter,
        },
      }),
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) {
      return { items: [], totalCount: 0, hasNextPage: false };
    }
    const json = (await res.json()) as {
      data?: {
        popularTitles?: {
          totalCount?: number;
          pageInfo?: { endCursor?: string; hasNextPage?: boolean };
          edges?: JustWatchEdge[];
        };
      };
    };
    const pop = json.data?.popularTitles;
    const edges = pop?.edges ?? [];
    const items: CinemaCandidate[] = [];

    for (const edge of edges) {
      const node = edge.node;
      const content = node?.content;
      const title = String(content?.title || '').trim();
      if (!node?.id || !title) continue;

      const genreObjs = Array.isArray(content?.genres) ? content.genres : [];
      const isAnimation = genreObjs.some((g) => g.shortName === 'ani');
      const category: CinemaCategory =
        options.category === 'Anime'
          ? 'Anime'
          : isAnimation && node.objectType === 'SHOW'
            ? 'Anime'
            : node.objectType === 'SHOW'
              ? 'Série'
              : 'Filme';

      const bestClip = pickBestPtBrClip(content?.clips);
      const cover =
        buildJustWatchPosterUrl(content?.posterUrl, 's592') ||
        (bestClip.youtubeId ? `https://i.ytimg.com/vi/${bestClip.youtubeId}/hqdefault.jpg` : undefined);
      const backdrop =
        buildJustWatchPosterUrl(content?.backdrops?.[0]?.backdropUrl, 's1440') ||
        (bestClip.youtubeId ? `https://i.ytimg.com/vi/${bestClip.youtubeId}/maxresdefault.jpg` : cover);
      const watchOffers = normalizeJustWatchOffers(node.offers);
      const genreText =
        genreObjs
          .map((g) => g.translation || '')
          .filter(Boolean)
          .slice(0, 2)
          .join(' · ') || category;
      const rawImdb = Number(content?.scoring?.imdbScore || 0);
      const aiScore = rawImdb > 0 ? clamp(Math.round(rawImdb * 10), 65, 98) : 86;

      items.push({
        id: `jw-${node.id}`,
        title,
        originalTitle:
          content?.originalTitle && content.originalTitle !== title
            ? content.originalTitle
            : undefined,
        category,
        releaseYear: clamp(Number(content?.originalReleaseYear) || 2025, 1960, 2028),
        genre: genreText.slice(0, 46),
        synopsisPtBr:
          String(content?.shortDescription || '').trim().slice(0, 320) ||
          `${title} disponível no catálogo SYNQ Cinema em Português (BR).`,
        trailerYoutubeId: bestClip.youtubeId,
        coverImageUrl: cover,
        backdropUrl: backdrop,
        watchOffers: watchOffers.length > 0 ? watchOffers : undefined,
        dubbedPtBr: bestClip.dubbedPtBr,
        languageLabel: bestClip.languageLabel,
        aiScore,
        aiVerdictPtBr: bestClip.dubbedPtBr
          ? 'Trailer dublado em Português (BR) disponível para exibição.'
          : 'Título popular no Brasil · busca automática de trailer PT-BR ao abrir.',
        posterSpec: buildPosterSpecDeterministic(title, category, bestClip.dubbedPtBr),
        voterIds: [],
        votesCount: 0,
      });
    }

    // Validate extracted YouTube clip IDs via oEmbed so private OR unofficial reuploaders NEVER break trust
    await Promise.all(
      items.map(async (item) => {
        if (!item.trailerYoutubeId) return;
        const meta = await fetchYoutubeOembedMeta(item.trailerYoutubeId);
        if (!meta.ok || isUnofficialTrailerSource(meta.authorName, meta.title)) {
          item.trailerYoutubeId = '';
          item.dubbedPtBr = false;
        }
      })
    );

    return {
      items,
      totalCount: Number(pop?.totalCount || items.length),
      hasNextPage: Boolean(pop?.pageInfo?.hasNextPage),
      endCursor: pop?.pageInfo?.endCursor || undefined,
    };
  } catch {
    return { items: [], totalCount: 0, hasNextPage: false };
  }
}

async function fetchAnilistCatalogPage(options: {
  query?: string;
  page?: number;
  perPage?: number;
}): Promise<{ items: CinemaCandidate[]; totalCount: number; hasNextPage: boolean }> {
  try {
    const page = Math.max(1, options.page ?? 1);
    const perPage = clamp(options.perPage ?? 18, 6, 30);
    const search = options.query?.trim() || undefined;
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: `query ($page: Int, $perPage: Int, $search: String) {
          Page(page: $page, perPage: $perPage) {
            pageInfo { total hasNextPage }
            media(type: ANIME, sort: ${search ? 'SEARCH_MATCH' : 'POPULARITY_DESC'}, search: $search, isAdult: false) {
              id
              title { romaji english native }
              genres
              seasonYear
              averageScore
              coverImage { extraLarge large }
              bannerImage
              trailer { id site }
              description(asHtml: false)
            }
          }
        }`,
        variables: { page, perPage, ...(search ? { search } : {}) },
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { items: [], totalCount: 0, hasNextPage: false };
    const json = (await res.json()) as {
      data?: {
        Page?: {
          pageInfo?: { total?: number; hasNextPage?: boolean };
          media?: Array<{
            id?: number;
            title?: { romaji?: string; english?: string; native?: string };
            genres?: string[];
            seasonYear?: number;
            averageScore?: number;
            coverImage?: { extraLarge?: string; large?: string };
            bannerImage?: string;
            trailer?: { id?: string; site?: string };
            description?: string;
          }>;
        };
      };
    };
    const pageData = json.data?.Page;
    const list = pageData?.media ?? [];
    const items: CinemaCandidate[] = list
      .map((m): CinemaCandidate | null => {
        const title = (m.title?.english || m.title?.romaji || '').trim();
        if (!title || !m.id) return null;
        const ytId = m.trailer?.site === 'youtube' ? extractYoutubeIdFromAny(m.trailer.id) || '' : '';
        return {
          id: `al-${m.id}`,
          title,
          originalTitle: m.title?.native || m.title?.romaji || undefined,
          category: 'Anime',
          releaseYear: clamp(Number(m.seasonYear) || 2025, 1975, 2028),
          genre: (m.genres || []).slice(0, 2).join(' · ') || 'Anime',
          synopsisPtBr:
            String(m.description || '')
              .replace(/<[^>]+>/g, '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 300) || `Anime ${title} disponível no catálogo SYNQ Cinema.`,
          trailerYoutubeId: ytId,
          coverImageUrl: m.coverImage?.extraLarge || m.coverImage?.large || undefined,
          backdropUrl:
            m.bannerImage ||
            m.coverImage?.extraLarge ||
            m.coverImage?.large ||
            (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : undefined),
          dubbedPtBr: false,
          languageLabel: 'Anime · Buscar Dublado PT-BR',
          aiScore: clamp(Number(m.averageScore) || 85, 65, 98),
          aiVerdictPtBr: 'Anime popular no catálogo · busca automática de trailer dublado PT-BR ao abrir.',
          posterSpec: buildPosterSpecDeterministic(title, 'Anime', false),
          voterIds: [],
          votesCount: 0,
        };
      })
      .filter((x): x is CinemaCandidate => Boolean(x));

    return {
      items,
      totalCount: Number(pageData?.pageInfo?.total || items.length),
      hasNextPage: Boolean(pageData?.pageInfo?.hasNextPage),
    };
  } catch {
    return { items: [], totalCount: 0, hasNextPage: false };
  }
}

const imdbLookupCache = new Map<string, { imdbId: string | null; expiresAt: number }>();

export async function resolveImdbIdForTitle(
  title: string,
  category: CinemaCategory = 'Filme'
): Promise<string | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle || category === 'Ao Vivo') return null;
  const cacheKey = `${category}:${cleanTitle.toLowerCase()}`;
  const cached = imdbLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.imdbId;
  }
  const type = category === 'Filme' ? 'movie' : 'series';
  try {
    const res = await fetch(
      `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(cleanTitle)}.json`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) {
      imdbLookupCache.set(cacheKey, { imdbId: null, expiresAt: Date.now() + 10 * 60 * 1000 });
      return null;
    }
    const json = (await res.json()) as {
      metas?: Array<{ id?: string; imdb_id?: string; name?: string }>;
    };
    const normTarget = cleanTitle.toLowerCase();
    const hit =
      (json.metas ?? []).find((m) => String(m.name || '').trim().toLowerCase() === normTarget) ||
      (json.metas ?? [])[0];
    const candidateId = String(hit?.imdb_id || hit?.id || '').trim();
    const validId = /^tt\d{5,}$/i.test(candidateId) ? candidateId : null;
    imdbLookupCache.set(cacheKey, { imdbId: validId, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return validId;
  } catch {
    return null;
  }
}

const tmdbByImdbCache = new Map<string, { tmdbId: string | null; expiresAt: number }>();

export async function resolveTmdbIdForImdb(
  imdbId: string,
  category: CinemaCategory = 'Filme'
): Promise<string | null> {
  const cleanImdb = imdbId.trim();
  if (!/^tt\d{5,12}$/i.test(cleanImdb) || category === 'Ao Vivo') return null;
  const type = category === 'Filme' ? 'movie' : 'series';
  const cacheKey = `${type}:${cleanImdb}`;
  const cached = tmdbByImdbCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tmdbId;
  }
  try {
    const res = await fetch(
      `https://v3-cinemeta.strem.io/meta/${type}/${encodeURIComponent(cleanImdb)}.json`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) {
      tmdbByImdbCache.set(cacheKey, { tmdbId: null, expiresAt: Date.now() + 10 * 60 * 1000 });
      return null;
    }
    const json = (await res.json()) as {
      meta?: { moviedb_id?: string | number };
    };
    const rawTmdb = json.meta?.moviedb_id ? String(json.meta.moviedb_id).trim() : '';
    const validTmdb = /^\d{1,12}$/.test(rawTmdb) ? rawTmdb : null;
    tmdbByImdbCache.set(cacheKey, { tmdbId: validTmdb, expiresAt: Date.now() + 6 * 60 * 60 * 1000 });
    return validTmdb;
  } catch {
    return null;
  }
}

async function fetchCinemetaAddonCatalog(options: {
  query?: string;
  category?: 'all' | 'Filme' | 'Série';
  skip?: number;
}): Promise<CinemaCandidate[]> {
  try {
    const types: Array<'movie' | 'series'> =
      options.category === 'Série'
        ? ['series']
        : options.category === 'Filme'
          ? ['movie']
          : ['movie', 'series'];
    const skip = Math.max(0, options.skip ?? 0);
    const q = options.query?.trim();

    const settled = await Promise.allSettled(
      types.map(async (t) => {
        const url = q
          ? `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(q)}.json`
          : `https://v3-cinemeta.strem.io/catalog/${t}/top/skip=${skip}.json`;
        const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
        if (!res.ok) return [] as CinemaCandidate[];
        const json = (await res.json()) as {
          metas?: Array<{
            id?: string;
            imdb_id?: string;
            moviedb_id?: string | number;
            name?: string;
            year?: string | number;
            releaseInfo?: string;
            poster?: string;
            background?: string;
            genres?: string[];
            description?: string;
            imdbRating?: string;
          }>;
        };
        return (json.metas ?? []).slice(0, 24).map((m): CinemaCandidate | null => {
          const title = String(m.name || '').trim();
          const imdbId = String(m.imdb_id || m.id || '').trim();
          if (!title || !imdbId) return null;
          const validImdb = /^tt\d{5,}$/i.test(imdbId) ? imdbId : undefined;
          const rawTmdb = m.moviedb_id ? String(m.moviedb_id).trim() : '';
          const validTmdb = /^\d{1,12}$/.test(rawTmdb) ? rawTmdb : undefined;
          const cat: CinemaCategory = t === 'series' ? 'Série' : 'Filme';
          const yearRaw = String(m.year || m.releaseInfo || '').match(/\d{4}/)?.[0];
          const scoreRaw = Number(m.imdbRating || 0);
          return {
            id: `cm-${imdbId}`,
            title,
            imdbId: validImdb,
            tmdbId: validTmdb,
            category: cat,
            releaseYear: clamp(Number(yearRaw) || 2024, 1960, 2028),
            genre: (m.genres || []).slice(0, 2).join(' · ') || cat,
            synopsisPtBr:
              String(m.description || '').trim().slice(0, 300) ||
              `${title} disponível no catálogo Cinemeta / SYNQ Cinema.`,
            trailerYoutubeId: '',
            isFullStream: Boolean(validImdb),
            coverImageUrl: m.poster || `https://images.metahub.space/poster/medium/${imdbId}/img`,
            backdropUrl:
              m.background || `https://images.metahub.space/background/medium/${imdbId}/img`,
            dubbedPtBr: false,
            languageLabel: validImdb ? 'Addon HD · PT-BR / EN' : 'PT-BR / EN (Addon)',
            aiScore: scoreRaw > 0 ? clamp(Math.round(scoreRaw * 10), 68, 98) : 85,
            aiVerdictPtBr: 'Player HD integrado via Addon SYNQ · Sem necessidade de login.',
            posterSpec: buildPosterSpecDeterministic(title, cat, false),
            voterIds: [],
            votesCount: 0,
          };
        }).filter((x): x is CinemaCandidate => Boolean(x));
      })
    );

    const out: CinemaCandidate[] = [];
    for (const s of settled) {
      if (s.status === 'fulfilled') out.push(...s.value);
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchFreeNoLoginAddonCatalog(query?: string): Promise<CinemaCandidate[]> {
  const out: CinemaCandidate[] = [];
  const q = (query || '').trim();

  // Source A: Verified Embeddable PT-BR Full Movies & Animes (no login required)
  const ytQueries = q
    ? [`${q} completo dublado pt br`, `${q} full movie official`]
    : ['filme completo dublado pt br oficial netmovies', 'anime completo dublado pt br episodio 1'];

  await Promise.allSettled(
    ytQueries.map(async (searchQ, qIdx) => {
      try {
        const res = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(
            `${searchQ} -react -review -resumo -trailer -teaser`
          )}&hl=pt&gl=BR`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
              'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
            },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (!res.ok) return;
        const html = await res.text();
        const ids = [...new Set([...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)].map((m) => m[1]))].slice(0, 12);
        const verified = await Promise.all(
          ids.map(async (id) => {
            try {
              const oRes = await fetch(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`,
                { signal: AbortSignal.timeout(2200) }
              );
              if (!oRes.ok) return null;
              const oJson = (await oRes.json()) as { title?: string };
              return { id, title: String(oJson.title || '').trim() };
            } catch {
              return null;
            }
          })
        );
        for (const v of verified) {
          if (!v || !v.title) continue;
          if (/\b(trailer|teaser|react|review|resumo|short)\b/i.test(v.title)) continue;
          const isAnime = qIdx === 1 || /\b(anime|epis[oó]dio|ep\s*1)\b/i.test(v.title);
          const category: CinemaCategory = isAnime ? 'Anime' : 'Filme';
          const dubbed = /\b(dublado|pt-br|portugu[eê]s|hd)\b/i.test(v.title) || qIdx === 0;
          out.push({
            id: `free-yt-${v.id}`,
            title: cleanTrailerTitle(v.title) || v.title.slice(0, 64),
            category,
            releaseYear: 2024,
            genre: isAnime ? 'Anime Completo Grátis' : 'Filme Completo Grátis',
            synopsisPtBr: 'Reprodução gratuita e pública diretamente no SYNQ Cinema, sem necessidade de login externo.',
            trailerYoutubeId: v.id,
            isFullStream: true,
            coverImageUrl: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
            backdropUrl: `https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg`,
            dubbedPtBr: dubbed,
            languageLabel: dubbed ? 'Completo Dublado PT-BR' : 'Completo Grátis',
            aiScore: 89,
            aiVerdictPtBr: 'Exibição completa gratuita sem login via Addon SYNQ.',
            posterSpec: buildPosterSpecDeterministic(v.title, category, dubbed),
            voterIds: [],
            votesCount: 0,
          });
          if (out.length >= 16) break;
        }
      } catch {
        // ignore search error
      }
    })
  );

  // Source B: Open Safe Archive.org Direct MP4 Cinema (Blender Open Movies & Classic Animation)
  if (!q) {
    const openDirectStreams: CinemaCandidate[] = [
      {
        id: 'arch-sintel-2010',
        title: 'Sintel',
        category: 'Filme',
        releaseYear: 2010,
        genre: 'Fantasia · Animação',
        synopsisPtBr: 'Uma jovem guerreira percorre terras perigosas em busca de um dragão bebê que criou como amigo.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/Sintel/sintel-2048-stereo.mp4',
        isFullStream: true,
        coverImageUrl: 'https://archive.org/services/img/Sintel',
        backdropUrl: 'https://archive.org/services/img/Sintel',
        dubbedPtBr: false,
        languageLabel: 'MP4 Direto · Sem Login',
        aiScore: 91,
        aiVerdictPtBr: 'Animação em alta definição com reprodução MP4 direta sem login.',
        posterSpec: buildPosterSpecDeterministic('Sintel', 'Filme', false),
        voterIds: [],
        votesCount: 0,
      },
      {
        id: 'arch-tears-of-steel',
        title: 'Tears of Steel',
        category: 'Filme',
        releaseYear: 2012,
        genre: 'Ficção Científica · Ação',
        synopsisPtBr: 'Em uma Amsterdã futurista, um grupo de cientistas e guerreiros tenta impedir uma revolta robótica.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/TearsOfSteel_2012/tears_of_steel_1080p.mp4',
        isFullStream: true,
        coverImageUrl: 'https://archive.org/services/img/TearsOfSteel_2012',
        backdropUrl: 'https://archive.org/services/img/TearsOfSteel_2012',
        dubbedPtBr: false,
        languageLabel: 'MP4 1080p · Sem Login',
        aiScore: 88,
        aiVerdictPtBr: 'Ficção científica em 1080p com reprodução direta MP4 no SYNQ.',
        posterSpec: buildPosterSpecDeterministic('Tears of Steel', 'Filme', false),
        voterIds: [],
        votesCount: 0,
      },
      {
        id: 'arch-elephants-dream',
        title: 'Elephants Dream',
        category: 'Filme',
        releaseYear: 2006,
        genre: 'Sci-Fi · Animação',
        synopsisPtBr: 'Dois exploradores viajam pelo interior surreal de uma máquina viva gigantesca.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/ElephantsDream/ed_1024.mp4',
        isFullStream: true,
        coverImageUrl: 'https://archive.org/services/img/ElephantsDream',
        backdropUrl: 'https://archive.org/services/img/ElephantsDream',
        dubbedPtBr: false,
        languageLabel: 'MP4 Direto · Sem Login',
        aiScore: 85,
        aiVerdictPtBr: 'Clássico aberto em MP4 direto sem login nem anúncios.',
        posterSpec: buildPosterSpecDeterministic('Elephants Dream', 'Filme', false),
        voterIds: [],
        votesCount: 0,
      },
    ];
    out.push(...openDirectStreams);
  }

  return out;
}

async function fetchCinemetaOfficialTrailer(
  imdbId: string | null | undefined,
  category: CinemaCategory = 'Filme'
): Promise<string | null> {
  if (!imdbId || !/^tt\d{5,}$/i.test(imdbId) || category === 'Ao Vivo') return null;
  const type = category === 'Filme' ? 'movie' : 'series';
  try {
    const res = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${imdbId}.json`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      meta?: {
        trailers?: Array<{ source?: string; type?: string }>;
        trailer?: string;
      };
    };
    const rawList = [
      ...(json.meta?.trailers ?? []).map((t) => t.source),
      json.meta?.trailer,
    ];
    for (const rawId of rawList) {
      const ytId = extractYoutubeIdFromAny(rawId);
      if (!ytId) continue;
      const meta = await fetchYoutubeOembedMeta(ytId);
      if (meta.ok && !isUnofficialTrailerSource(meta.authorName, meta.title)) {
        return ytId;
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveYoutubeTrailerLive(
  query: string,
  preferDubbedPtBr = true,
  mode: 'trailer' | 'full' = 'trailer',
  opts?: { originalTitle?: string; category?: CinemaCategory; imdbId?: string | null }
): Promise<{ youtubeId: string | null; dubbedPtBr: boolean; languageLabel?: string }> {
  const category = opts?.category || 'Filme';
  const origQuery = (opts?.originalTitle || '').trim() || query;
  const cleanFilter = '-react -review -analise -explicado -resumo -gameplay -shorts -concept -fan';

  const queries: Array<{
    q: string;
    langTag: 'ptbr_dub' | 'ptbr_leg' | 'orig_en' | 'orig_jp' | 'full';
  }> =
    mode === 'full'
      ? [
          { q: `${query} completo dublado pt br ${cleanFilter} -trailer -teaser`, langTag: 'full' },
          { q: `${query} filme completo dublado ${cleanFilter} -trailer`, langTag: 'full' },
          { q: `${origQuery} full movie official ${cleanFilter} -trailer`, langTag: 'full' },
        ]
      : preferDubbedPtBr
        ? [
            { q: `${query} trailer oficial dublado ${cleanFilter}`, langTag: 'ptbr_dub' },
            { q: `${query} trailer oficial legendado ${cleanFilter}`, langTag: 'ptbr_leg' },
            category === 'Anime'
              ? { q: `${origQuery} official trailer PV ${cleanFilter}`, langTag: 'orig_jp' }
              : { q: `${origQuery} official trailer ${cleanFilter}`, langTag: 'orig_en' },
          ]
        : [
            category === 'Anime'
              ? { q: `${origQuery} official trailer PV ${cleanFilter}`, langTag: 'orig_jp' }
              : { q: `${origQuery} official trailer ${cleanFilter}`, langTag: 'orig_en' },
          ];

  for (let i = 0; i < queries.length; i += 1) {
    const entry = queries[i];

    // Before doing unverified English/JP HTML scraping, check Cinemeta's official IMDb studio trailer!
    if (
      mode === 'trailer' &&
      (entry.langTag === 'orig_en' || entry.langTag === 'orig_jp') &&
      opts?.imdbId
    ) {
      const officialFromImdb = await fetchCinemetaOfficialTrailer(opts.imdbId, category);
      if (officialFromImdb) {
        return {
          youtubeId: officialFromImdb,
          dubbedPtBr: false,
          languageLabel:
            category === 'Anime' ? 'Original Japonês c/ Legenda' : 'Original (EN) c/ Legenda',
        };
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const isPtQuery = entry.langTag === 'ptbr_dub' || entry.langTag === 'ptbr_leg' || entry.langTag === 'full';
      const res = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(entry.q)}${
          isPtQuery ? '&hl=pt&gl=BR' : '&hl=en&gl=US'
        }`,
        {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': isPtQuery ? 'pt-BR,pt;q=0.9,en;q=0.8' : 'en-US,en;q=0.9,ja;q=0.8',
          },
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;
      const html = await res.text();
      const matches = [...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)];
      const seenIds = new Set<string>();
      const rawIds: string[] = [];
      for (const m of matches) {
        const id = m[1];
        if (!id || seenIds.has(id)) continue;
        seenIds.add(id);
        rawIds.push(id);
        if (rawIds.length >= 10) break;
      }

      if (rawIds.length > 0) {
        const checks = await Promise.all(
          rawIds.map(async (id) => {
            const meta = await fetchYoutubeOembedMeta(id);
            if (!meta.ok) return null;
            const channelScore = scoreOfficialTrailerMeta(
              meta.authorName,
              meta.title,
              category,
              mode,
              query,
              opts?.originalTitle
            );
            return {
              id,
              title: meta.title || '',
              authorName: meta.authorName || '',
              score: channelScore,
            };
          })
        );

        const validScored = checks
          .filter((c): c is NonNullable<typeof c> => Boolean(c && c.score > 0))
          .sort((a, b) => b.score - a.score);

        // Enforce strict official-channel gate for trailers (no fake/reupload channels!)
        const minAcceptScore = mode === 'trailer' ? 80 : 0;
        const best = validScored.find((c) => c.score >= minAcceptScore);
        if (best) {
          const hasDubWord = /\b(dublado|áudio\s*pt|pt-br|versão\s*brasileira)\b/i.test(
            `${best.title} ${best.authorName}`
          );
          const isDub = entry.langTag === 'ptbr_dub' && (hasDubWord || OFFICIAL_PTBR_CHANNEL_RE.test(best.authorName));
          const label =
            mode === 'full'
              ? isDub
                ? 'Completo Dublado PT-BR'
                : 'Completo Grátis'
              : entry.langTag === 'ptbr_dub' || entry.langTag === 'ptbr_leg'
                ? isDub
                  ? 'Original Dublado PT-BR'
                  : 'Original Legendado PT-BR'
                : category === 'Anime'
                  ? 'Original Japonês c/ Legenda'
                  : 'Original (EN) c/ Legenda';
          return { youtubeId: best.id, dubbedPtBr: isDub, languageLabel: label };
        }
      }
    } catch {
      // try next official language tier
    }
  }

  // Final safety check on IMDb official trailer even if PT-BR searches found nothing
  if (mode === 'trailer' && opts?.imdbId) {
    const officialFromImdb = await fetchCinemetaOfficialTrailer(opts.imdbId, category);
    if (officialFromImdb) {
      return {
        youtubeId: officialFromImdb,
        dubbedPtBr: false,
        languageLabel:
          category === 'Anime' ? 'Original Japonês c/ Legenda' : 'Original (EN) c/ Legenda',
      };
    }
  }

  return { youtubeId: null, dubbedPtBr: false };
}

function getGeminiStatus(err: unknown): number {
  const errObj = err as { status?: number; code?: number; message?: string };
  if (typeof errObj?.status === 'number' && errObj.status >= 400) return errObj.status;
  if (typeof errObj?.code === 'number' && errObj.code >= 400) return errObj.code;
  const msg = String(errObj?.message || '');
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('400') || msg.includes('403')) return 400;
  return 502;
}

async function generateCinemaWithRetry(
  ai: GoogleGenAI,
  buildParams: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const models = ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-2.5-flash'];
  let lastErr: unknown;
  for (let i = 0; i < models.length; i += 1) {
    try {
      return await ai.models.generateContent(buildParams(models[i]));
    } catch (err) {
      lastErr = err;
      const status = getGeminiStatus(err);
      const retryable = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
      if (!retryable || i === models.length - 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 650 * (i + 1)));
    }
  }
  throw lastErr;
}

function formatCinemaGeminiError(err: unknown): { status: number; error: string } {
  const status = getGeminiStatus(err);
  if (status === 503) {
    return {
      status: 503,
      error: 'A IA Gemini gratuita está com alta demanda temporária (503). Tente novamente em instantes.',
    };
  }
  if (status === 429) {
    return {
      status: 429,
      error: 'Limite temporário da IA gratuita atingido (429). Aguarde alguns segundos e tente atualizar.',
    };
  }
  const msg = String((err as { message?: string })?.message || '').trim();
  return {
    status,
    error: msg || 'Não foi possível consultar a IA do SYNQ Cinema agora.',
  };
}

export function buildEmptyCinemaState(): CinemaState {
  const now = Date.now();
  return {
    roundNumber: 1,
    roundStartedAt: now,
    roundEndsAt: now + CINEMA_ROUND_MS,
    curating: false,
    lastCuratedAt: 0,
    aiCuratorNotePtBr: '',
    nowScreening: null,
    screeningStartedAt: 0,
    watchPartyRoomId: CINEMA_WATCH_PARTY_ROOM_ID,
    candidates: [],
    history: [],
  };
}

export function buildWatchPartySyncFromScreening(screening: CinemaCandidate | null) {
  if (!screening) return null;
  return {
    roomId: CINEMA_WATCH_PARTY_ROOM_ID,
    title: `SYNQ Cinema · ${screening.title}`,
    videoUrl: `https://www.youtube.com/watch?v=${screening.trailerYoutubeId}`,
    playing: true,
    currentTime: 0,
    roomShutdown: false,
    updatedAt: Date.now(),
  };
}

export function pickRoundWinner(state: CinemaState): CinemaCandidate | null {
  if (!state.candidates.length) return state.nowScreening;
  const sorted = [...state.candidates].sort((a, b) => {
    if (b.votesCount !== a.votesCount) return b.votesCount - a.votesCount;
    // Slight preference to rotate screening title on a 0-0 tie
    if (state.nowScreening) {
      if (a.id === state.nowScreening.id && b.id !== state.nowScreening.id) return 1;
      if (b.id === state.nowScreening.id && a.id !== state.nowScreening.id) return -1;
    }
    return b.aiScore - a.aiScore;
  });
  return sorted[0] ?? null;
}

export function advanceCinemaRoundInState(state: CinemaState): {
  nextState: CinemaState;
  changedScreening: boolean;
} {
  const now = Date.now();
  if (!state.candidates.length) {
    return {
      nextState: {
        ...state,
        roundStartedAt: now,
        roundEndsAt: now + CINEMA_ROUND_MS,
      },
      changedScreening: false,
    };
  }

  const winner = pickRoundWinner(state);
  const previousScreeningId = state.nowScreening?.id;
  const resetCandidates = state.candidates.map((c) => ({
    ...c,
    voterIds: [] as string[],
    votesCount: 0,
  }));

  const historyEntry: CinemaHistoryEntry | null = winner
    ? {
        roundNumber: state.roundNumber,
        winnerId: winner.id,
        winnerTitle: winner.title,
        category: winner.category,
        trailerYoutubeId: winner.trailerYoutubeId,
        endedAt: now,
        votes: winner.votesCount,
      }
    : null;

  const nextState: CinemaState = {
    ...state,
    roundNumber: state.roundNumber + 1,
    roundStartedAt: now,
    roundEndsAt: now + CINEMA_ROUND_MS,
    nowScreening: winner ? { ...winner } : state.nowScreening,
    screeningStartedAt: winner ? now : state.screeningStartedAt,
    candidates: resetCandidates,
    history: historyEntry ? [historyEntry, ...state.history].slice(0, 12) : state.history,
  };

  return {
    nextState,
    changedScreening: Boolean(winner && winner.id !== previousScreeningId) || Boolean(winner),
  };
}

export function applyVoteToCinemaState(
  state: CinemaState,
  candidateId: string,
  userId: string
): CinemaState {
  const cleanUser = userId.trim();
  if (!cleanUser) return state;

  const target = state.candidates.find((c) => c.id === candidateId);
  if (!target) return state;

  const alreadyVotedTarget = target.voterIds.includes(cleanUser);
  const nextCandidates = state.candidates.map((cand) => {
    const filtered = cand.voterIds.filter((id) => id !== cleanUser);
    if (cand.id === candidateId && !alreadyVotedTarget) {
      const voterIds = [...filtered, cleanUser];
      return { ...cand, voterIds, votesCount: voterIds.length };
    }
    return { ...cand, voterIds: filtered, votesCount: filtered.length };
  });

  return {
    ...state,
    candidates: nextCandidates,
  };
}

export function tickCinemaStateSync(state: CinemaState): {
  state: CinemaState;
  advanced: boolean;
} {
  if (!state.candidates.length) {
    return { state, advanced: false };
  }
  if (Date.now() >= state.roundEndsAt) {
    const { nextState, changedScreening } = advanceCinemaRoundInState(state);
    return { state: nextState, advanced: changedScreening || true };
  }
  return { state, advanced: false };
}

interface LiveChannelQueryGroup {
  group: string;
  query: string;
  genre: string;
  motif: CinemaPosterMotif;
}

const LIVE_TV_QUERY_GROUPS: LiveChannelQueryGroup[] = [
  {
    group: 'Desenhos Infantis',
    query: 'desenho animado infantil dublado pt br ao vivo 24h',
    genre: 'Desenhos Infantis · 24h',
    motif: 'fantasy',
  },
  {
    group: 'Animes 24h',
    query: 'anime dublado pt br ao vivo 24 horas',
    genre: 'Animes 24h · PT-BR',
    motif: 'mecha',
  },
  {
    group: 'Filmes ao Vivo',
    query: 'filme completo dublado pt br ao vivo 24h',
    genre: 'Filmes 24h · PT-BR',
    motif: 'crimson',
  },
  {
    group: 'Música & Lo-Fi',
    query: 'lofi hip hop radio beats relax ao vivo',
    genre: 'Música 24h · Radio',
    motif: 'cyber',
  },
  {
    group: 'Notícias ao Vivo',
    query: 'noticias brasil ao vivo agora',
    genre: 'Jornalismo 24h · BR',
    motif: 'noir',
  },
];

let liveTvCache: { key: string; items: CinemaCandidate[]; expiresAt: number } | null = null;

async function fetchLiveTvChannelsCatalog(query?: string): Promise<CinemaCandidate[]> {
  const cleanQ = (query || '').trim();
  if (!cleanQ && liveTvCache && liveTvCache.expiresAt > Date.now()) {
    return liveTvCache.items;
  }

  const groupsToFetch = cleanQ
    ? [{ group: 'Canal ao Vivo', query: `${cleanQ} ao vivo pt br`, genre: 'Ao Vivo · PT-BR', motif: 'cyber' as CinemaPosterMotif }]
    : LIVE_TV_QUERY_GROUPS;

  const out: CinemaCandidate[] = [];
  const seenYt = new Set<string>();

  await Promise.allSettled(
    groupsToFetch.map(async (grp) => {
      try {
        const res = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(grp.query)}&sp=EgJAAQ%3D%3D&hl=pt&gl=BR`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
              'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
            },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (!res.ok) return;
        const html = await res.text();
        const ids = [...new Set([...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)].map((m) => m[1]))].slice(0, 6);
        const verified = await Promise.all(
          ids.map(async (id) => {
            if (seenYt.has(id)) return null;
            try {
              const oRes = await fetch(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`,
                { signal: AbortSignal.timeout(2200) }
              );
              if (!oRes.ok) return null;
              const oJson = (await oRes.json()) as { title?: string; author_name?: string };
              return {
                id,
                title: String(oJson.title || '').trim(),
                author: String(oJson.author_name || '').trim(),
              };
            } catch {
              return null;
            }
          })
        );

        let addedInGroup = 0;
        for (const item of verified) {
          if (!item || !item.title || seenYt.has(item.id)) continue;
          seenYt.add(item.id);
          addedInGroup += 1;
          out.push({
            id: `live-yt-${item.id}`,
            title: item.title.replace(/\s*\|\s*AO VIVO.*$/i, '').slice(0, 70),
            category: 'Ao Vivo',
            releaseYear: new Date().getFullYear(),
            genre: grp.genre,
            synopsisPtBr: `Transmissão ao vivo (${grp.group})${item.author ? ` · Canal: ${item.author}` : ''}. Reprodução direta dentro do app SYNQ sem login.`,
            trailerYoutubeId: item.id,
            isFullStream: true,
            isLiveChannel: true,
            liveChannelGroup: grp.group,
            coverImageUrl: `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
            backdropUrl: `https://i.ytimg.com/vi/${item.id}/maxresdefault.jpg`,
            dubbedPtBr: true,
            languageLabel: `AO VIVO · ${grp.group}`,
            aiScore: 93,
            aiVerdictPtBr: `Canal ${grp.group} transmitindo ao vivo no SYNQ TV.`,
            posterSpec: {
              primaryColor: '#0A0F1F',
              secondaryColor: '#050507',
              accentColor: '#EF4444',
              motif: grp.motif,
              taglinePtBr: 'NO AR 24H · AO VIVO',
              badgeLabelPtBr: 'AO VIVO',
            },
            voterIds: [],
            votesCount: 0,
          });
          if (addedInGroup >= 3) break;
        }
      } catch {
        // ignore isolated channel group timeout
      }
    })
  );

  // Guaranteed open public-domain MP4 fallback channels if YouTube live search is throttled
  const archiveFallbackChannels: CinemaCandidate[] = [
    {
      id: 'live-pub-cartoons',
      title: 'Canal Retrô Desenhos Clássicos 24h (PT-BR / Open)',
      category: 'Ao Vivo',
      releaseYear: 2026,
      genre: 'Desenhos Infantis · Clássicos',
      synopsisPtBr: 'Maratona gratuita de desenhos animados clássicos de domínio público sem necessidade de login.',
      trailerYoutubeId: '',
      directVideoUrl: 'https://archive.org/download/Popeye_for_President/Popeye_for_President_512kb.mp4',
      isFullStream: true,
      isLiveChannel: true,
      liveChannelGroup: 'Desenhos Infantis',
      coverImageUrl: 'https://archive.org/services/img/Popeye_for_President',
      backdropUrl: 'https://archive.org/services/img/Popeye_for_President',
      dubbedPtBr: false,
      languageLabel: 'AO VIVO · Desenhos Infantis',
      aiScore: 90,
      aiVerdictPtBr: 'Canal infantil aberto em streaming direto MP4 sem login.',
      posterSpec: {
        primaryColor: '#1E1B4B',
        secondaryColor: '#050507',
        accentColor: '#38BDF8',
        motif: 'fantasy',
        taglinePtBr: 'DESENHOS CLÁSSICOS NO AR',
        badgeLabelPtBr: 'INFANTIL 24H',
      },
      voterIds: [],
      votesCount: 0,
    },
    {
      id: 'live-pub-scifi',
      title: 'SYNQ Cine Sci-Fi & Terror Clássico (Streaming Direto)',
      category: 'Ao Vivo',
      releaseYear: 2026,
      genre: 'Filmes ao Vivo · Domínio Público',
      synopsisPtBr: 'Sessão contínua gratuita de filmes cult completos direto no player nativo SYNQ.',
      trailerYoutubeId: '',
      directVideoUrl: 'https://archive.org/download/night_of_the_living_dead/night_of_the_living_dead_512kb.mp4',
      isFullStream: true,
      isLiveChannel: true,
      liveChannelGroup: 'Filmes ao Vivo',
      coverImageUrl: 'https://archive.org/services/img/night_of_the_living_dead',
      backdropUrl: 'https://archive.org/services/img/night_of_the_living_dead',
      dubbedPtBr: false,
      languageLabel: 'AO VIVO · Filmes',
      aiScore: 89,
      aiVerdictPtBr: 'Sessão contínua de filmes sem anúncios invasivos.',
      posterSpec: {
        primaryColor: '#2A0810',
        secondaryColor: '#050507',
        accentColor: '#F43F5E',
        motif: 'crimson',
        taglinePtBr: 'CINE CULT AO VIVO',
        badgeLabelPtBr: 'FILMES 24H',
      },
      voterIds: [],
      votesCount: 0,
    },
  ];

  const finalChannels = out.length > 0 ? [...out, ...archiveFallbackChannels] : archiveFallbackChannels;
  if (!cleanQ && finalChannels.length > 0) {
    liveTvCache = { key: 'default', items: finalChannels, expiresAt: Date.now() + 8 * 60 * 1000 };
  }
  return finalChannels;
}

async function buildDeterministicCurationCandidates(
  combinedSeeds: LiveCinemaSeed[],
  previousVotesByTitle: Map<string, string[]>
): Promise<CinemaCandidate[]> {
  const chosenSeeds: LiveCinemaSeed[] = [];
  const usedTitles = new Set<string>();
  const categoriesNeeded: Array<{ cat: 'Filme' | 'Série' | 'Anime'; limit: number }> = [
    { cat: 'Filme', limit: 3 },
    { cat: 'Série', limit: 3 },
    { cat: 'Anime', limit: 3 },
  ];

  for (const need of categoriesNeeded) {
    let count = 0;
    for (const s of combinedSeeds) {
      if (s.suggestedCategory !== need.cat) continue;
      const key = s.title.toLowerCase();
      if (usedTitles.has(key)) continue;
      usedTitles.add(key);
      chosenSeeds.push(s);
      count += 1;
      if (count >= need.limit) break;
    }
  }

  for (const s of combinedSeeds) {
    if (chosenSeeds.length >= 9) break;
    const key = s.title.toLowerCase();
    if (usedTitles.has(key)) continue;
    usedTitles.add(key);
    chosenSeeds.push(s);
  }

  const out = await Promise.all(
    chosenSeeds.slice(0, 9).map(async (seed, idx): Promise<CinemaCandidate | null> => {
      const cat: CinemaCategory =
        seed.suggestedCategory === 'Anime' || seed.suggestedCategory === 'Série'
          ? seed.suggestedCategory
          : 'Filme';
      let ytId = extractYoutubeIdFromAny(seed.trailerYoutubeId) || '';
      if (ytId) {
        const meta = await fetchYoutubeOembedMeta(ytId);
        if (!meta.ok || isUnofficialTrailerSource(meta.authorName, meta.title)) {
          ytId = '';
        }
      }
      const imdbId = await resolveImdbIdForTitle(seed.originalTitle || seed.title, cat).catch(() => null);
      if (!ytId) {
        const res = await resolveYoutubeTrailerLive(seed.title, true, 'trailer', {
          originalTitle: seed.originalTitle,
          category: cat,
          imdbId,
        });
        ytId = res.youtubeId || '';
      }
      if (!ytId && !imdbId) return null;
      const dubbedPtBr = Boolean(seed.source.includes('Dublado'));
      const voterIds = previousVotesByTitle.get(seed.title.toLowerCase()) ?? [];
      return {
        id: slugifyId(seed.title, cat, idx),
        title: seed.title,
        originalTitle: seed.originalTitle,
        imdbId: imdbId || undefined,
        category: cat,
        releaseYear: clamp(Number(seed.year) || 2025, 2000, 2028),
        genre: String(seed.genres || cat).slice(0, 44),
        synopsisPtBr:
          String(seed.synopsis || '').slice(0, 320) ||
          `${seed.title} selecionado automaticamente pela curadoria SYNQ Cinema.`,
        trailerYoutubeId: ytId,
        isFullStream: Boolean(imdbId),
        coverImageUrl:
          (seed.coverImageUrl && !seed.coverImageUrl.includes('ytimg.com') ? seed.coverImageUrl : undefined) ||
          (imdbId
            ? `https://images.metahub.space/poster/medium/${imdbId}/img`
            : ytId
              ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
              : seed.coverImageUrl),
        backdropUrl:
          (seed.backdropUrl && !seed.backdropUrl.includes('ytimg.com') ? seed.backdropUrl : undefined) ||
          (imdbId
            ? `https://images.metahub.space/background/medium/${imdbId}/img`
            : ytId
              ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
              : seed.coverImageUrl),
        watchOffers: seed.watchOffers,
        dubbedPtBr,
        languageLabel: dubbedPtBr ? 'Dublado PT-BR' : 'Oficial PT-BR',
        aiScore: clamp(94 - idx, 82, 97),
        aiVerdictPtBr: dubbedPtBr
          ? 'Curadoria IA gratuita · Destaque com áudio/trailer PT-BR e player HD.'
          : 'Curadoria IA gratuita · Lançamento popular selecionado automaticamente.',
        posterSpec: buildPosterSpecDeterministic(seed.title, cat, dubbedPtBr),
        voterIds,
        votesCount: voterIds.length,
      };
    })
  );

  return out.filter((c): c is CinemaCandidate => Boolean(c));
}

export async function runAutonomousCinemaCuration(
  existingState?: CinemaState | null,
  forceRefresh = false
): Promise<{ state?: CinemaState; error?: string; status?: number }> {
  if (inFlightCuration) {
    return inFlightCuration;
  }

  const baseState = existingState ?? buildEmptyCinemaState();
  if (
    !forceRefresh &&
    baseState.candidates.length >= 6 &&
    Date.now() - baseState.lastCuratedAt < 5 * 60 * 1000
  ) {
    return { state: baseState, status: 200 };
  }

  const runPromise = (async (): Promise<{ state?: CinemaState; error?: string; status?: number }> => {
    try {
      // Step 1: Parallel live feeds (JustWatch Brazil PT-BR Dubbed + Official Studio YouTube RSS + AniList Anime Trending + Cinemeta)
      const [jwSeeds, anilistSeeds, youtubeSeeds] = await Promise.all([
        fetchJustWatchBrazilCatalog({ category: 'all', first: 14 }),
        fetchAnilistTrendingAnimes(),
        fetchYoutubeOfficialChannelFeeds(),
      ]);

      const jwAsSeeds: LiveCinemaSeed[] = jwSeeds.items
        .filter((it) => Boolean(it.trailerYoutubeId))
        .map((it) => ({
          title: it.title,
          originalTitle: it.originalTitle,
          suggestedCategory: it.category,
          year: it.releaseYear,
          genres: it.genre,
          synopsis: it.synopsisPtBr,
          trailerYoutubeId: it.trailerYoutubeId,
          coverImageUrl: it.coverImageUrl,
          backdropUrl: it.backdropUrl,
          watchOffers: it.watchOffers,
          source: it.dubbedPtBr ? 'JustWatch BR (Dublado PT-BR)' : 'JustWatch BR',
        }));

      let combinedSeeds = [...jwAsSeeds, ...youtubeSeeds, ...anilistSeeds];
      if (combinedSeeds.length < 4) {
        const cmFallback = await fetchCinemetaAddonCatalog({ category: 'all', skip: 0 });
        const cmSeeds: LiveCinemaSeed[] = cmFallback.slice(0, 9).map((c) => ({
          title: c.title,
          suggestedCategory: c.category,
          year: c.releaseYear,
          genres: c.genre,
          synopsis: c.synopsisPtBr,
          trailerYoutubeId: c.trailerYoutubeId,
          coverImageUrl: c.coverImageUrl,
          backdropUrl: c.backdropUrl,
          source: 'Cinemeta Addon',
        }));
        combinedSeeds = [...combinedSeeds, ...cmSeeds];
      }

      const seedByYoutubeId = new Map<string, LiveCinemaSeed>();
      for (const s of combinedSeeds) {
        if (s.trailerYoutubeId && !seedByYoutubeId.has(s.trailerYoutubeId)) {
          seedByYoutubeId.set(s.trailerYoutubeId, s);
        }
      }

      const previousVotesByTitle = new Map(
        baseState.candidates.map((c) => [c.title.toLowerCase(), c.voterIds])
      );

      let candidates: CinemaCandidate[] = [];
      let aiCuratorNotePtBr = '';

      // Step 2: Try free Gemini structured curation when key is configured; otherwise fall back silently without error!
      const { ai } = createGeminiCinemaClient();
      if (ai && combinedSeeds.length > 0) {
        try {
          const compactSeeds = combinedSeeds.slice(0, 24).map((s) => ({
            title: s.title,
            originalTitle: s.originalTitle,
            suggestedCategory: s.suggestedCategory,
            year: s.year,
            genres: s.genres,
            trailerYoutubeId: s.trailerYoutubeId,
            coverImageUrl: s.coverImageUrl,
            source: s.source,
            synopsis: s.synopsis.slice(0, 160),
          }));

          const structuredPrompt = `Você é o Curador e Diretor de Arte do SYNQ Cinema (Brasil).
Monte a programação oficial da próxima rodada de votação com EXATAMENTE 9 lançamentos reais recentes/populares com preferência por títulos e trailers DUBLADOS EM PT-BR:
- 3 com category="Filme"
- 3 com category="Série"
- 3 com category="Anime"

Base ao vivo de trailers e estreias capturados agora (${compactSeeds.length} itens reais, priorizando JustWatch Brasil Dublado PT-BR + AniList + Estúdios):
${JSON.stringify(compactSeeds)}

Regras obrigatórias:
1. Priorize selecionar os títulos da base acima marcados com "Dublado PT-BR" preservando o exato "trailerYoutubeId" de 11 caracteres e "coverImageUrl" correspondentes. Use os títulos em Português do Brasil!
2. Todos os textos em Português do Brasil naturais e envolventes: "genre" curto (ex: "Ficção Científica · Ação"), "synopsisPtBr" em 1-2 frases atraentes, "aiVerdictPtBr" curto explicando o destaque, "posterSpec.taglinePtBr" curta de impacto (até 6 palavras) e "posterSpec.badgeLabelPtBr" (ex: "Dublado PT-BR", "Estreia 2026", "Em Alta").
3. Em "posterSpec", crie direção de arte cinematográfica única por título: primaryColor, secondaryColor e accentColor em hex #RRGGBB escuros/contrastantes e motif entre: "cyber", "cosmic", "noir", "crimson", "mecha", "fantasy".
4. "aiScore" inteiro entre 80 e 98.`;

          const jsonResponse = await generateCinemaWithRetry(ai, (model) => ({
            model,
            contents: structuredPrompt,
            config: {
              ...(model.includes('hydrogen')
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              systemInstruction:
                'Você é o curador autônomo do SYNQ Cinema no Brasil. Responda estritamente no schema JSON solicitado, sempre em Português do Brasil e priorizando versões dubladas.',
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  aiCuratorNotePtBr: { type: Type.STRING },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        originalTitle: { type: Type.STRING },
                        category: { type: Type.STRING },
                        releaseYear: { type: Type.NUMBER },
                        genre: { type: Type.STRING },
                        synopsisPtBr: { type: Type.STRING },
                        trailerYoutubeId: { type: Type.STRING },
                        coverImageUrl: { type: Type.STRING },
                        aiScore: { type: Type.NUMBER },
                        aiVerdictPtBr: { type: Type.STRING },
                        posterSpec: {
                          type: Type.OBJECT,
                          properties: {
                            primaryColor: { type: Type.STRING },
                            secondaryColor: { type: Type.STRING },
                            accentColor: { type: Type.STRING },
                            motif: { type: Type.STRING },
                            taglinePtBr: { type: Type.STRING },
                            badgeLabelPtBr: { type: Type.STRING },
                          },
                          required: [
                            'primaryColor',
                            'secondaryColor',
                            'accentColor',
                            'motif',
                            'taglinePtBr',
                            'badgeLabelPtBr',
                          ],
                        },
                      },
                      required: [
                        'title',
                        'category',
                        'releaseYear',
                        'genre',
                        'synopsisPtBr',
                        'trailerYoutubeId',
                        'aiScore',
                        'aiVerdictPtBr',
                        'posterSpec',
                      ],
                    },
                  },
                },
                required: ['aiCuratorNotePtBr', 'items'],
              },
            },
          }));

          const rawJson = (jsonResponse.text || '')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();

          if (rawJson) {
            const parsed = JSON.parse(rawJson) as {
              aiCuratorNotePtBr?: string;
              items?: Array<Record<string, unknown>>;
            };
            aiCuratorNotePtBr = String(parsed.aiCuratorNotePtBr || '').trim();
            const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
            const resolvedCandidates = await Promise.all(
              rawItems.slice(0, 9).map(async (item, idx): Promise<CinemaCandidate | null> => {
                const title = String(item.title || '').trim();
                if (!title) return null;

                const rawCat = String(item.category || 'Filme').toLowerCase();
                const category: CinemaCategory = rawCat.includes('anime')
                  ? 'Anime'
                  : rawCat.includes('sér') || rawCat.includes('ser')
                    ? 'Série'
                    : 'Filme';

                const parsedYt = extractYoutubeIdFromAny(item.trailerYoutubeId);
                const exactSeed =
                  (parsedYt ? seedByYoutubeId.get(parsedYt) : undefined) ||
                  combinedSeeds.find(
                    (s) =>
                      s.title.toLowerCase() === title.toLowerCase() ||
                      (s.originalTitle && s.originalTitle.toLowerCase() === title.toLowerCase())
                  );

                let ytId = parsedYt || exactSeed?.trailerYoutubeId || '';
                let dubbedPtBr = Boolean(exactSeed?.source.includes('Dublado'));
                if (!ytId) {
                  const liveRes = await resolveYoutubeTrailerLive(
                    `${title} ${category === 'Anime' ? 'anime' : category === 'Série' ? 'série' : 'filme'}`,
                    true
                  );
                  ytId = liveRes.youtubeId || '';
                  dubbedPtBr = liveRes.dubbedPtBr;
                }

                const imdbId = await resolveImdbIdForTitle(
                  typeof item.originalTitle === 'string' && item.originalTitle.trim()
                    ? item.originalTitle.trim()
                    : exactSeed?.originalTitle || title,
                  category
                ).catch(() => null);

                if (!ytId && !imdbId) return null;

                const posterRaw = (item.posterSpec as Record<string, unknown> | undefined) || {};
                const voterIds = previousVotesByTitle.get(title.toLowerCase()) ?? [];
                const explicitCover =
                  typeof item.coverImageUrl === 'string' && item.coverImageUrl.startsWith('http')
                    ? item.coverImageUrl
                    : undefined;

                return {
                  id: slugifyId(title, category, idx),
                  title,
                  originalTitle:
                    typeof item.originalTitle === 'string' && item.originalTitle.trim()
                      ? item.originalTitle.trim()
                      : exactSeed?.originalTitle,
                  imdbId: imdbId || undefined,
                  category,
                  releaseYear: clamp(Math.round(Number(item.releaseYear) || 2026), 2020, 2028),
                  genre: String(item.genre || exactSeed?.genres || category).slice(0, 44),
                  synopsisPtBr: String(item.synopsisPtBr || exactSeed?.synopsis || '').slice(0, 320),
                  trailerYoutubeId: ytId,
                  isFullStream: Boolean(imdbId),
                  coverImageUrl:
                    (explicitCover && !explicitCover.includes('ytimg.com') ? explicitCover : undefined) ||
                    (exactSeed?.coverImageUrl && !exactSeed.coverImageUrl.includes('ytimg.com') ? exactSeed.coverImageUrl : undefined) ||
                    (imdbId ? `https://images.metahub.space/poster/medium/${imdbId}/img` : undefined) ||
                    (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : explicitCover),
                  backdropUrl:
                    (exactSeed?.backdropUrl && !exactSeed.backdropUrl.includes('ytimg.com') ? exactSeed.backdropUrl : undefined) ||
                    (imdbId ? `https://images.metahub.space/background/medium/${imdbId}/img` : undefined) ||
                    (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : exactSeed?.coverImageUrl),
                  watchOffers: exactSeed?.watchOffers,
                  dubbedPtBr,
                  languageLabel: dubbedPtBr ? 'Dublado PT-BR' : 'Oficial PT-BR',
                  aiScore: clamp(Math.round(Number(item.aiScore) || 88), 75, 99),
                  aiVerdictPtBr: String(item.aiVerdictPtBr || 'Selecionado pela IA gratuita SYNQ.'),
                  posterSpec: {
                    primaryColor: sanitizeHexColor(posterRaw.primaryColor, '#0F172A'),
                    secondaryColor: sanitizeHexColor(posterRaw.secondaryColor, '#050507'),
                    accentColor: sanitizeHexColor(posterRaw.accentColor, '#00D18F'),
                    motif: sanitizeMotif(posterRaw.motif, category),
                    taglinePtBr: String(posterRaw.taglinePtBr || 'Estreia em votação SYNQ').slice(0, 64),
                    badgeLabelPtBr: String(posterRaw.badgeLabelPtBr || (dubbedPtBr ? 'Dublado PT-BR' : 'Estreia 2026')).slice(0, 24),
                  },
                  voterIds,
                  votesCount: voterIds.length,
                };
              })
            );
            candidates = resolvedCandidates.filter((c): c is CinemaCandidate => Boolean(c));
          }
        } catch {
          // Silent fallback to deterministic live curation below
        }
      }

      // Deterministic free curation whenever GEMINI_API_KEY is absent or Gemini rate-limits
      if (candidates.length === 0) {
        candidates = await buildDeterministicCurationCandidates(combinedSeeds, previousVotesByTitle);
      }

      if (candidates.length === 0) {
        const liveFallback = await fetchLiveTvChannelsCatalog();
        candidates = liveFallback.slice(0, 6);
      }

      const now = Date.now();
      const sortedByVotes = [...candidates].sort((a, b) => b.votesCount - a.votesCount || b.aiScore - a.aiScore);
      const keepScreening =
        baseState.nowScreening &&
        Date.now() - baseState.screeningStartedAt < CINEMA_ROUND_MS &&
        !forceRefresh;

      const nextScreening = keepScreening ? baseState.nowScreening : sortedByVotes[0] || null;

      const nextState: CinemaState = {
        roundNumber: baseState.roundNumber || 1,
        roundStartedAt: baseState.roundStartedAt || now,
        roundEndsAt:
          baseState.roundEndsAt && baseState.roundEndsAt > now && !forceRefresh
            ? baseState.roundEndsAt
            : now + CINEMA_ROUND_MS,
        curating: false,
        lastCuratedAt: now,
        aiCuratorNotePtBr:
          aiCuratorNotePtBr ||
          'Curadoria autônoma ativa com estreias em PT-BR, player HD via addon integrado e transmissão ao vivo do mais votado.',
        nowScreening: nextScreening,
        screeningStartedAt: keepScreening ? baseState.screeningStartedAt : now,
        watchPartyRoomId: CINEMA_WATCH_PARTY_ROOM_ID,
        candidates,
        history: baseState.history || [],
      };

      return { state: nextState, status: 200 };
    } catch {
      const liveFallback = await fetchLiveTvChannelsCatalog().catch(() => []);
      if (liveFallback.length > 0) {
        const now = Date.now();
        return {
          status: 200,
          state: {
            ...baseState,
            curating: false,
            lastCuratedAt: now,
            aiCuratorNotePtBr: 'Canais ao vivo e programação comunitária carregados no modo autônomo SYNQ.',
            nowScreening: baseState.nowScreening || liveFallback[0],
            screeningStartedAt: baseState.screeningStartedAt || now,
            candidates: baseState.candidates.length > 0 ? baseState.candidates : liveFallback.slice(0, 6),
          },
        };
      }
      return { status: 200, state: baseState };
    }
  })();

  inFlightCuration = runPromise;
  try {
    return await runPromise;
  } finally {
    if (inFlightCuration === runPromise) {
      inFlightCuration = null;
    }
  }
}

export async function fetchCinemaCatalog(options: {
  query?: string;
  category?: 'all' | 'Grátis' | CinemaCategory;
  cursor?: string;
  page?: number;
  dubbedOnly?: boolean;
}): Promise<{
  items: CinemaCandidate[];
  totalCount: number;
  hasNextPage: boolean;
  nextCursor?: string;
  page: number;
}> {
  const category = options.category || 'all';
  const query = (options.query || '').trim();
  const page = Math.max(1, Number(options.page) || 1);
  const dubbedOnly = Boolean(options.dubbedOnly);

  if (category === 'Ao Vivo') {
    const channels = await fetchLiveTvChannelsCatalog(query);
    return {
      items: channels,
      totalCount: channels.length,
      hasNextPage: false,
      page,
    };
  }

  if (category === 'Grátis') {
    const freeItems = await fetchFreeNoLoginAddonCatalog(query);
    return {
      items: freeItems,
      totalCount: freeItems.length + 1200,
      hasNextPage: false,
      page,
    };
  }

  if (category === 'Anime') {
    const [anilist, jwAnime] = await Promise.all([
      fetchAnilistCatalogPage({ query, page, perPage: 16 }),
      page === 1
        ? fetchJustWatchBrazilCatalog({ query, category: 'Anime', first: 12 })
        : Promise.resolve({ items: [] as CinemaCandidate[], totalCount: 0, hasNextPage: false }),
    ]);
    const combined: CinemaCandidate[] = [];
    const seen = new Set<string>();
    for (const item of [...jwAnime.items, ...anilist.items]) {
      const k = item.title.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      if (dubbedOnly && !item.dubbedPtBr && !item.trailerYoutubeId) continue;
      combined.push(item);
    }
    return {
      items: combined,
      totalCount: (anilist.totalCount || 20000) + (jwAnime.totalCount || 0),
      hasNextPage: anilist.hasNextPage,
      page,
    };
  }

  const shouldFetchJustWatch = page === 1 || Boolean(options.cursor);
  const [jwRes, cinemetaItems, anilistRes] = await Promise.all([
    shouldFetchJustWatch
      ? fetchJustWatchBrazilCatalog({
          query,
          category,
          cursor: options.cursor,
          first: category === 'all' ? 18 : 24,
        })
      : Promise.resolve({ items: [] as CinemaCandidate[], totalCount: 65000, hasNextPage: false, endCursor: undefined }),
    fetchCinemetaAddonCatalog({
      query,
      category,
      skip: (page - 1) * 24,
    }),
    category === 'all'
      ? fetchAnilistCatalogPage({ query, page, perPage: 10 })
      : Promise.resolve({ items: [] as CinemaCandidate[], totalCount: 0, hasNextPage: false }),
  ]);

  const merged: CinemaCandidate[] = [];
  const seen = new Set<string>();
  const rawList =
    category === 'all'
      ? [...jwRes.items, ...cinemetaItems, ...anilistRes.items]
      : [...jwRes.items, ...cinemetaItems];

  // Sort PT-BR Dubbed items first while preserving natural popularity order
  const sorted = [...rawList].sort((a, b) => Number(Boolean(b.dubbedPtBr)) - Number(Boolean(a.dubbedPtBr)));
  for (const item of sorted) {
    const k = `${item.category}:${item.title.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (dubbedOnly && !item.dubbedPtBr && category !== 'all') continue;
    merged.push(item);
  }

  return {
    items: merged.length > 0 ? merged : rawList,
    totalCount: Math.max(
      jwRes.totalCount + (category === 'all' ? anilistRes.totalCount : 0),
      65000
    ),
    hasNextPage: jwRes.hasNextPage || anilistRes.hasNextPage || cinemetaItems.length >= 8,
    nextCursor: jwRes.endCursor,
    page,
  };
}

export async function resolveCinemaTrailerLive(options: {
  title: string;
  originalTitle?: string;
  category?: CinemaCategory;
  existingYoutubeId?: string;
  existingImdbId?: string;
  existingTmdbId?: string;
  preferDubbed?: boolean;
  mode?: 'trailer' | 'full';
  forceReplace?: boolean;
}): Promise<{
  youtubeId: string | null;
  imdbId?: string | null;
  tmdbId?: string | null;
  directVideoUrl?: string;
  isFullStream?: boolean;
  dubbedPtBr: boolean;
  languageLabel: string;
  backdropUrl?: string;
  coverImageUrl?: string;
}> {
  const title = String(options.title || '').trim();
  const category = options.category || 'Filme';
  const mode = options.mode === 'full' ? 'full' : 'trailer';
  const existing = extractYoutubeIdFromAny(options.existingYoutubeId);

  const imdbPromise = options.existingImdbId
    ? Promise.resolve(options.existingImdbId)
    : resolveImdbIdForTitle(options.originalTitle || title, category).then((hit) =>
        hit || (options.originalTitle ? resolveImdbIdForTitle(title, category) : null)
      );

  const tmdbPromise = options.existingTmdbId && /^\d{1,12}$/.test(options.existingTmdbId)
    ? Promise.resolve(options.existingTmdbId)
    : imdbPromise.then((id) => (id ? resolveTmdbIdForImdb(id, category) : null));

  if (existing && !options.forceReplace && mode === 'trailer') {
    const [existingMeta, imdbId, tmdbId] = await Promise.all([
      fetchYoutubeOembedMeta(existing),
      imdbPromise,
      tmdbPromise,
    ]);
    const officialExisting =
      existingMeta.ok && !isUnofficialTrailerSource(existingMeta.authorName, existingMeta.title);
    if (officialExisting && options.preferDubbed === false) {
      return {
        youtubeId: existing,
        imdbId,
        tmdbId,
        dubbedPtBr: false,
        languageLabel: 'Trailer Oficial',
      };
    }
  }

  const [imdbId, tmdbId] = await Promise.all([imdbPromise, tmdbPromise]);
  const suffix = category === 'Anime' ? 'anime' : category === 'Série' ? 'série' : category === 'Ao Vivo' ? 'ao vivo' : 'filme';
  const [live, itunes] = await Promise.all([
    resolveYoutubeTrailerLive(
      `${title} ${suffix}`,
      options.preferDubbed !== false,
      mode,
      {
        originalTitle: options.originalTitle,
        category,
        imdbId,
      }
    ),
    mode === 'trailer' && category === 'Filme'
      ? fetchItunesBrPreviewMp4(title)
      : Promise.resolve({} as { previewUrl?: string; artworkUrl?: string }),
  ]);

  if (live.youtubeId) {
    return {
      youtubeId: live.youtubeId,
      imdbId,
      tmdbId,
      directVideoUrl: itunes.previewUrl,
      isFullStream: mode === 'full' || Boolean(imdbId || tmdbId),
      dubbedPtBr: live.dubbedPtBr,
      languageLabel:
        live.languageLabel ||
        (mode === 'full'
          ? live.dubbedPtBr
            ? 'Completo Dublado PT-BR'
            : 'Completo Grátis'
          : live.dubbedPtBr
            ? 'Original Dublado PT-BR'
            : category === 'Anime'
              ? 'Original Japonês c/ Legenda'
              : 'Original (EN) c/ Legenda'),
      coverImageUrl: itunes.artworkUrl,
    };
  }

  if (itunes.previewUrl) {
    return {
      youtubeId: null,
      imdbId,
      tmdbId,
      directVideoUrl: itunes.previewUrl,
      isFullStream: Boolean(imdbId || tmdbId),
      dubbedPtBr: false,
      languageLabel: imdbId || tmdbId ? 'Addon HD · Trailer MP4' : 'MP4 Oficial PT-BR',
      coverImageUrl: itunes.artworkUrl,
    };
  }

  const existingMeta = existing ? await fetchYoutubeOembedMeta(existing) : { ok: false };
  const existingValid =
    existingMeta.ok && !isUnofficialTrailerSource(existingMeta.authorName, existingMeta.title);
  return {
    youtubeId: existingValid ? existing : null,
    imdbId,
    tmdbId,
    isFullStream: Boolean(imdbId || tmdbId),
    dubbedPtBr: false,
    languageLabel: existingValid ? 'Trailer Oficial' : imdbId || tmdbId ? 'Addon HD Disponível' : 'Sem vídeo disponível',
  };
}

export async function healCinemaStateIfNeeded(state: CinemaState): Promise<{
  state: CinemaState;
  changed: boolean;
}> {
  let changed = false;

  const healItem = async (item: CinemaCandidate): Promise<CinemaCandidate> => {
    let next = { ...item };
    let itemChanged = false;

    const ytMeta = next.trailerYoutubeId
      ? await fetchYoutubeOembedMeta(next.trailerYoutubeId)
      : { ok: false };
    const ytOfficialAndValid =
      ytMeta.ok &&
      (next.category === 'Ao Vivo' || !isUnofficialTrailerSource(ytMeta.authorName, ytMeta.title));

    if (!ytOfficialAndValid && !next.directVideoUrl) {
      const resolved = await resolveCinemaTrailerLive({
        title: next.title,
        originalTitle: next.originalTitle,
        category: next.category,
        existingImdbId: next.imdbId,
        preferDubbed: true,
        forceReplace: true,
      });
      if (resolved.youtubeId || resolved.directVideoUrl) {
        next.trailerYoutubeId = resolved.youtubeId || '';
        if (resolved.directVideoUrl) next.directVideoUrl = resolved.directVideoUrl;
        next.dubbedPtBr = Boolean(resolved.dubbedPtBr);
        next.languageLabel = resolved.languageLabel;
        itemChanged = true;
      } else if (next.trailerYoutubeId) {
        next.trailerYoutubeId = '';
        itemChanged = true;
      }
    }

    if (!next.backdropUrl || !next.coverImageUrl || next.coverImageUrl.includes('ytimg.com')) {
      const jwLookup = await fetchJustWatchBrazilCatalog({
        query: next.title,
        category: next.category,
        first: 3,
      });
      const hit = jwLookup.items[0];
      if (hit) {
        if (hit.coverImageUrl && (!next.coverImageUrl || next.coverImageUrl.includes('ytimg.com'))) {
          next.coverImageUrl = hit.coverImageUrl;
          itemChanged = true;
        }
        if (hit.backdropUrl && !next.backdropUrl) {
          next.backdropUrl = hit.backdropUrl;
          itemChanged = true;
        }
        if (hit.watchOffers && hit.watchOffers.length > 0 && (!next.watchOffers || next.watchOffers.length === 0)) {
          next.watchOffers = hit.watchOffers;
          itemChanged = true;
        }
      } else if (!next.backdropUrl && next.trailerYoutubeId) {
        next.backdropUrl = `https://i.ytimg.com/vi/${next.trailerYoutubeId}/maxresdefault.jpg`;
        itemChanged = true;
      }
    }

    if (itemChanged) changed = true;
    return next;
  };

  const healedNowScreening = state.nowScreening ? await healItem(state.nowScreening) : null;

  // Validate candidate trailers quickly in parallel; purge unofficial reuploaders across ALL candidates
  const healedCandidates = await Promise.all(
    state.candidates.map(async (cand, idx) => {
      if (idx < 3) return healItem(cand);
      if (cand.trailerYoutubeId) {
        const meta = await fetchYoutubeOembedMeta(cand.trailerYoutubeId);
        if (!meta.ok || (cand.category !== 'Ao Vivo' && isUnofficialTrailerSource(meta.authorName, meta.title))) {
          const resolved = await resolveYoutubeTrailerLive(cand.title, true, 'trailer', {
            originalTitle: cand.originalTitle,
            category: cand.category,
            imdbId: cand.imdbId,
          });
          changed = true;
          return {
            ...cand,
            trailerYoutubeId: resolved.youtubeId || '',
            dubbedPtBr: resolved.dubbedPtBr,
            languageLabel: resolved.languageLabel || cand.languageLabel,
          };
        }
      }
      return cand;
    })
  );

  if (!changed) return { state, changed: false };
  return {
    state: {
      ...state,
      nowScreening: healedNowScreening,
      candidates: healedCandidates,
    },
    changed: true,
  };
}

export async function nominateCandidateToCinemaState(
  state: CinemaState,
  candidateInput: Partial<CinemaCandidate>,
  voterId: string,
  autoScreen = false
): Promise<{ nextState: CinemaState; candidate: CinemaCandidate | null; changedScreening: boolean }> {
  const title = String(candidateInput.title || '').trim();
  if (!title) {
    return { nextState: state, candidate: null, changedScreening: false };
  }

  const category: CinemaCategory =
    candidateInput.category === 'Anime' ||
    candidateInput.category === 'Série' ||
    candidateInput.category === 'Ao Vivo'
      ? candidateInput.category
      : 'Filme';

  let ytId = extractYoutubeIdFromAny(candidateInput.trailerYoutubeId) || '';
  let directVideoUrl = typeof candidateInput.directVideoUrl === 'string' ? candidateInput.directVideoUrl : undefined;
  let isFullStream = Boolean(candidateInput.isFullStream);
  let imdbId = typeof candidateInput.imdbId === 'string' ? candidateInput.imdbId.trim() : undefined;
  let dubbedPtBr = Boolean(candidateInput.dubbedPtBr);
  let languageLabel = candidateInput.languageLabel || (dubbedPtBr ? 'Dublado PT-BR' : 'Oficial PT-BR');

  if (ytId) {
    const ok = await isYoutubePlayablePublic(ytId);
    if (!ok) ytId = '';
  }

  if ((!ytId && !directVideoUrl) || (!imdbId && category !== 'Ao Vivo')) {
    const resolved = await resolveCinemaTrailerLive({
      title,
      originalTitle: candidateInput.originalTitle,
      category,
      existingYoutubeId: ytId,
      existingImdbId: imdbId,
      preferDubbed: true,
    });
    ytId = ytId || resolved.youtubeId || '';
    directVideoUrl = directVideoUrl || resolved.directVideoUrl;
    imdbId = imdbId || resolved.imdbId || undefined;
    dubbedPtBr = dubbedPtBr || resolved.dubbedPtBr;
    languageLabel = languageLabel || resolved.languageLabel;
  }

  const existingIdx = state.candidates.findIndex(
    (c) =>
      c.id === candidateInput.id ||
      (c.title.toLowerCase() === title.toLowerCase() && c.category === category)
  );

  let targetCandidate: CinemaCandidate;
  let updatedCandidates = [...state.candidates];

  if (existingIdx >= 0) {
    const existing = updatedCandidates[existingIdx];
    const resolvedId = ytId || existing.trailerYoutubeId;
    targetCandidate = {
      ...existing,
      imdbId: imdbId || existing.imdbId,
      trailerYoutubeId: resolvedId,
      directVideoUrl: directVideoUrl || existing.directVideoUrl,
      isFullStream: isFullStream || existing.isFullStream || Boolean(imdbId || existing.imdbId),
      isLiveChannel: Boolean(candidateInput.isLiveChannel || existing.isLiveChannel),
      liveChannelGroup: candidateInput.liveChannelGroup || existing.liveChannelGroup,
      backdropUrl: existing.backdropUrl || candidateInput.backdropUrl,
      watchOffers:
        existing.watchOffers && existing.watchOffers.length > 0
          ? existing.watchOffers
          : candidateInput.watchOffers,
      dubbedPtBr: existing.dubbedPtBr || dubbedPtBr,
      languageLabel: existing.dubbedPtBr || dubbedPtBr ? 'Dublado PT-BR' : existing.languageLabel,
    };
    updatedCandidates[existingIdx] = targetCandidate;
  } else {
    targetCandidate = {
      id: String(candidateInput.id || slugifyId(title, category, updatedCandidates.length)),
      title,
      originalTitle: candidateInput.originalTitle,
      imdbId,
      category,
      releaseYear: clamp(Number(candidateInput.releaseYear) || 2025, 1960, 2028),
      genre: String(candidateInput.genre || category).slice(0, 46),
      synopsisPtBr:
        String(candidateInput.synopsisPtBr || '').slice(0, 320) ||
        `${title} adicionado pela comunidade do SYNQ Cinema.`,
      trailerYoutubeId: ytId,
      directVideoUrl,
      isFullStream: isFullStream || Boolean(imdbId),
      isLiveChannel: Boolean(candidateInput.isLiveChannel),
      liveChannelGroup: candidateInput.liveChannelGroup,
      coverImageUrl:
        candidateInput.coverImageUrl ||
        (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : undefined),
      backdropUrl:
        candidateInput.backdropUrl ||
        (ytId ? `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg` : candidateInput.coverImageUrl),
      watchOffers: candidateInput.watchOffers,
      dubbedPtBr,
      languageLabel,
      aiScore: clamp(Number(candidateInput.aiScore) || 88, 65, 99),
      aiVerdictPtBr:
        candidateInput.aiVerdictPtBr ||
        (dubbedPtBr
          ? 'Indicado pela comunidade · Dublado PT-BR.'
          : 'Indicado da biblioteca de milhares de títulos SYNQ.'),
      posterSpec:
        candidateInput.posterSpec || buildPosterSpecDeterministic(title, category, dubbedPtBr),
      voterIds: [],
      votesCount: 0,
    };
    updatedCandidates = [targetCandidate, ...updatedCandidates].slice(0, 18);
  }

  let nextState: CinemaState = {
    ...state,
    candidates: updatedCandidates,
  };

  if (voterId) {
    nextState = applyVoteToCinemaState(nextState, targetCandidate.id, voterId);
    targetCandidate =
      nextState.candidates.find((c) => c.id === targetCandidate.id) || targetCandidate;
  }

  let changedScreening = false;
  if (autoScreen && (targetCandidate.trailerYoutubeId || targetCandidate.directVideoUrl || targetCandidate.imdbId)) {
    nextState = {
      ...nextState,
      nowScreening: { ...targetCandidate },
      screeningStartedAt: Date.now(),
    };
    changedScreening = true;
  }

  return { nextState, candidate: targetCandidate, changedScreening };
}

export type AddonProviderId = 'addon1' | 'addon2' | 'addon3' | 'addon4' | 'addon5';

export interface ProbedAddonStream {
  id: AddonProviderId;
  label: string;
  url: string;
  reachable: boolean;
  embeddable: boolean;
  status: number;
  reason?: string;
}

const ALLOWED_ADDON_PROBE_HOSTS = new Set([
  'vidnest.fun',
  'vidlink.pro',
  'autoembed.me',
  'vidsrc.su',
  'vidfast.vc',
]);

const ADDON_PROVIDER_DEFS: Array<{ id: AddonProviderId; label: string; host: string }> = [
  { id: 'addon1', label: 'Addon 1 · VidNest Sem Ads', host: 'vidnest.fun' },
  { id: 'addon2', label: 'Addon 2 · VidLink HD', host: 'vidlink.pro' },
  { id: 'addon3', label: 'Addon 3 · AutoEmbed', host: 'autoembed.me' },
  { id: 'addon4', label: 'Addon 4 · VidSrc Su', host: 'vidsrc.su' },
  { id: 'addon5', label: 'Addon 5 · VidFast HD', host: 'vidfast.vc' },
];

export function buildVerifiedAddonEmbedUrl(
  provider: AddonProviderId,
  imdbId: string,
  category: CinemaCategory,
  season = 1,
  episode = 1,
  tmdbId?: string
): string | null {
  const cleanImdb = imdbId.trim();
  const cleanTmdb = String(tmdbId || '').trim();
  const validImdb = /^tt\d{5,12}$/i.test(cleanImdb) ? cleanImdb : '';
  const validTmdb = /^\d{1,12}$/.test(cleanTmdb) ? cleanTmdb : '';
  if ((!validImdb && !validTmdb) || category === 'Ao Vivo') return null;
  const isSeries = category === 'Série' || category === 'Anime';
  const s = clamp(Math.floor(season) || 1, 1, 50);
  const e = clamp(Math.floor(episode) || 1, 1, 200);
  const preferredId = validTmdb || validImdb;

  let candidateUrl = '';
  if (provider === 'addon1') {
    candidateUrl = isSeries
      ? `https://vidnest.fun/tv/${preferredId}/${s}/${e}`
      : `https://vidnest.fun/movie/${preferredId}`;
  } else if (provider === 'addon2') {
    if (isSeries && !validTmdb) return null;
    candidateUrl = isSeries
      ? `https://vidlink.pro/tv/${validTmdb}/${s}/${e}?primaryColor=00D18F&autoplay=true`
      : `https://vidlink.pro/movie/${preferredId}?primaryColor=00D18F&autoplay=true`;
  } else if (provider === 'addon3') {
    if (validTmdb) {
      candidateUrl = isSeries
        ? `https://autoembed.me/tv/tmdb/${validTmdb}-${s}-${e}`
        : `https://autoembed.me/movie/tmdb/${validTmdb}`;
    } else {
      candidateUrl = isSeries
        ? `https://autoembed.me/tv/imdb/${validImdb}-${s}-${e}`
        : `https://autoembed.me/movie/imdb/${validImdb}`;
    }
  } else if (provider === 'addon4') {
    candidateUrl = isSeries
      ? `https://vidsrc.su/embed/tv/${preferredId}/${s}/${e}`
      : `https://vidsrc.su/embed/movie/${preferredId}`;
  } else {
    candidateUrl = isSeries
      ? `https://vidfast.vc/tv/${preferredId}/${s}/${e}?theme=00D18F`
      : `https://vidfast.vc/movie/${preferredId}?theme=00D18F`;
  }

  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== 'https:' || !ALLOWED_ADDON_PROBE_HOSTS.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

const addonProbeCache = new Map<string, { cachedAt: number; tmdbId?: string | null; streams: ProbedAddonStream[] }>();
const ADDON_PROBE_CACHE_MS = 5 * 60 * 1000;

export async function probeCinemaAddonStreams(options: {
  imdbId: string;
  tmdbId?: string;
  category?: CinemaCategory;
  season?: number;
  episode?: number;
}): Promise<{
  imdbId: string;
  tmdbId?: string | null;
  recommendedId: AddonProviderId | null;
  streams: ProbedAddonStream[];
}> {
  const cleanImdb = String(options.imdbId || '').trim();
  const validImdb = /^tt\d{5,12}$/i.test(cleanImdb) ? cleanImdb : '';
  const initialTmdb = String(options.tmdbId || '').trim();
  let resolvedTmdb: string | null = /^\d{1,12}$/.test(initialTmdb) ? initialTmdb : null;
  const category: CinemaCategory =
    options.category === 'Série' || options.category === 'Anime' ? options.category : 'Filme';

  if (!validImdb && !resolvedTmdb) {
    return { imdbId: '', tmdbId: null, recommendedId: null, streams: [] };
  }
  if (!resolvedTmdb && validImdb) {
    resolvedTmdb = await resolveTmdbIdForImdb(validImdb, category);
  }

  const season = clamp(Math.floor(Number(options.season) || 1), 1, 50);
  const episode = clamp(Math.floor(Number(options.episode) || 1), 1, 200);
  const cacheKey = `${validImdb}:${resolvedTmdb || ''}:${category}:${season}:${episode}`;
  const cached = addonProbeCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < ADDON_PROBE_CACHE_MS) {
    const firstOk = cached.streams.find((s) => s.embeddable) || cached.streams.find((s) => s.reachable) || null;
    return {
      imdbId: validImdb,
      tmdbId: cached.tmdbId ?? resolvedTmdb,
      recommendedId: firstOk?.id || null,
      streams: cached.streams,
    };
  }

  const probeOne = async (def: { id: AddonProviderId; label: string }): Promise<ProbedAddonStream> => {
    const url = buildVerifiedAddonEmbedUrl(
      def.id,
      validImdb,
      category,
      season,
      episode,
      resolvedTmdb || undefined
    );
    if (!url) {
      return {
        id: def.id,
        label: def.label,
        url: '',
        reachable: false,
        embeddable: false,
        status: 0,
        reason: def.id === 'addon2' && !resolvedTmdb ? 'Requer ID TMDB para séries' : 'URL inválida',
      };
    }
    try {
      const parsed = new URL(url);
      if (!ALLOWED_ADDON_PROBE_HOSTS.has(parsed.hostname.toLowerCase())) {
        return {
          id: def.id,
          label: def.label,
          url: '',
          reachable: false,
          embeddable: false,
          status: 403,
          reason: 'Domínio não permitido',
        };
      }
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SYNQCinema/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      const xfo = String(res.headers.get('x-frame-options') || '').toLowerCase();
      const csp = String(res.headers.get('content-security-policy') || '').toLowerCase();
      const blockedByXfo = xfo.includes('deny') || xfo.includes('sameorigin');
      const faMatch = csp.match(/frame-ancestors\s+([^;]+)/);
      const faVal = faMatch ? faMatch[1] : '';
      const blockedByCsp = Boolean(
        faVal &&
          !faVal.includes('*') &&
          !faVal.includes('https:') &&
          (faVal.includes("'none'") || faVal.includes("'self'"))
      );
      const htmlSnippet = res.status >= 200 && res.status < 400 ? (await res.text()).slice(0, 8000).toLowerCase() : '';
      const hasVerifyGate =
        htmlSnippet.includes('just a moment...') ||
        htmlSnippet.includes('attention required! | cloudflare') ||
        htmlSnippet.includes('cf-turnstile') ||
        htmlSnippet.includes('challenge-platform') ||
        htmlSnippet.includes('verify you are human');
      const hasSandboxRejectOrCasino =
        htmlSnippet.includes('sandbox not allowed') ||
        htmlSnippet.includes('bet365') ||
        htmlSnippet.includes('1xbet') ||
        htmlSnippet.includes('melbet') ||
        htmlSnippet.includes('mostbet');

      const reachable = res.status >= 200 && res.status < 400;
      const embeddable = reachable && !blockedByXfo && !blockedByCsp && !hasVerifyGate && !hasSandboxRejectOrCasino;

      let reason: string | undefined;
      if (!reachable) reason = `HTTP ${res.status}`;
      else if (hasVerifyGate) reason = 'Solicitou verificação anti-bot';
      else if (hasSandboxRejectOrCasino) reason = 'Bloqueado por filtro anti-anúncios';
      else if (blockedByXfo || blockedByCsp) reason = 'Bloqueado para iframe';

      return {
        id: def.id,
        label: def.label,
        url,
        reachable,
        embeddable,
        status: res.status,
        reason,
      };
    } catch {
      return {
        id: def.id,
        label: def.label,
        url,
        reachable: false,
        embeddable: false,
        status: 0,
        reason: 'Indisponível no momento',
      };
    }
  };

  const streams = await Promise.all(ADDON_PROVIDER_DEFS.map(probeOne));
  if (addonProbeCache.size >= 200) {
    const oldest = addonProbeCache.keys().next().value;
    if (oldest) addonProbeCache.delete(oldest);
  }
  addonProbeCache.set(cacheKey, { cachedAt: Date.now(), tmdbId: resolvedTmdb, streams });

  const firstOk = streams.find((s) => s.embeddable) || streams.find((s) => s.reachable) || null;
  return {
    imdbId: validImdb,
    tmdbId: resolvedTmdb,
    recommendedId: firstOk?.id || null,
    streams,
  };
}

