// server/api-handler.ts
import crypto from "node:crypto";
import { GoogleGenAI as GoogleGenAI2, ThinkingLevel as ThinkingLevel2, Type as Type2 } from "@google/genai";

// server/cinema-engine.ts
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
var CINEMA_ROUND_MS = 15 * 60 * 1e3;
var CINEMA_WATCH_PARTY_ROOM_ID = "cinema";
var YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
var inFlightCuration = null;
function createGeminiCinemaClient() {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return {
      error: "Chave Gemini (GEMINI_API_KEY) n\xE3o configurada no servidor. Configure a chave para ativar a curadoria aut\xF4noma do Cinema."
    };
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  return { ai };
}
function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}
function extractYoutubeIdFromAny(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (YOUTUBE_ID_REGEX.test(trimmed)) return trimmed;
  const match = trimmed.match(/[?&]v=([A-Za-z0-9_-]{11})/) || trimmed.match(/youtu\.be\/([A-Za-z0-9_-]{11})/) || trimmed.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{11})/) || trimmed.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/) || trimmed.match(/youtube-nocookie\.com\/embed\/([A-Za-z0-9_-]{11})/);
  return match?.[1] ?? null;
}
function sanitizeHexColor(raw, fallback) {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed) || /^#[0-9a-f]{3}$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}
function sanitizeMotif(raw, category) {
  const valid = ["cyber", "cosmic", "noir", "crimson", "mecha", "fantasy"];
  if (typeof raw === "string" && valid.includes(raw)) {
    return raw;
  }
  if (category === "Ao Vivo") return "cyber";
  if (category === "Anime") return "mecha";
  if (category === "S\xE9rie") return "noir";
  return "cosmic";
}
function slugifyId(title, category, idx) {
  const slug = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return `cin-${category.toLowerCase().slice(0, 3)}-${slug || idx}-${idx}`;
}
var youtubeOembedCache = /* @__PURE__ */ new Map();
var UNOFFICIAL_TRAILER_RE = /trailers?\s*exclusiv|trailers?\s*br\b|mundo\s*dos\s*trailers|canal\s*dos\s*trailers|cine\s*trailer|screen\s*culture|kh\s*studio|royal\s*trailer|teaser\s*pro|fan[\s-]?made|concept\s*trailer|top\s*trailers|trailer\s*city|fandub|dublagem\s*de\s*f[aã]|rapid\s*trailer|trailer\s*spot|one\s*media\b|joblo|kinocheck|#shorts|\b(shorts?|react|reaction|review|an[aá]lise|explicado|resumo|recap|parody|ai\s*trailer|fake|gameplay|making\s*of|behind\s*the\s*scenes|bastidores|interview|entrevista|red\s*carpet|tapete\s*vermelho|premiere|q\s*&\s*a|bts|podcast|soundtrack|ost|breakdown|ending\s*explained)\b/i;
var OFFICIAL_PTBR_CHANNEL_RE = /sony\s*pictures\s*brasil|warner\s*bros\.?\s*(pictures\s*)?brasil|universal\s*pictures\s*brasil|paramount\s*(pictures\s*)?brasil|disney\s*(brasil|plus)|20th\s*century\s*(studios\s*)?brasil|marvel\s*brasil|dc\s*brasil|netflix\s*brasil|prime\s*video\s*brasil|max\s*brasil|hbo\s*(brasil|max)|apple\s*tv|paris\s*filmes|diamond\s*films|imagem\s*filmes|globoplay|playarte|crunchyroll\s*brasil|star\+|telecine|lionsgate\s*brasil/i;
var OFFICIAL_GLOBAL_CHANNEL_RE = /warner\s*bros|universal\s*pictures|sony\s*pictures|paramount\s*pictures|walt\s*disney|marvel\s*entertainment|20th\s*century|netflix|prime\s*video|amazon\s*mgm|hbo\s*max|hbo\b|stream\s*on\s*max|max\s*brasil|apple\s*tv|a24|lionsgate|blumhouse|focus\s*features|neon|searchlight|mgm|pixar|dreamworks|illumination|peacock|hulu|showtime|starz|fx\s*networks|amc|syfy|legendary|miramax|studio\s*canal|dc\s*(comics|entertainment|studios?)\b/i;
var OFFICIAL_ANIME_CHANNEL_RE = /crunchyroll|toho(\s*animation)?|aniplex|kadokawa|mappa|bandai(\s*namco)?|shonen\s*jump|jump\s*comics|viz\s*media|pony\s*canyon|avex|ufotable|kyoto\s*animation|bones|studio\s*ghibli|trigger|wit\s*studio|cloverworks|toei\s*animation|kodansha|tms\s*entertainment|shochiku|king\s*records|netflix\s*anime/i;
var TITLE_MATCH_STOPWORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "this",
  "that",
  "you",
  "your",
  "are",
  "was",
  "com",
  "dos",
  "das",
  "para",
  "por",
  "uma",
  "uns",
  "umas",
  "nos",
  "nas",
  "aos",
  "del",
  "las",
  "los",
  "les",
  "filme",
  "movie",
  "serie",
  "series",
  "anime",
  "part",
  "parte",
  "season",
  "temporada",
  "vol",
  "volume",
  "episode",
  "episodio",
  "official",
  "oficial",
  "trailer",
  "teaser"
]);
function isVerticalYoutubeVideo(meta) {
  return Boolean(meta && meta.width && meta.height && meta.height > meta.width);
}
function isUnofficialTrailerSource(authorName, videoTitle) {
  const author = String(authorName || "").trim();
  const title = String(videoTitle || "").trim();
  if (author && UNOFFICIAL_TRAILER_RE.test(author)) return true;
  if (title && UNOFFICIAL_TRAILER_RE.test(title)) return true;
  return false;
}
function normalizeForStrictMatch(text) {
  return String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}
function normalizeMatchTokens(text) {
  return normalizeForStrictMatch(text).split(/\s+/).filter((w) => w.length >= 2 && !TITLE_MATCH_STOPWORDS.has(w));
}
function escapeRegexLiteral(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function hasWholeWord(haystackNorm, token) {
  return new RegExp(`(?:^|\\s)${escapeRegexLiteral(token)}(?:\\s|$)`).test(haystackNorm);
}
function matchesSingleCandidateTitle(vidNorm, candidateTitle) {
  const clean = normalizeForStrictMatch(candidateTitle || "");
  if (!clean) return false;
  if (clean.length >= 4 && new RegExp(`(?:^|\\s)${escapeRegexLiteral(clean)}(?:\\s|$)`).test(vidNorm)) {
    return true;
  }
  const tokens = normalizeMatchTokens(clean);
  if (tokens.length === 0) return false;
  const matchedCount = tokens.filter((tok) => hasWholeWord(vidNorm, tok)).length;
  if (tokens.length <= 2) {
    return matchedCount === tokens.length;
  }
  return matchedCount >= Math.ceil(tokens.length * 0.75);
}
function isRelevantTrailerTitle(videoTitle, targetTitle, originalTitle) {
  const vidNorm = normalizeForStrictMatch(videoTitle);
  if (!vidNorm) return false;
  if (!targetTitle.trim() && !(originalTitle || "").trim()) return true;
  return matchesSingleCandidateTitle(vidNorm, targetTitle) || matchesSingleCandidateTitle(vidNorm, originalTitle);
}
function scoreOfficialTrailerMeta(authorName, videoTitle, category = "Filme", mode = "trailer", targetTitle, originalTitle) {
  const author = String(authorName || "").trim();
  const title = String(videoTitle || "").trim();
  if (isUnofficialTrailerSource(author, title)) return -1e3;
  if (mode === "trailer") {
    if (/\b(filme\s*completo|full\s*movie|epis[oó]dio\s*completo|opening|ending|soundtrack|ost|trilha\s*sonora|clip|featurette|cenas?)\b/i.test(
      title
    )) {
      return -1e3;
    }
    if (!/\b(trailer|teaser|pv|pr[eé]via|sneak\s*peek)\b/i.test(title)) {
      return -1e3;
    }
    if (targetTitle && !isRelevantTrailerTitle(title, targetTitle, originalTitle)) {
      return -1e3;
    }
  }
  let score = 0;
  if (OFFICIAL_PTBR_CHANNEL_RE.test(author)) score += 450;
  else if (category === "Anime" && OFFICIAL_ANIME_CHANNEL_RE.test(author)) score += 380;
  else if (OFFICIAL_GLOBAL_CHANNEL_RE.test(author)) score += 350;
  else if (/\b(official|oficial)\b/i.test(author) && /\b(pictures|studios?|entertainment|animation)\b/i.test(author) && !/\btrailers?\b/i.test(author)) {
    score += 180;
  } else {
    return -200;
  }
  if (/\b(official|oficial)\b/i.test(title)) score += 40;
  if (/\b(dublado|portugu[eê]s|pt-br)\b/i.test(`${author} ${title}`)) score += 25;
  return score;
}
async function fetchYoutubeOembedMeta(youtubeId) {
  const clean = extractYoutubeIdFromAny(youtubeId);
  if (!clean) return { ok: false };
  const cached = youtubeOembedCache.get(clean);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ok: cached.ok,
      title: cached.title,
      authorName: cached.authorName,
      width: cached.width,
      height: cached.height
    };
  }
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${clean}`)}&format=json`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) {
      youtubeOembedCache.set(clean, { ok: false, expiresAt: Date.now() + 15 * 60 * 1e3 });
      return { ok: false };
    }
    const json = await res.json();
    const meta = {
      ok: true,
      title: String(json.title || "").trim(),
      authorName: String(json.author_name || "").trim(),
      width: typeof json.width === "number" ? json.width : void 0,
      height: typeof json.height === "number" ? json.height : void 0
    };
    youtubeOembedCache.set(clean, {
      ...meta,
      expiresAt: Date.now() + 6 * 60 * 60 * 1e3
    });
    return meta;
  } catch {
    return { ok: false };
  }
}
async function isYoutubePlayablePublic(youtubeId) {
  const meta = await fetchYoutubeOembedMeta(youtubeId);
  return meta.ok;
}
async function fetchItunesBrPreviewMp4(query) {
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=br&media=movie&limit=2`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (!res.ok) return {};
    const json = await res.json();
    const hit = json.results?.find((r) => typeof r.previewUrl === "string" && r.previewUrl.startsWith("http"));
    if (!hit) return {};
    return {
      previewUrl: hit.previewUrl,
      artworkUrl: hit.artworkUrl100 ? hit.artworkUrl100.replace("100x100bb", "600x900bb") : void 0
    };
  } catch {
    return {};
  }
}
function decodeXmlEntities(raw) {
  return raw.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
function cleanTrailerTitle(rawTitle) {
  return decodeXmlEntities(rawTitle).replace(/\|.*$/g, "").replace(/\b(Official|Teaser|Trailer|Final|Sneak Peek|Clip|Season \d+ Teaser|Only in Theaters|Now Playing|Netflix|Prime Video|Warner Bros\.?)\b/gi, "").replace(/\(\d{4}\)/g, "").replace(/\s{2,}/g, " ").replace(/[-–—:\s]+$/g, "").trim();
}
async function fetchAnilistTrendingAnimes() {
  try {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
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
        }`
      }),
      signal: AbortSignal.timeout(5500)
    });
    if (!res.ok) return [];
    const json = await res.json();
    const items = json.data?.Page?.media ?? [];
    const out = [];
    for (const item of items) {
      const title = (item.title?.english || item.title?.romaji || "").trim();
      const ytId = item.trailer?.site === "youtube" ? extractYoutubeIdFromAny(item.trailer.id) : null;
      if (!title || !ytId) continue;
      out.push({
        title,
        originalTitle: item.title?.native || item.title?.romaji || void 0,
        suggestedCategory: "Anime",
        year: Number(item.seasonYear) || (/* @__PURE__ */ new Date()).getFullYear(),
        genres: (item.genres || []).slice(0, 2).join(" \xB7 ") || "Anime",
        synopsis: String(item.description || "").replace(/<[^>]+>/g, "").slice(0, 260),
        trailerYoutubeId: ytId,
        coverImageUrl: item.coverImage?.extraLarge || item.coverImage?.large || void 0,
        backdropUrl: item.bannerImage || item.coverImage?.extraLarge || item.coverImage?.large || void 0,
        source: "AniList"
      });
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}
async function fetchYoutubeOfficialChannelFeeds() {
  const channels = [
    { name: "Warner Bros", channelId: "UCjmJDM5pRKbUlVIzDYYWb6g", defaultCategory: "Filme" },
    { name: "Universal Pictures", channelId: "UCq0OueAsdxH6b8nyAspwViw", defaultCategory: "Filme" },
    { name: "Sony Pictures", channelId: "UCz97F7dMxBNOfGYu3rx8aCw", defaultCategory: "Filme" },
    { name: "Netflix", channelId: "UCWOA1ZGywLbqmigxE4Qlvuw", defaultCategory: "S\xE9rie" },
    { name: "Prime Video", channelId: "UCQJWtTnAHhEG5w4uN0udnUQ", defaultCategory: "S\xE9rie" },
    { name: "Crunchyroll", channelId: "UC6pGDc4bFGD1_36IKv3FnYg", defaultCategory: "Anime" }
  ];
  const settled = await Promise.allSettled(
    channels.map(async (ch) => {
      const res = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`,
        { signal: AbortSignal.timeout(4500) }
      );
      if (!res.ok) return [];
      const xml = await res.text();
      const matches = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].slice(0, 8);
      const list = [];
      for (const m of matches) {
        const block = m[1];
        const vid = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
        const rawTitle = block.match(/<title>([^<]+)<\/title>/)?.[1]?.trim() || "";
        const desc = block.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1]?.trim() || "";
        const pub = block.match(/<published>([^<]+)<\/published>/)?.[1] || "";
        if (!vid || !YOUTUBE_ID_REGEX.test(vid) || !rawTitle) continue;
        if (/#shorts|\b(shorts?|clip|featurette|interview|entrevista|red\s*carpet|tapete\s*vermelho|premiere|q\s*&\s*a|bts|podcast|making\s*of|behind\s*the\s*scenes|bastidores|recap|opening|ending)\b/i.test(
          rawTitle
        )) {
          continue;
        }
        const isTrailerish = /\b(trailer|teaser|official)\b/i.test(rawTitle);
        if (!isTrailerish) continue;
        const cleaned = cleanTrailerTitle(rawTitle);
        const displayTitle = cleaned.length >= 3 ? cleaned : decodeXmlEntities(rawTitle).slice(0, 60);
        const yearMatch = pub.match(/^(\d{4})/);
        list.push({
          title: displayTitle,
          suggestedCategory: ch.defaultCategory,
          year: yearMatch ? Number(yearMatch[1]) : (/* @__PURE__ */ new Date()).getFullYear(),
          genres: ch.defaultCategory === "Anime" ? "Anime \xB7 Estreia" : "Lan\xE7amento Oficial",
          synopsis: decodeXmlEntities(desc).replace(/\s+/g, " ").slice(0, 260),
          trailerYoutubeId: vid,
          coverImageUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          backdropUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          source: ch.name
        });
        if (list.length >= 3) break;
      }
      return list;
    })
  );
  const out = [];
  for (const r of settled) {
    if (r.status === "fulfilled") out.push(...r.value);
  }
  return out;
}
function pickBestPtBrClip(clips) {
  if (!Array.isArray(clips) || clips.length === 0) {
    return { youtubeId: "", dubbedPtBr: false, languageLabel: "PT-BR / Trailer" };
  }
  let best = null;
  for (const clip of clips) {
    const id = extractYoutubeIdFromAny(clip.externalId);
    if (!id) continue;
    const name = String(clip.name || "").trim();
    if (/#shorts|\b(shorts?|interview|entrevista|red\s*carpet|tapete\s*vermelho|featurette|making\s*of|behind\s*the\s*scenes|bastidores|clip|cena|premiere|q\s*&\s*a|bts|reaction|react|ost|soundtrack)\b/i.test(
      name
    )) {
      continue;
    }
    const isDub = /\b(dublado|dub|áudio\s+pt|pt-br|portugu[eê]s|versão\s+brasileira)\b/i.test(name);
    const isLeg = /\blegendado\b/i.test(name);
    const isTrailer = /\b(trailer|teaser|oficial|brasileiro)\b/i.test(name);
    const score = (isDub ? 100 : 0) + (isTrailer ? 30 : 0) + (isLeg ? -15 : 10);
    const label = isDub ? "Dublado PT-BR" : isLeg ? "Legendado PT-BR" : "Oficial BR";
    if (!best || score > best.score) {
      best = { id, score, dubbed: isDub, label };
    }
  }
  return best ? { youtubeId: best.id, dubbedPtBr: best.dubbed, languageLabel: best.label } : { youtubeId: "", dubbedPtBr: false, languageLabel: "PT-BR / Trailer" };
}
function buildPosterSpecDeterministic(title, category, dubbedPtBr) {
  const palettes = [
    ["#0F172A", "#050507", "#00D18F", "cyber"],
    ["#1A1025", "#060509", "#A855F7", "cosmic"],
    ["#1C1214", "#060506", "#EF4444", "crimson"],
    ["#101926", "#05070B", "#38BDF8", "mecha"],
    ["#18181B", "#050507", "#F59E0B", "noir"],
    ["#0D1F1A", "#050807", "#34D399", "fantasy"]
  ];
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = hash * 31 + title.charCodeAt(i) >>> 0;
  }
  const [primaryColor, secondaryColor, accentColor, defaultMotif] = palettes[hash % palettes.length];
  const motif = category === "Anime" ? "mecha" : category === "S\xE9rie" ? "noir" : defaultMotif;
  return {
    primaryColor,
    secondaryColor,
    accentColor,
    motif,
    taglinePtBr: dubbedPtBr ? "Dispon\xEDvel Dublado PT-BR" : "Lan\xE7amento no Cat\xE1logo SYNQ",
    badgeLabelPtBr: dubbedPtBr ? "Dublado PT-BR" : category
  };
}
function buildJustWatchPosterUrl(posterPath, profile = "s592") {
  if (!posterPath || typeof posterPath !== "string") return void 0;
  const clean = posterPath.replace("{profile}", profile).replace("{format}", "jpg");
  if (clean.startsWith("http")) return clean;
  if (clean.startsWith("/")) return `https://images.justwatch.com${clean}`;
  return void 0;
}
function normalizeJustWatchOffers(rawOffers) {
  if (!Array.isArray(rawOffers)) return [];
  const seen = /* @__PURE__ */ new Set();
  const priorityOrder = { FREE: 0, ADS: 1, FLATRATE: 2, RENT: 3, BUY: 4 };
  const sorted = [...rawOffers].sort(
    (a, b) => (priorityOrder[String(a.monetizationType || "FLATRATE")] ?? 5) - (priorityOrder[String(b.monetizationType || "FLATRATE")] ?? 5)
  );
  const out = [];
  for (const offer of sorted) {
    const provider = String(offer.package?.clearName || "").replace(/\s+with\s+Ads$/i, "").trim();
    const url = String(offer.standardWebURL || "").trim();
    if (!provider || !url || !url.startsWith("http")) continue;
    const key = provider.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const m = String(offer.monetizationType || "").toUpperCase();
    const type = m === "FREE" ? "free" : m === "ADS" ? "ads" : m === "RENT" || m === "BUY" ? "rent" : "stream";
    out.push({ provider, type, url });
    if (out.length >= 4) break;
  }
  return out;
}
async function fetchJustWatchBrazilCatalog(options) {
  try {
    const first = clamp(options.first ?? 24, 6, 40);
    const filter = {};
    if (options.query?.trim()) {
      filter.searchQuery = options.query.trim();
    }
    if (options.category === "Filme") {
      filter.objectTypes = ["MOVIE"];
    } else if (options.category === "S\xE9rie") {
      filter.objectTypes = ["SHOW"];
    } else if (options.category === "Anime") {
      filter.objectTypes = ["SHOW"];
      filter.genres = ["ani"];
    } else {
      filter.objectTypes = ["MOVIE", "SHOW"];
    }
    const res = await fetch("https://apis.justwatch.com/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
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
                  externalIds { imdbId tmdbId }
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
          country: "BR",
          language: "pt",
          first,
          after: options.cursor || null,
          filter
        }
      }),
      signal: AbortSignal.timeout(5500)
    });
    if (!res.ok) {
      return { items: [], totalCount: 0, hasNextPage: false };
    }
    const json = await res.json();
    const pop = json.data?.popularTitles;
    const edges = pop?.edges ?? [];
    const items = [];
    for (const edge of edges) {
      const node = edge.node;
      const content = node?.content;
      const title = String(content?.title || "").trim();
      if (!node?.id || !title) continue;
      const genreObjs = Array.isArray(content?.genres) ? content.genres : [];
      const category = options.category === "Anime" ? "Anime" : node.objectType === "SHOW" ? "S\xE9rie" : "Filme";
      const bestClip = pickBestPtBrClip(content?.clips);
      const cover = buildJustWatchPosterUrl(content?.posterUrl, "s592") || (bestClip.youtubeId ? `https://i.ytimg.com/vi/${bestClip.youtubeId}/hqdefault.jpg` : void 0);
      const backdrop = buildJustWatchPosterUrl(content?.backdrops?.[0]?.backdropUrl, "s1440") || (bestClip.youtubeId ? `https://i.ytimg.com/vi/${bestClip.youtubeId}/maxresdefault.jpg` : cover);
      const watchOffers = normalizeJustWatchOffers(node.offers);
      const genreText = genreObjs.map((g) => g.translation || "").filter(Boolean).slice(0, 2).join(" \xB7 ") || category;
      const rawImdb = Number(content?.scoring?.imdbScore || 0);
      const aiScore = rawImdb > 0 ? clamp(Math.round(rawImdb * 10), 65, 98) : 86;
      const extImdb = String(content?.externalIds?.imdbId || "").trim();
      const validImdbId = /^tt\d{5,12}$/i.test(extImdb) ? extImdb : void 0;
      const extTmdb = content?.externalIds?.tmdbId != null ? String(content.externalIds.tmdbId).trim() : "";
      const validTmdbId = /^\d{1,12}$/.test(extTmdb) ? extTmdb : void 0;
      items.push({
        id: `jw-${node.id}`,
        title,
        originalTitle: content?.originalTitle && content.originalTitle !== title ? content.originalTitle : void 0,
        imdbId: validImdbId,
        tmdbId: validTmdbId,
        category,
        releaseYear: clamp(Number(content?.originalReleaseYear) || 2025, 1960, 2028),
        genre: genreText.slice(0, 46),
        synopsisPtBr: String(content?.shortDescription || "").trim().slice(0, 320) || `${title} dispon\xEDvel no cat\xE1logo SYNQ Cinema em Portugu\xEAs (BR).`,
        trailerYoutubeId: bestClip.youtubeId,
        coverImageUrl: cover,
        backdropUrl: backdrop,
        watchOffers: watchOffers.length > 0 ? watchOffers : void 0,
        dubbedPtBr: bestClip.dubbedPtBr,
        languageLabel: bestClip.languageLabel,
        aiScore,
        aiVerdictPtBr: bestClip.dubbedPtBr ? "Trailer dublado em Portugu\xEAs (BR) dispon\xEDvel para exibi\xE7\xE3o." : "T\xEDtulo popular no Brasil \xB7 busca autom\xE1tica de trailer PT-BR ao abrir.",
        posterSpec: buildPosterSpecDeterministic(title, category, bestClip.dubbedPtBr),
        voterIds: [],
        votesCount: 0
      });
    }
    await Promise.all(
      items.map(async (item) => {
        if (!item.trailerYoutubeId) return;
        const meta = await fetchYoutubeOembedMeta(item.trailerYoutubeId);
        const matchesTitle = meta.title && isRelevantTrailerTitle(meta.title, item.title, item.originalTitle);
        if (!meta.ok || isVerticalYoutubeVideo(meta) || isUnofficialTrailerSource(meta.authorName, meta.title) || !matchesTitle) {
          item.trailerYoutubeId = "";
          item.dubbedPtBr = false;
        }
      })
    );
    return {
      items,
      totalCount: Number(pop?.totalCount || items.length),
      hasNextPage: Boolean(pop?.pageInfo?.hasNextPage),
      endCursor: pop?.pageInfo?.endCursor || void 0
    };
  } catch {
    return { items: [], totalCount: 0, hasNextPage: false };
  }
}
async function fetchAnilistCatalogPage(options) {
  try {
    const page = Math.max(1, options.page ?? 1);
    const perPage = clamp(options.perPage ?? 18, 6, 30);
    const search = options.query?.trim() || void 0;
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query: `query ($page: Int, $perPage: Int, $search: String) {
          Page(page: $page, perPage: $perPage) {
            pageInfo { total hasNextPage }
            media(type: ANIME, sort: ${search ? "SEARCH_MATCH" : "POPULARITY_DESC"}, search: $search, isAdult: false) {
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
        variables: { page, perPage, ...search ? { search } : {} }
      }),
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) return { items: [], totalCount: 0, hasNextPage: false };
    const json = await res.json();
    const pageData = json.data?.Page;
    const list = pageData?.media ?? [];
    const items = list.map((m) => {
      const title = (m.title?.english || m.title?.romaji || "").trim();
      if (!title || !m.id) return null;
      const ytId = m.trailer?.site === "youtube" ? extractYoutubeIdFromAny(m.trailer.id) || "" : "";
      return {
        id: `al-${m.id}`,
        title,
        originalTitle: m.title?.native || m.title?.romaji || void 0,
        category: "Anime",
        releaseYear: clamp(Number(m.seasonYear) || 2025, 1975, 2028),
        genre: (m.genres || []).slice(0, 2).join(" \xB7 ") || "Anime",
        synopsisPtBr: String(m.description || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 300) || `Anime ${title} dispon\xEDvel no cat\xE1logo SYNQ Cinema.`,
        trailerYoutubeId: ytId,
        coverImageUrl: m.coverImage?.extraLarge || m.coverImage?.large || void 0,
        backdropUrl: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : void 0),
        dubbedPtBr: false,
        languageLabel: "Anime \xB7 Buscar Dublado PT-BR",
        aiScore: clamp(Number(m.averageScore) || 85, 65, 98),
        aiVerdictPtBr: "Anime popular no cat\xE1logo \xB7 busca autom\xE1tica de trailer dublado PT-BR ao abrir.",
        posterSpec: buildPosterSpecDeterministic(title, "Anime", false),
        voterIds: [],
        votesCount: 0
      };
    }).filter((x) => Boolean(x));
    return {
      items,
      totalCount: Number(pageData?.pageInfo?.total || items.length),
      hasNextPage: Boolean(pageData?.pageInfo?.hasNextPage)
    };
  } catch {
    return { items: [], totalCount: 0, hasNextPage: false };
  }
}
var imdbLookupCache = /* @__PURE__ */ new Map();
async function resolveImdbIdForTitle(title, category = "Filme") {
  const cleanTitle = title.trim();
  if (!cleanTitle || category === "Ao Vivo") return null;
  const cacheKey = `${category}:${cleanTitle.toLowerCase()}`;
  const cached = imdbLookupCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.imdbId;
  }
  const type = category === "Filme" ? "movie" : "series";
  try {
    const res = await fetch(
      `https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(cleanTitle)}.json`,
      { signal: AbortSignal.timeout(3500) }
    );
    if (!res.ok) {
      imdbLookupCache.set(cacheKey, { imdbId: null, expiresAt: Date.now() + 10 * 60 * 1e3 });
      return null;
    }
    const json = await res.json();
    const normTarget = normalizeForStrictMatch(cleanTitle);
    const hit = (json.metas ?? []).find((m) => {
      const cand = normalizeForStrictMatch(String(m.name || ""));
      return Boolean(cand && normTarget && cand === normTarget);
    });
    const candidateId = String(hit?.imdb_id || hit?.id || "").trim();
    const validId = /^tt\d{5,}$/i.test(candidateId) ? candidateId : null;
    imdbLookupCache.set(cacheKey, { imdbId: validId, expiresAt: Date.now() + 6 * 60 * 60 * 1e3 });
    return validId;
  } catch {
    return null;
  }
}
var tmdbByImdbCache = /* @__PURE__ */ new Map();
async function resolveTmdbIdForImdb(imdbId, category = "Filme") {
  const cleanImdb = imdbId.trim();
  if (!/^tt\d{5,12}$/i.test(cleanImdb) || category === "Ao Vivo") return null;
  const type = category === "Filme" ? "movie" : "series";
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
      tmdbByImdbCache.set(cacheKey, { tmdbId: null, expiresAt: Date.now() + 10 * 60 * 1e3 });
      return null;
    }
    const json = await res.json();
    const rawTmdb = json.meta?.moviedb_id ? String(json.meta.moviedb_id).trim() : "";
    const validTmdb = /^\d{1,12}$/.test(rawTmdb) ? rawTmdb : null;
    tmdbByImdbCache.set(cacheKey, { tmdbId: validTmdb, expiresAt: Date.now() + 6 * 60 * 60 * 1e3 });
    return validTmdb;
  } catch {
    return null;
  }
}
async function fetchCinemetaAddonCatalog(options) {
  try {
    const types = options.category === "S\xE9rie" ? ["series"] : options.category === "Filme" ? ["movie"] : ["movie", "series"];
    const skip = Math.max(0, options.skip ?? 0);
    const q = options.query?.trim();
    const settled = await Promise.allSettled(
      types.map(async (t) => {
        const url = q ? `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(q)}.json` : `https://v3-cinemeta.strem.io/catalog/${t}/top/skip=${skip}.json`;
        const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
        if (!res.ok) return [];
        const json = await res.json();
        return (json.metas ?? []).slice(0, 24).map((m) => {
          const title = String(m.name || "").trim();
          const imdbId = String(m.imdb_id || m.id || "").trim();
          if (!title || !imdbId) return null;
          const validImdb = /^tt\d{5,}$/i.test(imdbId) ? imdbId : void 0;
          const rawTmdb = m.moviedb_id ? String(m.moviedb_id).trim() : "";
          const validTmdb = /^\d{1,12}$/.test(rawTmdb) ? rawTmdb : void 0;
          const cat = t === "series" ? "S\xE9rie" : "Filme";
          const yearRaw = String(m.year || m.releaseInfo || "").match(/\d{4}/)?.[0];
          const scoreRaw = Number(m.imdbRating || 0);
          return {
            id: `cm-${imdbId}`,
            title,
            imdbId: validImdb,
            tmdbId: validTmdb,
            category: cat,
            releaseYear: clamp(Number(yearRaw) || 2024, 1960, 2028),
            genre: (m.genres || []).slice(0, 2).join(" \xB7 ") || cat,
            synopsisPtBr: String(m.description || "").trim().slice(0, 300) || `${title} dispon\xEDvel no cat\xE1logo Cinemeta / SYNQ Cinema.`,
            trailerYoutubeId: "",
            isFullStream: Boolean(validImdb),
            coverImageUrl: m.poster || `https://images.metahub.space/poster/medium/${imdbId}/img`,
            backdropUrl: m.background || `https://images.metahub.space/background/medium/${imdbId}/img`,
            dubbedPtBr: false,
            languageLabel: validImdb ? "Cat\xE1logo Oficial \xB7 PT-BR / EN" : "PT-BR / EN",
            aiScore: scoreRaw > 0 ? clamp(Math.round(scoreRaw * 10), 68, 98) : 85,
            aiVerdictPtBr: "Trailer oficial e metadados p\xFAblicos \xB7 Sem necessidade de login.",
            posterSpec: buildPosterSpecDeterministic(title, cat, false),
            voterIds: [],
            votesCount: 0
          };
        }).filter((x) => Boolean(x));
      })
    );
    const out = [];
    for (const s of settled) {
      if (s.status === "fulfilled") out.push(...s.value);
    }
    return out;
  } catch {
    return [];
  }
}
async function fetchFreeNoLoginAddonCatalog(query) {
  const out = [];
  const q = (query || "").trim();
  const ytQueries = q ? [`${q} completo dublado pt br`, `${q} full movie official`] : ["filme completo dublado pt br oficial netmovies", "anime completo dublado pt br episodio 1"];
  await Promise.allSettled(
    ytQueries.map(async (searchQ, qIdx) => {
      try {
        const res = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(
            `${searchQ} -react -review -resumo -trailer -teaser`
          )}&hl=pt&gl=BR`,
          {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
              "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
            },
            signal: AbortSignal.timeout(4500)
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
              const oJson = await oRes.json();
              return { id, title: String(oJson.title || "").trim() };
            } catch {
              return null;
            }
          })
        );
        for (const v of verified) {
          if (!v || !v.title) continue;
          if (/\b(trailer|teaser|react|review|resumo|short)\b/i.test(v.title)) continue;
          const isAnime = qIdx === 1 || /\b(anime|epis[oó]dio|ep\s*1)\b/i.test(v.title);
          const category = isAnime ? "Anime" : "Filme";
          const dubbed = /\b(dublado|pt-br|portugu[eê]s|hd)\b/i.test(v.title) || qIdx === 0;
          out.push({
            id: `free-yt-${v.id}`,
            title: cleanTrailerTitle(v.title) || v.title.slice(0, 64),
            category,
            releaseYear: 2024,
            genre: isAnime ? "Anime Completo Gr\xE1tis" : "Filme Completo Gr\xE1tis",
            synopsisPtBr: "Reprodu\xE7\xE3o gratuita e p\xFAblica diretamente no SYNQ Cinema, sem necessidade de login externo.",
            trailerYoutubeId: v.id,
            isFullStream: true,
            coverImageUrl: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
            backdropUrl: `https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg`,
            dubbedPtBr: dubbed,
            languageLabel: dubbed ? "Completo Dublado PT-BR" : "Completo Gr\xE1tis",
            aiScore: 89,
            aiVerdictPtBr: "Exibi\xE7\xE3o completa gratuita sem login via Addon SYNQ.",
            posterSpec: buildPosterSpecDeterministic(v.title, category, dubbed),
            voterIds: [],
            votesCount: 0
          });
          if (out.length >= 16) break;
        }
      } catch {
      }
    })
  );
  if (!q) {
    const openDirectStreams = [
      {
        id: "arch-sintel-2010",
        title: "Sintel",
        category: "Filme",
        releaseYear: 2010,
        genre: "Fantasia \xB7 Anima\xE7\xE3o",
        synopsisPtBr: "Uma jovem guerreira percorre terras perigosas em busca de um drag\xE3o beb\xEA que criou como amigo.",
        trailerYoutubeId: "",
        directVideoUrl: "https://archive.org/download/Sintel/sintel-2048-stereo.mp4",
        isFullStream: true,
        coverImageUrl: "https://archive.org/services/img/Sintel",
        backdropUrl: "https://archive.org/services/img/Sintel",
        dubbedPtBr: false,
        languageLabel: "MP4 Direto \xB7 Sem Login",
        aiScore: 91,
        aiVerdictPtBr: "Anima\xE7\xE3o em alta defini\xE7\xE3o com reprodu\xE7\xE3o MP4 direta sem login.",
        posterSpec: buildPosterSpecDeterministic("Sintel", "Filme", false),
        voterIds: [],
        votesCount: 0
      },
      {
        id: "arch-tears-of-steel",
        title: "Tears of Steel",
        category: "Filme",
        releaseYear: 2012,
        genre: "Fic\xE7\xE3o Cient\xEDfica \xB7 A\xE7\xE3o",
        synopsisPtBr: "Em uma Amsterd\xE3 futurista, um grupo de cientistas e guerreiros tenta impedir uma revolta rob\xF3tica.",
        trailerYoutubeId: "",
        directVideoUrl: "https://archive.org/download/TearsOfSteel_2012/tears_of_steel_1080p.mp4",
        isFullStream: true,
        coverImageUrl: "https://archive.org/services/img/TearsOfSteel_2012",
        backdropUrl: "https://archive.org/services/img/TearsOfSteel_2012",
        dubbedPtBr: false,
        languageLabel: "MP4 1080p \xB7 Sem Login",
        aiScore: 88,
        aiVerdictPtBr: "Fic\xE7\xE3o cient\xEDfica em 1080p com reprodu\xE7\xE3o direta MP4 no SYNQ.",
        posterSpec: buildPosterSpecDeterministic("Tears of Steel", "Filme", false),
        voterIds: [],
        votesCount: 0
      },
      {
        id: "arch-elephants-dream",
        title: "Elephants Dream",
        category: "Filme",
        releaseYear: 2006,
        genre: "Sci-Fi \xB7 Anima\xE7\xE3o",
        synopsisPtBr: "Dois exploradores viajam pelo interior surreal de uma m\xE1quina viva gigantesca.",
        trailerYoutubeId: "",
        directVideoUrl: "https://archive.org/download/ElephantsDream/ed_1024.mp4",
        isFullStream: true,
        coverImageUrl: "https://archive.org/services/img/ElephantsDream",
        backdropUrl: "https://archive.org/services/img/ElephantsDream",
        dubbedPtBr: false,
        languageLabel: "MP4 Direto \xB7 Sem Login",
        aiScore: 85,
        aiVerdictPtBr: "Cl\xE1ssico aberto em MP4 direto sem login nem an\xFAncios.",
        posterSpec: buildPosterSpecDeterministic("Elephants Dream", "Filme", false),
        voterIds: [],
        votesCount: 0
      }
    ];
    out.push(...openDirectStreams);
  }
  return out;
}
async function fetchCinemetaOfficialTrailer(imdbId, category = "Filme", expectedTitle, expectedOriginalTitle) {
  if (!imdbId || !/^tt\d{5,}$/i.test(imdbId) || category === "Ao Vivo") return null;
  const typesToTry = category === "Filme" ? ["movie", "series"] : ["series", "movie"];
  for (const type of typesToTry) {
    try {
      const res = await fetch(`https://v3-cinemeta.strem.io/meta/${type}/${imdbId}.json`, {
        signal: AbortSignal.timeout(3500)
      });
      if (!res.ok) continue;
      const json = await res.json();
      const metaName = json.meta?.name;
      const rawList = [
        ...(json.meta?.trailers ?? []).map((t) => t.source),
        ...(json.meta?.trailerStreams ?? []).map((t) => t.ytId),
        json.meta?.trailer
      ];
      for (const rawId of rawList) {
        const ytId = extractYoutubeIdFromAny(rawId);
        if (!ytId) continue;
        const meta = await fetchYoutubeOembedMeta(ytId);
        if (!meta.ok || isVerticalYoutubeVideo(meta) || isUnofficialTrailerSource(meta.authorName, meta.title)) continue;
        if (meta.title && (expectedTitle || metaName) && !isRelevantTrailerTitle(
          meta.title,
          expectedTitle || metaName || "",
          expectedOriginalTitle || metaName
        )) {
          continue;
        }
        return ytId;
      }
    } catch {
    }
  }
  return null;
}
async function resolveYoutubeTrailerLive(query, preferDubbedPtBr = true, mode = "trailer", opts) {
  const category = opts?.category || "Filme";
  const cleanTitle = query.trim();
  const origQuery = (opts?.originalTitle || "").trim() || cleanTitle;
  const suffix = category === "Anime" ? "anime" : category === "S\xE9rie" ? "s\xE9rie" : category === "Ao Vivo" ? "ao vivo" : "filme";
  const cleanFilter = "-react -review -analise -explicado -resumo -gameplay -shorts -concept -fan";
  const queries = mode === "full" ? [
    { q: `${cleanTitle} completo dublado pt br ${cleanFilter} -trailer -teaser`, langTag: "full" },
    { q: `${cleanTitle} filme completo dublado ${cleanFilter} -trailer`, langTag: "full" },
    { q: `${origQuery} full movie official ${cleanFilter} -trailer`, langTag: "full" }
  ] : preferDubbedPtBr ? [
    { q: `"${cleanTitle}" ${suffix} trailer oficial dublado ${cleanFilter}`, langTag: "ptbr_dub" },
    { q: `"${cleanTitle}" ${suffix} trailer oficial legendado ${cleanFilter}`, langTag: "ptbr_leg" },
    category === "Anime" ? { q: `"${origQuery}" official trailer PV ${cleanFilter}`, langTag: "orig_jp" } : { q: `"${origQuery}" official trailer ${cleanFilter}`, langTag: "orig_en" }
  ] : [
    category === "Anime" ? { q: `"${origQuery}" official trailer PV ${cleanFilter}`, langTag: "orig_jp" } : { q: `"${origQuery}" official trailer ${cleanFilter}`, langTag: "orig_en" }
  ];
  for (let i = 0; i < queries.length; i += 1) {
    const entry = queries[i];
    if (mode === "trailer" && (entry.langTag === "orig_en" || entry.langTag === "orig_jp") && opts?.imdbId) {
      const officialFromImdb = await fetchCinemetaOfficialTrailer(
        opts.imdbId,
        category,
        cleanTitle,
        opts.originalTitle
      );
      if (officialFromImdb) {
        return {
          youtubeId: officialFromImdb,
          dubbedPtBr: false,
          languageLabel: category === "Anime" ? "Original Japon\xEAs c/ Legenda" : "Original (EN) c/ Legenda"
        };
      }
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const isPtQuery = entry.langTag === "ptbr_dub" || entry.langTag === "ptbr_leg" || entry.langTag === "full";
      const res = await fetch(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(entry.q)}${isPtQuery ? "&hl=pt&gl=BR" : "&hl=en&gl=US"}`,
        {
          signal: controller.signal,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept-Language": isPtQuery ? "pt-BR,pt;q=0.9,en;q=0.8" : "en-US,en;q=0.9,ja;q=0.8"
          }
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;
      const html = await res.text();
      const matches = [...html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)];
      const seenIds = /* @__PURE__ */ new Set();
      const rawIds = [];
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
            if (!meta.ok || isVerticalYoutubeVideo(meta)) return null;
            const titleLower = String(meta.title || "").toLowerCase();
            if (mode === "trailer" && (titleLower.includes("#shorts") || titleLower.includes("/shorts/") || titleLower.includes("youtube shorts"))) {
              return null;
            }
            const channelScore = scoreOfficialTrailerMeta(
              meta.authorName,
              meta.title,
              category,
              mode,
              cleanTitle,
              opts?.originalTitle
            );
            return {
              id,
              title: meta.title || "",
              authorName: meta.authorName || "",
              score: channelScore
            };
          })
        );
        const validScored = checks.filter((c) => Boolean(c && c.score > 0)).sort((a, b) => b.score - a.score);
        const minAcceptScore = mode === "trailer" ? 180 : 0;
        const best = validScored.find((c) => c.score >= minAcceptScore);
        if (best) {
          const hasDubWord = /\b(dublado|áudio\s*pt|pt-br|versão\s*brasileira)\b/i.test(
            `${best.title} ${best.authorName}`
          );
          const isDub = entry.langTag === "ptbr_dub" && (hasDubWord || OFFICIAL_PTBR_CHANNEL_RE.test(best.authorName));
          const label = mode === "full" ? isDub ? "Completo Dublado PT-BR" : "Completo Gr\xE1tis" : entry.langTag === "ptbr_dub" || entry.langTag === "ptbr_leg" ? isDub ? "Original Dublado PT-BR" : "Original Legendado PT-BR" : category === "Anime" ? "Original Japon\xEAs c/ Legenda" : "Original (EN) c/ Legenda";
          return { youtubeId: best.id, dubbedPtBr: isDub, languageLabel: label };
        }
      }
    } catch {
    }
  }
  if (mode === "trailer" && opts?.imdbId) {
    const officialFromImdb = await fetchCinemetaOfficialTrailer(
      opts.imdbId,
      category,
      cleanTitle,
      opts.originalTitle
    );
    if (officialFromImdb) {
      return {
        youtubeId: officialFromImdb,
        dubbedPtBr: false,
        languageLabel: category === "Anime" ? "Original Japon\xEAs c/ Legenda" : "Original (EN) c/ Legenda"
      };
    }
  }
  return { youtubeId: null, dubbedPtBr: false };
}
function getGeminiStatus(err) {
  const errObj = err;
  if (typeof errObj?.status === "number" && errObj.status >= 400) return errObj.status;
  if (typeof errObj?.code === "number" && errObj.code >= 400) return errObj.code;
  const msg = String(errObj?.message || "");
  if (msg.includes("503") || msg.includes("UNAVAILABLE")) return 503;
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) return 429;
  if (msg.includes("400") || msg.includes("403")) return 400;
  return 502;
}
async function generateCinemaWithRetry(ai, buildParams) {
  const models = ["gemini-4-hydrogen", "gemini-4-hydrogen", "gemini-2.5-flash"];
  let lastErr;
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
function buildEmptyCinemaState() {
  const now = Date.now();
  return {
    roundNumber: 1,
    roundStartedAt: now,
    roundEndsAt: now + CINEMA_ROUND_MS,
    curating: false,
    lastCuratedAt: 0,
    aiCuratorNotePtBr: "",
    nowScreening: null,
    screeningStartedAt: 0,
    watchPartyRoomId: CINEMA_WATCH_PARTY_ROOM_ID,
    candidates: [],
    history: []
  };
}
function buildWatchPartySyncFromScreening(screening) {
  if (!screening) return null;
  return {
    roomId: CINEMA_WATCH_PARTY_ROOM_ID,
    title: `SYNQ Cinema \xB7 ${screening.title}`,
    videoUrl: `https://www.youtube.com/watch?v=${screening.trailerYoutubeId}`,
    playing: true,
    currentTime: 0,
    roomShutdown: false,
    updatedAt: Date.now()
  };
}
function pickRoundWinner(state) {
  if (!state.candidates.length) return state.nowScreening;
  const sorted = [...state.candidates].sort((a, b) => {
    if (b.votesCount !== a.votesCount) return b.votesCount - a.votesCount;
    if (state.nowScreening) {
      if (a.id === state.nowScreening.id && b.id !== state.nowScreening.id) return 1;
      if (b.id === state.nowScreening.id && a.id !== state.nowScreening.id) return -1;
    }
    return b.aiScore - a.aiScore;
  });
  return sorted[0] ?? null;
}
function advanceCinemaRoundInState(state) {
  const now = Date.now();
  if (!state.candidates.length) {
    return {
      nextState: {
        ...state,
        roundStartedAt: now,
        roundEndsAt: now + CINEMA_ROUND_MS
      },
      changedScreening: false
    };
  }
  const winner = pickRoundWinner(state);
  const previousScreeningId = state.nowScreening?.id;
  const resetCandidates = state.candidates.map((c) => ({
    ...c,
    voterIds: [],
    votesCount: 0
  }));
  const historyEntry = winner ? {
    roundNumber: state.roundNumber,
    winnerId: winner.id,
    winnerTitle: winner.title,
    category: winner.category,
    trailerYoutubeId: winner.trailerYoutubeId,
    endedAt: now,
    votes: winner.votesCount
  } : null;
  const nextState = {
    ...state,
    roundNumber: state.roundNumber + 1,
    roundStartedAt: now,
    roundEndsAt: now + CINEMA_ROUND_MS,
    nowScreening: winner ? { ...winner } : state.nowScreening,
    screeningStartedAt: winner ? now : state.screeningStartedAt,
    candidates: resetCandidates,
    history: historyEntry ? [historyEntry, ...state.history].slice(0, 12) : state.history
  };
  return {
    nextState,
    changedScreening: Boolean(winner && winner.id !== previousScreeningId) || Boolean(winner)
  };
}
function applyVoteToCinemaState(state, candidateId, userId) {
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
    candidates: nextCandidates
  };
}
function tickCinemaStateSync(state) {
  if (!state.candidates.length) {
    return { state, advanced: false };
  }
  if (Date.now() >= state.roundEndsAt) {
    const { nextState, changedScreening } = advanceCinemaRoundInState(state);
    return { state: nextState, advanced: changedScreening || true };
  }
  return { state, advanced: false };
}
var LIVE_TV_QUERY_GROUPS = [
  {
    group: "Desenhos Infantis",
    query: "desenho animado infantil dublado pt br ao vivo 24h",
    genre: "Desenhos Infantis \xB7 24h",
    motif: "fantasy"
  },
  {
    group: "Animes 24h",
    query: "anime dublado pt br ao vivo 24 horas",
    genre: "Animes 24h \xB7 PT-BR",
    motif: "mecha"
  },
  {
    group: "Filmes ao Vivo",
    query: "filme completo dublado pt br ao vivo 24h",
    genre: "Filmes 24h \xB7 PT-BR",
    motif: "crimson"
  },
  {
    group: "M\xFAsica & Lo-Fi",
    query: "lofi hip hop radio beats relax ao vivo",
    genre: "M\xFAsica 24h \xB7 Radio",
    motif: "cyber"
  },
  {
    group: "Not\xEDcias ao Vivo",
    query: "noticias brasil ao vivo agora",
    genre: "Jornalismo 24h \xB7 BR",
    motif: "noir"
  }
];
var liveTvCache = null;
async function fetchLiveTvChannelsCatalog(query) {
  const cleanQ = (query || "").trim();
  if (!cleanQ && liveTvCache && liveTvCache.expiresAt > Date.now()) {
    return liveTvCache.items;
  }
  const groupsToFetch = cleanQ ? [{ group: "Canal ao Vivo", query: `${cleanQ} ao vivo pt br`, genre: "Ao Vivo \xB7 PT-BR", motif: "cyber" }] : LIVE_TV_QUERY_GROUPS;
  const out = [];
  const seenYt = /* @__PURE__ */ new Set();
  await Promise.allSettled(
    groupsToFetch.map(async (grp) => {
      try {
        const res = await fetch(
          `https://www.youtube.com/results?search_query=${encodeURIComponent(grp.query)}&sp=EgJAAQ%3D%3D&hl=pt&gl=BR`,
          {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
              "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
            },
            signal: AbortSignal.timeout(4500)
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
              const oJson = await oRes.json();
              return {
                id,
                title: String(oJson.title || "").trim(),
                author: String(oJson.author_name || "").trim()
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
            title: item.title.replace(/\s*\|\s*AO VIVO.*$/i, "").slice(0, 70),
            category: "Ao Vivo",
            releaseYear: (/* @__PURE__ */ new Date()).getFullYear(),
            genre: grp.genre,
            synopsisPtBr: `Transmiss\xE3o ao vivo (${grp.group})${item.author ? ` \xB7 Canal: ${item.author}` : ""}. Reprodu\xE7\xE3o direta dentro do app SYNQ sem login.`,
            trailerYoutubeId: item.id,
            isFullStream: true,
            isLiveChannel: true,
            liveChannelGroup: grp.group,
            coverImageUrl: `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
            backdropUrl: `https://i.ytimg.com/vi/${item.id}/maxresdefault.jpg`,
            dubbedPtBr: true,
            languageLabel: `AO VIVO \xB7 ${grp.group}`,
            aiScore: 93,
            aiVerdictPtBr: `Canal ${grp.group} transmitindo ao vivo no SYNQ TV.`,
            posterSpec: {
              primaryColor: "#0A0F1F",
              secondaryColor: "#050507",
              accentColor: "#EF4444",
              motif: grp.motif,
              taglinePtBr: "NO AR 24H \xB7 AO VIVO",
              badgeLabelPtBr: "AO VIVO"
            },
            voterIds: [],
            votesCount: 0
          });
          if (addedInGroup >= 3) break;
        }
      } catch {
      }
    })
  );
  const archiveFallbackChannels = [
    {
      id: "live-pub-cartoons",
      title: "Canal Retr\xF4 Desenhos Cl\xE1ssicos 24h (PT-BR / Open)",
      category: "Ao Vivo",
      releaseYear: 2026,
      genre: "Desenhos Infantis \xB7 Cl\xE1ssicos",
      synopsisPtBr: "Maratona gratuita de desenhos animados cl\xE1ssicos de dom\xEDnio p\xFAblico sem necessidade de login.",
      trailerYoutubeId: "",
      directVideoUrl: "https://archive.org/download/Popeye_for_President/Popeye_for_President_512kb.mp4",
      isFullStream: true,
      isLiveChannel: true,
      liveChannelGroup: "Desenhos Infantis",
      coverImageUrl: "https://archive.org/services/img/Popeye_for_President",
      backdropUrl: "https://archive.org/services/img/Popeye_for_President",
      dubbedPtBr: false,
      languageLabel: "AO VIVO \xB7 Desenhos Infantis",
      aiScore: 90,
      aiVerdictPtBr: "Canal infantil aberto em streaming direto MP4 sem login.",
      posterSpec: {
        primaryColor: "#1E1B4B",
        secondaryColor: "#050507",
        accentColor: "#38BDF8",
        motif: "fantasy",
        taglinePtBr: "DESENHOS CL\xC1SSICOS NO AR",
        badgeLabelPtBr: "INFANTIL 24H"
      },
      voterIds: [],
      votesCount: 0
    },
    {
      id: "live-pub-scifi",
      title: "SYNQ Cine Sci-Fi & Terror Cl\xE1ssico (Streaming Direto)",
      category: "Ao Vivo",
      releaseYear: 2026,
      genre: "Filmes ao Vivo \xB7 Dom\xEDnio P\xFAblico",
      synopsisPtBr: "Sess\xE3o cont\xEDnua gratuita de filmes cult completos direto no player nativo SYNQ.",
      trailerYoutubeId: "",
      directVideoUrl: "https://archive.org/download/night_of_the_living_dead/night_of_the_living_dead_512kb.mp4",
      isFullStream: true,
      isLiveChannel: true,
      liveChannelGroup: "Filmes ao Vivo",
      coverImageUrl: "https://archive.org/services/img/night_of_the_living_dead",
      backdropUrl: "https://archive.org/services/img/night_of_the_living_dead",
      dubbedPtBr: false,
      languageLabel: "AO VIVO \xB7 Filmes",
      aiScore: 89,
      aiVerdictPtBr: "Sess\xE3o cont\xEDnua de filmes sem an\xFAncios invasivos.",
      posterSpec: {
        primaryColor: "#2A0810",
        secondaryColor: "#050507",
        accentColor: "#F43F5E",
        motif: "crimson",
        taglinePtBr: "CINE CULT AO VIVO",
        badgeLabelPtBr: "FILMES 24H"
      },
      voterIds: [],
      votesCount: 0
    }
  ];
  const finalChannels = out.length > 0 ? [...out, ...archiveFallbackChannels] : archiveFallbackChannels;
  if (!cleanQ && finalChannels.length > 0) {
    liveTvCache = { key: "default", items: finalChannels, expiresAt: Date.now() + 8 * 60 * 1e3 };
  }
  return finalChannels;
}
async function buildDeterministicCurationCandidates(combinedSeeds, previousVotesByTitle) {
  const chosenSeeds = [];
  const usedTitles = /* @__PURE__ */ new Set();
  const categoriesNeeded = [
    { cat: "Filme", limit: 3 },
    { cat: "S\xE9rie", limit: 3 },
    { cat: "Anime", limit: 3 }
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
    chosenSeeds.slice(0, 9).map(async (seed, idx) => {
      const cat = seed.suggestedCategory === "Anime" || seed.suggestedCategory === "S\xE9rie" ? seed.suggestedCategory : "Filme";
      let ytId = extractYoutubeIdFromAny(seed.trailerYoutubeId) || "";
      if (ytId) {
        const meta = await fetchYoutubeOembedMeta(ytId);
        if (!meta.ok || isVerticalYoutubeVideo(meta) || isUnofficialTrailerSource(meta.authorName, meta.title)) {
          ytId = "";
        }
      }
      const imdbId = await resolveImdbIdForTitle(seed.originalTitle || seed.title, cat).catch(() => null);
      if (!ytId) {
        const res = await resolveYoutubeTrailerLive(seed.title, true, "trailer", {
          originalTitle: seed.originalTitle,
          category: cat,
          imdbId
        });
        ytId = res.youtubeId || "";
      }
      if (!ytId && !imdbId) return null;
      const dubbedPtBr = Boolean(seed.source.includes("Dublado"));
      const voterIds = previousVotesByTitle.get(seed.title.toLowerCase()) ?? [];
      return {
        id: slugifyId(seed.title, cat, idx),
        title: seed.title,
        originalTitle: seed.originalTitle,
        imdbId: imdbId || void 0,
        category: cat,
        releaseYear: clamp(Number(seed.year) || 2025, 2e3, 2028),
        genre: String(seed.genres || cat).slice(0, 44),
        synopsisPtBr: String(seed.synopsis || "").slice(0, 320) || `${seed.title} selecionado automaticamente pela curadoria SYNQ Cinema.`,
        trailerYoutubeId: ytId,
        isFullStream: Boolean(imdbId),
        coverImageUrl: (seed.coverImageUrl && !seed.coverImageUrl.includes("ytimg.com") ? seed.coverImageUrl : void 0) || (imdbId ? `https://images.metahub.space/poster/medium/${imdbId}/img` : ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : seed.coverImageUrl),
        backdropUrl: (seed.backdropUrl && !seed.backdropUrl.includes("ytimg.com") ? seed.backdropUrl : void 0) || (imdbId ? `https://images.metahub.space/background/medium/${imdbId}/img` : ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : seed.coverImageUrl),
        watchOffers: seed.watchOffers,
        dubbedPtBr,
        languageLabel: dubbedPtBr ? "Dublado PT-BR" : "Oficial PT-BR",
        aiScore: clamp(94 - idx, 82, 97),
        aiVerdictPtBr: dubbedPtBr ? "Curadoria IA gratuita \xB7 Destaque com \xE1udio/trailer PT-BR e player HD." : "Curadoria IA gratuita \xB7 Lan\xE7amento popular selecionado automaticamente.",
        posterSpec: buildPosterSpecDeterministic(seed.title, cat, dubbedPtBr),
        voterIds,
        votesCount: voterIds.length
      };
    })
  );
  return out.filter((c) => Boolean(c));
}
async function runAutonomousCinemaCuration(existingState, forceRefresh = false) {
  if (inFlightCuration) {
    return inFlightCuration;
  }
  const baseState = existingState ?? buildEmptyCinemaState();
  if (!forceRefresh && baseState.candidates.length >= 6 && Date.now() - baseState.lastCuratedAt < 5 * 60 * 1e3) {
    return { state: baseState, status: 200 };
  }
  const runPromise = (async () => {
    try {
      const [jwSeeds, anilistSeeds, youtubeSeeds] = await Promise.all([
        fetchJustWatchBrazilCatalog({ category: "all", first: 14 }),
        fetchAnilistTrendingAnimes(),
        fetchYoutubeOfficialChannelFeeds()
      ]);
      const jwAsSeeds = jwSeeds.items.filter((it) => Boolean(it.trailerYoutubeId)).map((it) => ({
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
        source: it.dubbedPtBr ? "JustWatch BR (Dublado PT-BR)" : "JustWatch BR"
      }));
      let combinedSeeds = [...jwAsSeeds, ...youtubeSeeds, ...anilistSeeds];
      if (combinedSeeds.length < 4) {
        const cmFallback = await fetchCinemetaAddonCatalog({ category: "all", skip: 0 });
        const cmSeeds = cmFallback.slice(0, 9).map((c) => ({
          title: c.title,
          suggestedCategory: c.category,
          year: c.releaseYear,
          genres: c.genre,
          synopsis: c.synopsisPtBr,
          trailerYoutubeId: c.trailerYoutubeId,
          coverImageUrl: c.coverImageUrl,
          backdropUrl: c.backdropUrl,
          source: "Cinemeta Addon"
        }));
        combinedSeeds = [...combinedSeeds, ...cmSeeds];
      }
      const seedByYoutubeId = /* @__PURE__ */ new Map();
      for (const s of combinedSeeds) {
        if (s.trailerYoutubeId && !seedByYoutubeId.has(s.trailerYoutubeId)) {
          seedByYoutubeId.set(s.trailerYoutubeId, s);
        }
      }
      const previousVotesByTitle = new Map(
        baseState.candidates.map((c) => [c.title.toLowerCase(), c.voterIds])
      );
      let candidates = [];
      let aiCuratorNotePtBr = "";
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
            synopsis: s.synopsis.slice(0, 160)
          }));
          const structuredPrompt = `Voc\xEA \xE9 o Curador e Diretor de Arte do SYNQ Cinema (Brasil).
Monte a programa\xE7\xE3o oficial da pr\xF3xima rodada de vota\xE7\xE3o com EXATAMENTE 9 lan\xE7amentos reais recentes/populares com prefer\xEAncia por t\xEDtulos e trailers DUBLADOS EM PT-BR:
- 3 com category="Filme"
- 3 com category="S\xE9rie"
- 3 com category="Anime"

Base ao vivo de trailers e estreias capturados agora (${compactSeeds.length} itens reais, priorizando JustWatch Brasil Dublado PT-BR + AniList + Est\xFAdios):
${JSON.stringify(compactSeeds)}

Regras obrigat\xF3rias:
1. Priorize selecionar os t\xEDtulos da base acima marcados com "Dublado PT-BR" preservando o exato "trailerYoutubeId" de 11 caracteres e "coverImageUrl" correspondentes. Use os t\xEDtulos em Portugu\xEAs do Brasil!
2. Todos os textos em Portugu\xEAs do Brasil naturais e envolventes: "genre" curto (ex: "Fic\xE7\xE3o Cient\xEDfica \xB7 A\xE7\xE3o"), "synopsisPtBr" em 1-2 frases atraentes, "aiVerdictPtBr" curto explicando o destaque, "posterSpec.taglinePtBr" curta de impacto (at\xE9 6 palavras) e "posterSpec.badgeLabelPtBr" (ex: "Dublado PT-BR", "Estreia 2026", "Em Alta").
3. Em "posterSpec", crie dire\xE7\xE3o de arte cinematogr\xE1fica \xFAnica por t\xEDtulo: primaryColor, secondaryColor e accentColor em hex #RRGGBB escuros/contrastantes e motif entre: "cyber", "cosmic", "noir", "crimson", "mecha", "fantasy".
4. "aiScore" inteiro entre 80 e 98.`;
          const jsonResponse = await generateCinemaWithRetry(ai, (model) => ({
            model,
            contents: structuredPrompt,
            config: {
              ...model.includes("hydrogen") ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {},
              systemInstruction: "Voc\xEA \xE9 o curador aut\xF4nomo do SYNQ Cinema no Brasil. Responda estritamente no schema JSON solicitado, sempre em Portugu\xEAs do Brasil e priorizando vers\xF5es dubladas.",
              responseMimeType: "application/json",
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
                            badgeLabelPtBr: { type: Type.STRING }
                          },
                          required: [
                            "primaryColor",
                            "secondaryColor",
                            "accentColor",
                            "motif",
                            "taglinePtBr",
                            "badgeLabelPtBr"
                          ]
                        }
                      },
                      required: [
                        "title",
                        "category",
                        "releaseYear",
                        "genre",
                        "synopsisPtBr",
                        "trailerYoutubeId",
                        "aiScore",
                        "aiVerdictPtBr",
                        "posterSpec"
                      ]
                    }
                  }
                },
                required: ["aiCuratorNotePtBr", "items"]
              }
            }
          }));
          const rawJson = (jsonResponse.text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
          if (rawJson) {
            const parsed = JSON.parse(rawJson);
            aiCuratorNotePtBr = String(parsed.aiCuratorNotePtBr || "").trim();
            const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
            const resolvedCandidates = await Promise.all(
              rawItems.slice(0, 9).map(async (item, idx) => {
                const title = String(item.title || "").trim();
                if (!title) return null;
                const rawCat = String(item.category || "Filme").toLowerCase();
                const category = rawCat.includes("anime") ? "Anime" : rawCat.includes("s\xE9r") || rawCat.includes("ser") ? "S\xE9rie" : "Filme";
                const parsedYt = extractYoutubeIdFromAny(item.trailerYoutubeId);
                const exactSeed = (parsedYt ? seedByYoutubeId.get(parsedYt) : void 0) || combinedSeeds.find(
                  (s) => s.title.toLowerCase() === title.toLowerCase() || s.originalTitle && s.originalTitle.toLowerCase() === title.toLowerCase()
                );
                let ytId = parsedYt || exactSeed?.trailerYoutubeId || "";
                let dubbedPtBr = Boolean(exactSeed?.source.includes("Dublado"));
                const origTitle = typeof item.originalTitle === "string" && item.originalTitle.trim() ? item.originalTitle.trim() : exactSeed?.originalTitle;
                if (ytId) {
                  const ytMeta = await fetchYoutubeOembedMeta(ytId);
                  if (!ytMeta.ok || isVerticalYoutubeVideo(ytMeta) || isUnofficialTrailerSource(ytMeta.authorName, ytMeta.title) || ytMeta.title && !isRelevantTrailerTitle(ytMeta.title, title, origTitle)) {
                    ytId = "";
                  }
                }
                if (!ytId) {
                  const liveRes = await resolveYoutubeTrailerLive(title, true, "trailer", {
                    originalTitle: origTitle,
                    category
                  });
                  ytId = liveRes.youtubeId || "";
                  dubbedPtBr = liveRes.dubbedPtBr;
                }
                const imdbId = await resolveImdbIdForTitle(
                  typeof item.originalTitle === "string" && item.originalTitle.trim() ? item.originalTitle.trim() : exactSeed?.originalTitle || title,
                  category
                ).catch(() => null);
                if (!ytId && !imdbId) return null;
                const posterRaw = item.posterSpec || {};
                const voterIds = previousVotesByTitle.get(title.toLowerCase()) ?? [];
                const explicitCover = typeof item.coverImageUrl === "string" && item.coverImageUrl.startsWith("http") ? item.coverImageUrl : void 0;
                return {
                  id: slugifyId(title, category, idx),
                  title,
                  originalTitle: typeof item.originalTitle === "string" && item.originalTitle.trim() ? item.originalTitle.trim() : exactSeed?.originalTitle,
                  imdbId: imdbId || void 0,
                  category,
                  releaseYear: clamp(Math.round(Number(item.releaseYear) || 2026), 2020, 2028),
                  genre: String(item.genre || exactSeed?.genres || category).slice(0, 44),
                  synopsisPtBr: String(item.synopsisPtBr || exactSeed?.synopsis || "").slice(0, 320),
                  trailerYoutubeId: ytId,
                  isFullStream: Boolean(imdbId),
                  coverImageUrl: (explicitCover && !explicitCover.includes("ytimg.com") ? explicitCover : void 0) || (exactSeed?.coverImageUrl && !exactSeed.coverImageUrl.includes("ytimg.com") ? exactSeed.coverImageUrl : void 0) || (imdbId ? `https://images.metahub.space/poster/medium/${imdbId}/img` : void 0) || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : explicitCover),
                  backdropUrl: (exactSeed?.backdropUrl && !exactSeed.backdropUrl.includes("ytimg.com") ? exactSeed.backdropUrl : void 0) || (imdbId ? `https://images.metahub.space/background/medium/${imdbId}/img` : void 0) || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : exactSeed?.coverImageUrl),
                  watchOffers: exactSeed?.watchOffers,
                  dubbedPtBr,
                  languageLabel: dubbedPtBr ? "Dublado PT-BR" : "Oficial PT-BR",
                  aiScore: clamp(Math.round(Number(item.aiScore) || 88), 75, 99),
                  aiVerdictPtBr: String(item.aiVerdictPtBr || "Selecionado pela IA gratuita SYNQ."),
                  posterSpec: {
                    primaryColor: sanitizeHexColor(posterRaw.primaryColor, "#0F172A"),
                    secondaryColor: sanitizeHexColor(posterRaw.secondaryColor, "#050507"),
                    accentColor: sanitizeHexColor(posterRaw.accentColor, "#00D18F"),
                    motif: sanitizeMotif(posterRaw.motif, category),
                    taglinePtBr: String(posterRaw.taglinePtBr || "Estreia em vota\xE7\xE3o SYNQ").slice(0, 64),
                    badgeLabelPtBr: String(posterRaw.badgeLabelPtBr || (dubbedPtBr ? "Dublado PT-BR" : "Estreia 2026")).slice(0, 24)
                  },
                  voterIds,
                  votesCount: voterIds.length
                };
              })
            );
            candidates = resolvedCandidates.filter((c) => Boolean(c));
          }
        } catch {
        }
      }
      if (candidates.length === 0) {
        candidates = await buildDeterministicCurationCandidates(combinedSeeds, previousVotesByTitle);
      }
      if (candidates.length === 0) {
        const liveFallback = await fetchLiveTvChannelsCatalog();
        candidates = liveFallback.slice(0, 6);
      }
      const now = Date.now();
      const sortedByVotes = [...candidates].sort((a, b) => b.votesCount - a.votesCount || b.aiScore - a.aiScore);
      const keepScreening = baseState.nowScreening && Date.now() - baseState.screeningStartedAt < CINEMA_ROUND_MS && !forceRefresh;
      const nextScreening = keepScreening ? baseState.nowScreening : sortedByVotes[0] || null;
      const nextState = {
        roundNumber: baseState.roundNumber || 1,
        roundStartedAt: baseState.roundStartedAt || now,
        roundEndsAt: baseState.roundEndsAt && baseState.roundEndsAt > now && !forceRefresh ? baseState.roundEndsAt : now + CINEMA_ROUND_MS,
        curating: false,
        lastCuratedAt: now,
        aiCuratorNotePtBr: aiCuratorNotePtBr || "Curadoria aut\xF4noma ativa com estreias em PT-BR, player HD via addon integrado e transmiss\xE3o ao vivo do mais votado.",
        nowScreening: nextScreening,
        screeningStartedAt: keepScreening ? baseState.screeningStartedAt : now,
        watchPartyRoomId: CINEMA_WATCH_PARTY_ROOM_ID,
        candidates,
        history: baseState.history || []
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
            aiCuratorNotePtBr: "Canais ao vivo e programa\xE7\xE3o comunit\xE1ria carregados no modo aut\xF4nomo SYNQ.",
            nowScreening: baseState.nowScreening || liveFallback[0],
            screeningStartedAt: baseState.screeningStartedAt || now,
            candidates: baseState.candidates.length > 0 ? baseState.candidates : liveFallback.slice(0, 6)
          }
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
async function fetchCinemaCatalog(options) {
  const category = options.category || "all";
  const query = (options.query || "").trim();
  const page = Math.max(1, Number(options.page) || 1);
  const dubbedOnly = Boolean(options.dubbedOnly);
  if (category === "Ao Vivo") {
    const channels = await fetchLiveTvChannelsCatalog(query);
    return {
      items: channels,
      totalCount: channels.length,
      hasNextPage: false,
      page
    };
  }
  if (category === "Gr\xE1tis") {
    const freeItems = await fetchFreeNoLoginAddonCatalog(query);
    return {
      items: freeItems,
      totalCount: freeItems.length + 1200,
      hasNextPage: false,
      page
    };
  }
  if (category === "Anime") {
    const anilist = await fetchAnilistCatalogPage({ query, page, perPage: 20 });
    return {
      items: anilist.items,
      totalCount: anilist.totalCount || 2e4,
      hasNextPage: anilist.hasNextPage,
      page
    };
  }
  const shouldFetchJustWatch = page === 1 || Boolean(options.cursor);
  const [jwRes, cinemetaItems, anilistRes] = await Promise.all([
    shouldFetchJustWatch ? fetchJustWatchBrazilCatalog({
      query,
      category,
      cursor: options.cursor,
      first: category === "all" ? 18 : 24
    }) : Promise.resolve({ items: [], totalCount: 65e3, hasNextPage: false, endCursor: void 0 }),
    fetchCinemetaAddonCatalog({
      query,
      category,
      skip: (page - 1) * 24
    }),
    category === "all" ? fetchAnilistCatalogPage({ query, page, perPage: 10 }) : Promise.resolve({ items: [], totalCount: 0, hasNextPage: false })
  ]);
  const merged = [];
  const seen = /* @__PURE__ */ new Set();
  const rawList = category === "all" ? [...jwRes.items, ...cinemetaItems, ...anilistRes.items] : [...jwRes.items, ...cinemetaItems];
  const sorted = [...rawList].sort((a, b) => Number(Boolean(b.dubbedPtBr)) - Number(Boolean(a.dubbedPtBr)));
  for (const item of sorted) {
    const k = `${item.category}:${item.title.toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (dubbedOnly && !item.dubbedPtBr && category !== "all") continue;
    merged.push(item);
  }
  return {
    items: merged.length > 0 ? merged : rawList,
    totalCount: Math.max(
      jwRes.totalCount + (category === "all" ? anilistRes.totalCount : 0),
      65e3
    ),
    hasNextPage: jwRes.hasNextPage || anilistRes.hasNextPage || cinemetaItems.length >= 8,
    nextCursor: jwRes.endCursor,
    page
  };
}
async function resolveCinemaTrailerLive(options) {
  const title = String(options.title || "").trim();
  const category = options.category || "Filme";
  const mode = options.mode === "full" ? "full" : "trailer";
  const existing = extractYoutubeIdFromAny(options.existingYoutubeId);
  let effectiveOriginalTitle = options.originalTitle;
  let jwHit;
  if (mode === "trailer" && category !== "Ao Vivo") {
    const jwLookup = await fetchJustWatchBrazilCatalog({
      query: title,
      category,
      first: 5
    }).catch(() => ({ items: [] }));
    const normTarget = normalizeForStrictMatch(title);
    const normOrig = effectiveOriginalTitle ? normalizeForStrictMatch(effectiveOriginalTitle) : "";
    jwHit = jwLookup.items.find((it) => {
      const itTitle = normalizeForStrictMatch(it.title);
      const itOrig = it.originalTitle ? normalizeForStrictMatch(it.originalTitle) : "";
      return normTarget && (itTitle === normTarget || itOrig === normTarget) || normOrig && (itTitle === normOrig || itOrig === normOrig);
    });
    if (!effectiveOriginalTitle && jwHit?.originalTitle) {
      effectiveOriginalTitle = jwHit.originalTitle;
    }
  }
  const seedImdb = options.existingImdbId || jwHit?.imdbId;
  const seedTmdb = (options.existingTmdbId && /^\d{1,12}$/.test(options.existingTmdbId) ? options.existingTmdbId : void 0) || jwHit?.tmdbId;
  const imdbPromise = seedImdb ? Promise.resolve(seedImdb) : resolveImdbIdForTitle(effectiveOriginalTitle || title, category).then(
    (hit) => hit || (effectiveOriginalTitle ? resolveImdbIdForTitle(title, category) : null)
  );
  const tmdbPromise = seedTmdb ? Promise.resolve(seedTmdb) : imdbPromise.then((id) => id ? resolveTmdbIdForImdb(id, category) : null);
  const [existingMeta, imdbId, tmdbId] = await Promise.all([
    existing ? fetchYoutubeOembedMeta(existing) : Promise.resolve({ ok: false }),
    imdbPromise,
    tmdbPromise
  ]);
  const existingIsOfficialAndRelevant = Boolean(
    existing && existingMeta.ok && !isVerticalYoutubeVideo(existingMeta) && !isUnofficialTrailerSource(existingMeta.authorName, existingMeta.title) && (!existingMeta.title || isRelevantTrailerTitle(existingMeta.title, title, effectiveOriginalTitle))
  );
  const existingIsPtBr = Boolean(
    existingMeta.ok && (OFFICIAL_PTBR_CHANNEL_RE.test(existingMeta.authorName || "") || /\b(dublado|portugu[eê]s|pt-br|brasil|legendado)\b/i.test(
      `${existingMeta.authorName || ""} ${existingMeta.title || ""}`
    ))
  );
  if (existingIsOfficialAndRelevant && !options.forceReplace && mode === "trailer" && (options.preferDubbed === false || existingIsPtBr)) {
    return {
      youtubeId: existing,
      imdbId,
      tmdbId,
      dubbedPtBr: existingIsPtBr && /\b(dublado|brasil)\b/i.test(`${existingMeta.authorName || ""} ${existingMeta.title || ""}`),
      languageLabel: existingIsPtBr ? "Trailer Oficial PT-BR" : "Trailer Oficial"
    };
  }
  if (jwHit?.trailerYoutubeId && mode === "trailer" && !options.forceReplace) {
    const jwMeta = await fetchYoutubeOembedMeta(jwHit.trailerYoutubeId);
    if (jwMeta.ok && !isVerticalYoutubeVideo(jwMeta) && !isUnofficialTrailerSource(jwMeta.authorName, jwMeta.title) && (!jwMeta.title || isRelevantTrailerTitle(jwMeta.title, title, effectiveOriginalTitle))) {
      return {
        youtubeId: jwHit.trailerYoutubeId,
        imdbId,
        tmdbId,
        dubbedPtBr: Boolean(jwHit.dubbedPtBr),
        languageLabel: jwHit.languageLabel || "Trailer Oficial BR",
        coverImageUrl: jwHit.coverImageUrl,
        backdropUrl: jwHit.backdropUrl
      };
    }
  }
  const [live, itunes] = await Promise.all([
    resolveYoutubeTrailerLive(
      title,
      options.preferDubbed !== false,
      mode,
      {
        originalTitle: effectiveOriginalTitle,
        category,
        imdbId
      }
    ),
    mode === "trailer" && category === "Filme" ? fetchItunesBrPreviewMp4(title) : Promise.resolve({})
  ]);
  if (live.youtubeId) {
    return {
      youtubeId: live.youtubeId,
      imdbId,
      tmdbId,
      directVideoUrl: itunes.previewUrl,
      isFullStream: mode === "full" || Boolean(imdbId || tmdbId),
      dubbedPtBr: live.dubbedPtBr,
      languageLabel: live.languageLabel || (mode === "full" ? live.dubbedPtBr ? "Completo Dublado PT-BR" : "Completo Gr\xE1tis" : live.dubbedPtBr ? "Original Dublado PT-BR" : category === "Anime" ? "Original Japon\xEAs c/ Legenda" : "Original (EN) c/ Legenda"),
      coverImageUrl: itunes.artworkUrl || jwHit?.coverImageUrl,
      backdropUrl: jwHit?.backdropUrl
    };
  }
  if (existingIsOfficialAndRelevant && existing) {
    return {
      youtubeId: existing,
      imdbId,
      tmdbId,
      directVideoUrl: itunes.previewUrl,
      isFullStream: Boolean(imdbId || tmdbId),
      dubbedPtBr: existingIsPtBr,
      languageLabel: "Trailer Oficial",
      coverImageUrl: itunes.artworkUrl || jwHit?.coverImageUrl,
      backdropUrl: jwHit?.backdropUrl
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
      languageLabel: "MP4 Oficial PT-BR",
      coverImageUrl: itunes.artworkUrl || jwHit?.coverImageUrl,
      backdropUrl: jwHit?.backdropUrl
    };
  }
  return {
    youtubeId: null,
    imdbId,
    tmdbId,
    isFullStream: false,
    dubbedPtBr: false,
    languageLabel: "Sem trailer oficial dispon\xEDvel",
    coverImageUrl: jwHit?.coverImageUrl,
    backdropUrl: jwHit?.backdropUrl
  };
}
async function healCinemaStateIfNeeded(state) {
  let changed = false;
  const healItem = async (item) => {
    let next = { ...item };
    let itemChanged = false;
    const ytMeta = next.trailerYoutubeId ? await fetchYoutubeOembedMeta(next.trailerYoutubeId) : { ok: false };
    const ytOfficialAndValid = ytMeta.ok && !isVerticalYoutubeVideo(ytMeta) && (next.category === "Ao Vivo" || !isUnofficialTrailerSource(ytMeta.authorName, ytMeta.title));
    if (!ytOfficialAndValid && !next.directVideoUrl) {
      const resolved = await resolveCinemaTrailerLive({
        title: next.title,
        originalTitle: next.originalTitle,
        category: next.category,
        existingImdbId: next.imdbId,
        preferDubbed: true,
        forceReplace: true
      });
      if (resolved.youtubeId || resolved.directVideoUrl) {
        next.trailerYoutubeId = resolved.youtubeId || "";
        if (resolved.directVideoUrl) next.directVideoUrl = resolved.directVideoUrl;
        next.dubbedPtBr = Boolean(resolved.dubbedPtBr);
        next.languageLabel = resolved.languageLabel;
        itemChanged = true;
      } else if (next.trailerYoutubeId) {
        next.trailerYoutubeId = "";
        itemChanged = true;
      }
    }
    if (!next.backdropUrl || !next.coverImageUrl || next.coverImageUrl.includes("ytimg.com")) {
      const jwLookup = await fetchJustWatchBrazilCatalog({
        query: next.title,
        category: next.category,
        first: 5
      });
      const normHeal = normalizeForStrictMatch(next.title);
      const hit = jwLookup.items.find(
        (it) => normalizeForStrictMatch(it.title) === normHeal || (it.originalTitle ? normalizeForStrictMatch(it.originalTitle) === normHeal : false)
      );
      if (hit) {
        if (hit.coverImageUrl && (!next.coverImageUrl || next.coverImageUrl.includes("ytimg.com"))) {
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
  const healedCandidates = await Promise.all(
    state.candidates.map(async (cand, idx) => {
      if (idx < 3) return healItem(cand);
      if (cand.trailerYoutubeId) {
        const meta = await fetchYoutubeOembedMeta(cand.trailerYoutubeId);
        const matchesTitle = !meta.title || isRelevantTrailerTitle(meta.title, cand.title, cand.originalTitle);
        if (!meta.ok || isVerticalYoutubeVideo(meta) || cand.category !== "Ao Vivo" && (isUnofficialTrailerSource(meta.authorName, meta.title) || !matchesTitle)) {
          const resolved = await resolveYoutubeTrailerLive(cand.title, true, "trailer", {
            originalTitle: cand.originalTitle,
            category: cand.category,
            imdbId: cand.imdbId
          });
          changed = true;
          return {
            ...cand,
            trailerYoutubeId: resolved.youtubeId || "",
            dubbedPtBr: resolved.dubbedPtBr,
            languageLabel: resolved.languageLabel || cand.languageLabel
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
      candidates: healedCandidates
    },
    changed: true
  };
}
async function nominateCandidateToCinemaState(state, candidateInput, voterId, autoScreen = false) {
  const title = String(candidateInput.title || "").trim();
  if (!title) {
    return { nextState: state, candidate: null, changedScreening: false };
  }
  const category = candidateInput.category === "Anime" || candidateInput.category === "S\xE9rie" || candidateInput.category === "Ao Vivo" ? candidateInput.category : "Filme";
  let ytId = extractYoutubeIdFromAny(candidateInput.trailerYoutubeId) || "";
  let directVideoUrl = typeof candidateInput.directVideoUrl === "string" ? candidateInput.directVideoUrl : void 0;
  let isFullStream = Boolean(candidateInput.isFullStream);
  let imdbId = typeof candidateInput.imdbId === "string" ? candidateInput.imdbId.trim() : void 0;
  let dubbedPtBr = Boolean(candidateInput.dubbedPtBr);
  let languageLabel = candidateInput.languageLabel || (dubbedPtBr ? "Dublado PT-BR" : "Oficial PT-BR");
  if (ytId) {
    const ok = await isYoutubePlayablePublic(ytId);
    if (!ok) ytId = "";
  }
  if (!ytId && !directVideoUrl || !imdbId && category !== "Ao Vivo") {
    const resolved = await resolveCinemaTrailerLive({
      title,
      originalTitle: candidateInput.originalTitle,
      category,
      existingYoutubeId: ytId,
      existingImdbId: imdbId,
      preferDubbed: true
    });
    ytId = ytId || resolved.youtubeId || "";
    directVideoUrl = directVideoUrl || resolved.directVideoUrl;
    imdbId = imdbId || resolved.imdbId || void 0;
    dubbedPtBr = dubbedPtBr || resolved.dubbedPtBr;
    languageLabel = languageLabel || resolved.languageLabel;
  }
  const existingIdx = state.candidates.findIndex(
    (c) => c.id === candidateInput.id || c.title.toLowerCase() === title.toLowerCase() && c.category === category
  );
  let targetCandidate;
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
      watchOffers: existing.watchOffers && existing.watchOffers.length > 0 ? existing.watchOffers : candidateInput.watchOffers,
      dubbedPtBr: existing.dubbedPtBr || dubbedPtBr,
      languageLabel: existing.dubbedPtBr || dubbedPtBr ? "Dublado PT-BR" : existing.languageLabel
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
      synopsisPtBr: String(candidateInput.synopsisPtBr || "").slice(0, 320) || `${title} adicionado pela comunidade do SYNQ Cinema.`,
      trailerYoutubeId: ytId,
      directVideoUrl,
      isFullStream: isFullStream || Boolean(imdbId),
      isLiveChannel: Boolean(candidateInput.isLiveChannel),
      liveChannelGroup: candidateInput.liveChannelGroup,
      coverImageUrl: candidateInput.coverImageUrl || (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : void 0),
      backdropUrl: candidateInput.backdropUrl || (ytId ? `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg` : candidateInput.coverImageUrl),
      watchOffers: candidateInput.watchOffers,
      dubbedPtBr,
      languageLabel,
      aiScore: clamp(Number(candidateInput.aiScore) || 88, 65, 99),
      aiVerdictPtBr: candidateInput.aiVerdictPtBr || (dubbedPtBr ? "Indicado pela comunidade \xB7 Dublado PT-BR." : "Indicado da biblioteca de milhares de t\xEDtulos SYNQ."),
      posterSpec: candidateInput.posterSpec || buildPosterSpecDeterministic(title, category, dubbedPtBr),
      voterIds: [],
      votesCount: 0
    };
    updatedCandidates = [targetCandidate, ...updatedCandidates].slice(0, 18);
  }
  let nextState = {
    ...state,
    candidates: updatedCandidates
  };
  if (voterId) {
    nextState = applyVoteToCinemaState(nextState, targetCandidate.id, voterId);
    targetCandidate = nextState.candidates.find((c) => c.id === targetCandidate.id) || targetCandidate;
  }
  let changedScreening = false;
  if (autoScreen && (targetCandidate.trailerYoutubeId || targetCandidate.directVideoUrl || targetCandidate.imdbId)) {
    nextState = {
      ...nextState,
      nowScreening: { ...targetCandidate },
      screeningStartedAt: Date.now()
    };
    changedScreening = true;
  }
  return { nextState, candidate: targetCandidate, changedScreening };
}

// server/api-handler.ts
var FOUNDER_EMAIL = "vandalizmu@gmail.com";
var OFFICIAL_HANDLE = "@synq.official";
var APP_LOGO = "/assets/aistudio/Logotipo_SYNQ_Orbital_em_Preto_e_Branco_4c90b386.png";
var SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "https://unmcugkjizjqehoyikgp.supabase.co").replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
var SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "sb_publishable_EvVibfavrLvP5b8ND8o6Iw_G3d4E4ki";
var KNOWN_MEME_SYMBOLS = /* @__PURE__ */ new Set([
  "DOGE",
  "SHIB",
  "PEPE",
  "WIF",
  "BONK",
  "FLOKI",
  "TRUMP",
  "PENGU",
  "SPX",
  "FARTCOIN",
  "BRETT",
  "POPCAT",
  "MOG",
  "MEW",
  "NEIRO",
  "TURBO",
  "MEME",
  "PNUT",
  "BOME",
  "AI16Z",
  "GOAT",
  "TOSHI",
  "GIGA",
  "MOODENG"
]);
var BINANCE_TRACKED_SYMBOLS = {
  BTCUSDT: { id: "bitcoin", name: "Bitcoin" },
  ETHUSDT: { id: "ethereum", name: "Ethereum" },
  SOLUSDT: { id: "solana", name: "Solana" },
  BNBUSDT: { id: "binancecoin", name: "BNB" },
  XRPUSDT: { id: "ripple", name: "XRP" },
  DOGEUSDT: { id: "dogecoin", name: "Dogecoin" },
  ADAUSDT: { id: "cardano", name: "Cardano" },
  AVAXUSDT: { id: "avalanche-2", name: "Avalanche" },
  LINKUSDT: { id: "chainlink", name: "Chainlink" },
  TONUSDT: { id: "the-open-network", name: "Toncoin" },
  SUIUSDT: { id: "sui", name: "Sui" },
  SHIBUSDT: { id: "shiba-inu", name: "Shiba Inu" },
  PEPEUSDT: { id: "pepe", name: "Pepe" },
  WIFUSDT: { id: "dogwifcoin", name: "dogwifhat" },
  BONKUSDT: { id: "bonk", name: "Bonk" },
  FLOKIUSDT: { id: "floki", name: "FLOKI" },
  TRXUSDT: { id: "tron", name: "TRON" },
  DOTUSDT: { id: "polkadot", name: "Polkadot" },
  NEARUSDT: { id: "near", name: "NEAR Protocol" },
  ARBUSDT: { id: "arbitrum", name: "Arbitrum" },
  APTUSDT: { id: "aptos", name: "Aptos" },
  INJUSDT: { id: "injective-protocol", name: "Injective" },
  FETUSDT: { id: "fetch-ai", name: "Artificial Superintelligence" },
  RENDERUSDT: { id: "render-token", name: "Render" }
};
var PREFERRED_DEX_CHAINS = ["solana", "base", "ethereum", "bsc", "arbitrum", "sui", "ton"];
var defaultMarketCache = null;
var searchCache = /* @__PURE__ */ new Map();
var aiBestPickCache = /* @__PURE__ */ new Map();
var aiProbCache = /* @__PURE__ */ new Map();
var config = {
  maxDuration: 60
};
var DEFAULT_CONNECTIONS = [
  { platform: "spotify", connected: false, username: "", showOnProfile: true },
  { platform: "steam", connected: false, username: "", showOnProfile: true, currentGame: "", playingNow: false },
  { platform: "playstation", connected: false, username: "", showOnProfile: true, currentGame: "", playingNow: false },
  { platform: "xbox", connected: false, username: "", showOnProfile: true, currentGame: "", playingNow: false },
  { platform: "riot", connected: false, username: "", showOnProfile: true, currentGame: "", playingNow: false },
  { platform: "roblox", connected: false, username: "", showOnProfile: true, currentGame: "", playingNow: false }
];
var EMPTY_SPOTIFY_ACTIVITY = {
  title: "",
  artist: "",
  album: "",
  cover: "",
  elapsedSec: 0,
  durationSec: 0,
  active: false
};
var OWNER_BADGE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#1A1A20" stroke="#00D18F" stroke-width="1.8"/><path d="M8.5 12.2l2.3 2.3 4.8-5.1" stroke="#00D18F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
)}`;
function clamp2(n, min, max) {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}
function parseCompactUsd(input) {
  if (typeof input === "number") return Number.isFinite(input) ? input : 0;
  if (!input) return 0;
  const cleaned = String(input).trim().replace(/[$,\s]/g, "").toUpperCase();
  const mult = cleaned.endsWith("T") ? 1e12 : cleaned.endsWith("B") ? 1e9 : cleaned.endsWith("M") ? 1e6 : cleaned.endsWith("K") ? 1e3 : 1;
  const num = parseFloat(cleaned.replace(/[TBMK]$/, ""));
  return Number.isFinite(num) ? num * mult : 0;
}
function roundTripletTo100(a, b, c) {
  const safeA = Math.max(0, Number.isFinite(a) ? a : 0);
  const safeB = Math.max(0, Number.isFinite(b) ? b : 0);
  const safeC = Math.max(0, Number.isFinite(c) ? c : 0);
  const total = safeA + safeB + safeC;
  if (total <= 0) return [34, 33, 33];
  const raw = [safeA / total * 100, safeB / total * 100, safeC / total * 100];
  const floored = raw.map((x) => Math.floor(x));
  let remainder = 100 - floored.reduce((acc, v) => acc + v, 0);
  const order = raw.map((val, idx) => ({ idx, frac: val - floored[idx] })).sort((x, y) => y.frac - x.frac);
  let cursor = 0;
  while (remainder > 0 && cursor < order.length) {
    floored[order[cursor].idx] += 1;
    remainder -= 1;
    cursor += 1;
  }
  return [floored[0], floored[1], floored[2]];
}
function computeQuantitativeMetrics(asset) {
  const c24 = Number.isFinite(asset.change24h) ? asset.change24h : 0;
  const c1 = typeof asset.change1h === "number" && Number.isFinite(asset.change1h) ? asset.change1h : c24 * 0.14;
  const c5 = typeof asset.change5m === "number" && Number.isFinite(asset.change5m) ? asset.change5m : c1 * 0.25;
  const volUsd = typeof asset.volume24hUsd === "number" && asset.volume24hUsd > 0 ? asset.volume24hUsd : parseCompactUsd(asset.volume24h);
  const mcapUsd = typeof asset.marketCapUsd === "number" && asset.marketCapUsd > 0 ? asset.marketCapUsd : asset.fdvUsd && asset.fdvUsd > 0 ? asset.fdvUsd : parseCompactUsd(asset.marketCap);
  const effectiveDepth = typeof asset.liquidityUsd === "number" && asset.liquidityUsd > 0 ? asset.liquidityUsd : Math.max(volUsd * 0.16, mcapUsd * 0.012, 1e3);
  const liquidityLogScore = Number(clamp2(Math.log10(Math.max(1, effectiveDepth)) / 7.2, 0.05, 1).toFixed(3));
  const turnoverRatio = Number(clamp2(volUsd / Math.max(effectiveDepth, 1), 0, 50).toFixed(2));
  const turnoverHealth = turnoverRatio <= 0 ? 0.15 : turnoverRatio <= 4.5 ? clamp2(turnoverRatio / 2.2, 0.2, 1) : clamp2(1 - (turnoverRatio - 4.5) / 28, 0.2, 1);
  const m5 = Math.tanh(c5 / 12);
  const m1h = Math.tanh(c1 / 18);
  const m24 = Math.tanh(c24 / 52);
  const momentumIndex = Number((0.2 * m5 + 0.45 * m1h + 0.35 * m24).toFixed(3));
  const buys = Math.max(0, asset.txns24h?.buys ?? 0);
  const sells = Math.max(0, asset.txns24h?.sells ?? 0);
  const hasRealFlow = buys + sells > 0;
  const bayesianBuyProb = hasRealFlow ? (buys + 8) / (buys + sells + 16) : clamp2(0.5 + momentumIndex * 0.14, 0.25, 0.78);
  const flowImbalance = (bayesianBuyProb - 0.5) * 2;
  const buyPressurePct = Math.round(bayesianBuyProb * 100);
  const spark = Array.isArray(asset.sparkline) ? asset.sparkline.filter((v) => Number.isFinite(v) && v > 0) : [];
  const logReturns = [];
  for (let i = 1; i < spark.length; i += 1) {
    logReturns.push(Math.log(spark[i] / Math.max(1e-12, spark[i - 1])));
  }
  let volPct = Math.abs(c24) * 0.48 + 3.2;
  if (logReturns.length >= 2) {
    const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
    const variance = logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / Math.max(1, logReturns.length - 1);
    const stepSigma = Math.sqrt(variance);
    volPct = stepSigma * Math.sqrt(Math.max(4, logReturns.length)) * 100;
  }
  const volatility24hPct = Number(clamp2(volPct, 1.8, 95).toFixed(1));
  const overextended = Math.max(0, (c24 - 110) / 190) * 0.45 + Math.max(0, (c1 - 38) / 85) * 0.35;
  const exhaustionPenalty = clamp2(overextended, 0, 0.75);
  const stabilityFactor = clamp2(1 - volatility24hPct / 110, 0.15, 1);
  const rawScore = 50 + momentumIndex * 22 + flowImbalance * 18 + (liquidityLogScore - 0.42) * 20 + (turnoverHealth - 0.45) * 14 + (stabilityFactor - 0.5) * 10 - exhaustionPenalty * 24;
  const quantScore = Math.round(clamp2(rawScore, 5, 98));
  const directionalDrift = 1.4 * momentumIndex + 1.2 * flowImbalance + 0.42 * (liquidityLogScore - 0.45) - 0.75 * exhaustionPenalty;
  const volDamp = clamp2(volatility24hPct / 38, 0.3, 1.8);
  const zBull = directionalDrift * (1.25 / (0.65 + 0.35 * volDamp));
  const zBear = -directionalDrift * (1.15 / (0.65 + 0.35 * volDamp)) + exhaustionPenalty * 0.9;
  const zFlat = 0.28 - Math.abs(directionalDrift) * 0.55 - (volDamp - 0.6) * 0.45;
  const maxZ = Math.max(zBull, zFlat, zBear);
  const eBull = Math.exp(zBull - maxZ);
  const eFlat = Math.exp(zFlat - maxZ);
  const eBear = Math.exp(zBear - maxZ);
  const [probAltaPct, probLateralPct, probQuedaPct] = roundTripletTo100(eBull, eFlat, eBear);
  const probs = [probAltaPct / 100, probLateralPct / 100, probQuedaPct / 100];
  const entropy = -probs.reduce((acc, p) => p > 1e-3 ? acc + p * Math.log(p) : acc, 0) / Math.log(3);
  const completeness = (hasRealFlow ? 0.35 : 0.18) + (spark.length >= 6 ? 0.35 : 0.18) + (volUsd > 0 ? 0.3 : 0.1);
  const confidencePct = Math.round(clamp2((1 - entropy) * 58 + completeness * 44, 32, 92));
  const upMoveMag = clamp2(volatility24hPct * 0.72 + Math.max(0, c1) * 0.25, 2.5, 48);
  const downMoveMag = clamp2(volatility24hPct * 0.68 + exhaustionPenalty * 14, 2.2, 42);
  const ev24hPct = Number(
    (probAltaPct / 100 * upMoveMag + probLateralPct / 100 * 0.2 - probQuedaPct / 100 * downMoveMag).toFixed(2)
  );
  const riskReward = Number(
    clamp2(probAltaPct / 100 * upMoveMag / Math.max(0.4, probQuedaPct / 100 * downMoveMag), 0.15, 6.5).toFixed(2)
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
    riskReward
  };
}
function formatCompactUsd(n) {
  if (!Number.isFinite(n) || n <= 0) return "$0";
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}
function priceAtBackoff(current, pctChange) {
  if (!Number.isFinite(current) || current <= 0) return 0;
  if (!Number.isFinite(pctChange)) return current;
  const divisor = Math.max(0.08, 1 + pctChange / 100);
  return current / divisor;
}
function buildIntradaySparkline(price, c24h, c6h, c1h, c5m) {
  const p24 = priceAtBackoff(price, c24h);
  const p6 = priceAtBackoff(price, c6h);
  const p1 = priceAtBackoff(price, c1h);
  const p5 = priceAtBackoff(price, c5m);
  const mid1 = (p24 + p6) / 2;
  const mid2 = (p6 + p1) / 2;
  const mid3 = (p1 + p5) / 2;
  return [p24, mid1, p6, mid2, p1, mid3, p5, price].filter((v) => Number.isFinite(v) && v > 0);
}
function attachQuant(asset) {
  return { ...asset, quant: computeQuantitativeMetrics(asset) };
}
function mapDexPairToAsset(pair, iconFallback) {
  const price = Number(pair.priceUsd || 0);
  if (!Number.isFinite(price) || price <= 0) return null;
  const symbol = String(pair.baseToken?.symbol || "").trim().toUpperCase();
  const name = String(pair.baseToken?.name || symbol || "").trim();
  const chainId = String(pair.chainId || "dex").toLowerCase();
  const tokenAddress = String(pair.baseToken?.address || "").trim();
  const pairAddress = String(pair.pairAddress || "").trim();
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
    category: "meme",
    source: "dexscreener",
    chainId,
    dexId: pair.dexId,
    pairAddress,
    tokenAddress,
    dexUrl: pair.url || (pairAddress ? `https://dexscreener.com/${chainId}/${pairAddress}` : void 0),
    logoUrl: pair.info?.imageUrl || iconFallback,
    liquidityUsd: liqUsd,
    liquidityFormatted: formatCompactUsd(liqUsd),
    fdvUsd,
    fdvFormatted: fdvUsd > 0 ? formatCompactUsd(fdvUsd) : void 0,
    txns24h: {
      buys: Number(pair.txns?.h24?.buys ?? 0),
      sells: Number(pair.txns?.h24?.sells ?? 0)
    },
    pairCreatedAt: pair.pairCreatedAt
  });
}
function dedupeDexPairs(pairs, iconMap) {
  const bestByToken = /* @__PURE__ */ new Map();
  for (const pair of pairs) {
    const chain = String(pair.chainId || "").toLowerCase();
    const addr = String(pair.baseToken?.address || "").toLowerCase();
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
  return Array.from(bestByToken.values()).sort((a, b) => b.score - a.score).map((entry) => entry.asset);
}
async function fetchCoinGeckoTop() {
  try {
    const res = await fetch(
      "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=40&page=1&sparkline=true&price_change_percentage=1h,24h",
      {
        headers: { Accept: "application/json", "User-Agent": "SYNQ-MarketFeed/1.0" },
        signal: AbortSignal.timeout(6500)
      }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.filter((r) => Number(r.current_price) > 0).map((r) => {
      const sym = String(r.symbol || "").toUpperCase();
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
        change1h: typeof r.price_change_percentage_1h_in_currency === "number" ? Number(r.price_change_percentage_1h_in_currency.toFixed(2)) : void 0,
        marketCap: formatCompactUsd(mcap),
        volume24h: formatCompactUsd(vol),
        volume24hUsd: vol,
        marketCapUsd: mcap,
        high24h: Number(r.high_24h || price),
        low24h: Number(r.low_24h || price),
        sparkline: sliced.length >= 2 ? sliced : [price, price],
        category: KNOWN_MEME_SYMBOLS.has(sym) ? "meme" : "major",
        source: "coingecko",
        logoUrl: r.image
      });
    });
  } catch {
    return [];
  }
}
async function fetchBinanceTop() {
  try {
    const symbolsParam = encodeURIComponent(JSON.stringify(Object.keys(BINANCE_TRACKED_SYMBOLS)));
    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6500)
    });
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.filter((r) => BINANCE_TRACKED_SYMBOLS[r.symbol] && Number(r.lastPrice) > 0).map((r) => {
      const meta = BINANCE_TRACKED_SYMBOLS[r.symbol];
      const sym = r.symbol.replace(/USDT$/, "");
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
        category: KNOWN_MEME_SYMBOLS.has(sym) ? "meme" : "major",
        source: "binance"
      });
    });
  } catch {
    return [];
  }
}
async function fetchCoinPaprikaTop() {
  try {
    const res = await fetch("https://api.coinpaprika.com/v1/tickers?limit=35", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6500)
    });
    if (!res.ok) return [];
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.filter((r) => Number(r.quotes?.USD?.price) > 0).map((r) => {
      const usd = r.quotes.USD;
      const price = Number(usd.price || 0);
      const c24 = Number((usd.percent_change_24h || 0).toFixed(2));
      const c1 = typeof usd.percent_change_1h === "number" ? Number(usd.percent_change_1h.toFixed(2)) : void 0;
      const mcap = Number(usd.market_cap || 0);
      const vol = Number(usd.volume_24h || 0);
      const sym = String(r.symbol || "").toUpperCase();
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
        category: KNOWN_MEME_SYMBOLS.has(sym) ? "meme" : "major",
        source: "coinpaprika"
      });
    });
  } catch {
    return [];
  }
}
async function fetchCoinCapTop() {
  try {
    const res = await fetch("https://api.coincap.io/v2/assets?limit=25", {
      signal: AbortSignal.timeout(6500)
    });
    if (!res.ok) return [];
    const json = await res.json();
    return (json.data ?? []).filter((r) => Number(r.priceUsd) > 0).map((r) => {
      const price = Number(r.priceUsd || 0);
      const change = Number(Number(r.changePercent24Hr || 0).toFixed(2));
      const prevApprox = priceAtBackoff(price, change);
      const sym = String(r.symbol || "").toUpperCase();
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
        category: KNOWN_MEME_SYMBOLS.has(sym) ? "meme" : "major",
        source: "coincap"
      });
    });
  } catch {
    return [];
  }
}
async function fetchDexScreenerTrendingMemecoins() {
  try {
    const [topRes, latestRes, profilesRes] = await Promise.all([
      fetch("https://api.dexscreener.com/token-boosts/top/v1", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6500)
      }).catch(() => null),
      fetch("https://api.dexscreener.com/token-boosts/latest/v1", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6500)
      }).catch(() => null),
      fetch("https://api.dexscreener.com/token-profiles/latest/v1", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(6500)
      }).catch(() => null)
    ]);
    const rawBoosts = [];
    for (const r of [topRes, latestRes, profilesRes]) {
      if (r && r.ok) {
        const arr = await r.json().catch(() => []);
        if (Array.isArray(arr)) rawBoosts.push(...arr);
      }
    }
    const byChain = /* @__PURE__ */ new Map();
    const iconMap = /* @__PURE__ */ new Map();
    const seen = /* @__PURE__ */ new Set();
    for (const item of rawBoosts) {
      const chain = String(item.chainId || "").toLowerCase();
      const addr = String(item.tokenAddress || "").trim();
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
        if (addrs.length === 0) return [];
        try {
          const r = await fetch(
            `https://api.dexscreener.com/tokens/v1/${encodeURIComponent(chain)}/${addrs.join(",")}`,
            { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6500) }
          );
          if (!r.ok) return [];
          const data = await r.json();
          return Array.isArray(data) ? data : [];
        } catch {
          return [];
        }
      })
    );
    let allPairs = pairBatches.flat();
    let deduped = dedupeDexPairs(allPairs, iconMap);
    if (deduped.length < 10) {
      const fallbackQueries = await Promise.all([
        searchDexScreenerPairsRaw("PEPE"),
        searchDexScreenerPairsRaw("SOL"),
        searchDexScreenerPairsRaw("DOGE")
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
async function searchDexScreenerPairsRaw(query) {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(6500) }
    );
    if (!res.ok) return [];
    const json = await res.json();
    return Array.isArray(json.pairs) ? json.pairs : [];
  } catch {
    return [];
  }
}
async function searchDexScreenerPairs(query) {
  const pairs = await searchDexScreenerPairsRaw(query);
  return dedupeDexPairs(pairs).slice(0, 45);
}
function filterByMode(assets, mode) {
  if (mode === "memes") return assets.filter((a) => a.category === "meme");
  if (mode === "majors") return assets.filter((a) => a.category !== "meme");
  return assets;
}
async function fetchMajorMarketsWithFallback() {
  const cg = await fetchCoinGeckoTop();
  if (cg.length > 0) return { assets: cg, source: "coingecko" };
  const bn = await fetchBinanceTop();
  if (bn.length > 0) return { assets: bn, source: "binance" };
  const cp = await fetchCoinPaprikaTop();
  if (cp.length > 0) return { assets: cp, source: "coinpaprika" };
  const cc = await fetchCoinCapTop();
  if (cc.length > 0) return { assets: cc, source: "coincap" };
  return { assets: [], source: null };
}
async function fetchLiveMarkets(params) {
  const mode = (params.mode || "all").toLowerCase();
  const q = (params.q || "").trim();
  if (q.length >= 2) {
    const cacheKey = q.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached && Date.now() - cached.updatedAt < 2e4) {
      return {
        assets: filterByMode(cached.assets, mode),
        updatedAt: cached.updatedAt,
        sources: cached.sources
      };
    }
    const [dexResults, baseRes] = await Promise.all([
      searchDexScreenerPairs(q),
      defaultMarketCache && Date.now() - defaultMarketCache.updatedAt < 12e4 ? Promise.resolve({ assets: defaultMarketCache.assets, source: "cache" }) : fetchMajorMarketsWithFallback()
    ]);
    const normQ = q.toLowerCase();
    const matchingMajors = baseRes.assets.filter(
      (a) => a.symbol.toLowerCase().includes(normQ) || a.name.toLowerCase().includes(normQ) || a.id.toLowerCase().includes(normQ)
    );
    const seenIds2 = /* @__PURE__ */ new Set();
    const merged = [];
    for (const item of [...matchingMajors, ...dexResults]) {
      if (seenIds2.has(item.id)) continue;
      seenIds2.add(item.id);
      merged.push(item);
    }
    const sources2 = [];
    if (matchingMajors.length > 0 && baseRes.source) sources2.push(baseRes.source);
    if (dexResults.length > 0) sources2.push("dexscreener");
    const entry = { updatedAt: Date.now(), assets: merged, sources: sources2 };
    if (searchCache.size > 40) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, entry);
    return {
      assets: filterByMode(merged, mode),
      updatedAt: entry.updatedAt,
      sources: sources2
    };
  }
  if (defaultMarketCache && Date.now() - defaultMarketCache.updatedAt < 35e3) {
    return {
      assets: filterByMode(defaultMarketCache.assets, mode),
      updatedAt: defaultMarketCache.updatedAt,
      sources: defaultMarketCache.sources
    };
  }
  const [majorRes, dexMemes] = await Promise.all([
    fetchMajorMarketsWithFallback(),
    fetchDexScreenerTrendingMemecoins()
  ]);
  const majors = majorRes.assets;
  const sources = [];
  if (majorRes.source) sources.push(majorRes.source);
  if (dexMemes.length > 0) sources.push("dexscreener");
  if (majors.length === 0 && dexMemes.length === 0) {
    if (defaultMarketCache) {
      return {
        assets: filterByMode(defaultMarketCache.assets, mode),
        updatedAt: defaultMarketCache.updatedAt,
        sources: defaultMarketCache.sources
      };
    }
    throw new Error("Servi\xE7o de cota\xE7\xF5es indispon\xEDvel no momento.");
  }
  const combined = [];
  const seenIds = /* @__PURE__ */ new Set();
  const pushUnique = (item) => {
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
    sources
  };
  return {
    assets: filterByMode(combined, mode),
    updatedAt: defaultMarketCache.updatedAt,
    sources
  };
}
function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return {
      error: "Chave Gemini (GEMINI_API_KEY) n\xE3o configurada no servidor. Adicione GEMINI_API_KEY nas vari\xE1veis de ambiente da Vercel ou nos Secrets do projeto."
    };
  }
  const ai = new GoogleGenAI2({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  return { ai };
}
function compactAssetForPrompt(a) {
  const quant = a.quant ?? computeQuantitativeMetrics(a);
  return {
    id: a.id,
    symbol: a.symbol,
    name: a.name,
    category: a.category || "major",
    chainId: a.chainId || "cex",
    priceUsd: a.price,
    change5mPct: a.change5m ?? null,
    change1hPct: a.change1h ?? null,
    change24hPct: a.change24h,
    volume24h: a.volume24h,
    marketCapOrFdv: a.fdvFormatted || a.marketCap,
    liquidityUsd: a.liquidityUsd ?? null,
    txns24h: a.txns24h ?? null,
    quantModel: quant
  };
}
function extractJsonObject(raw) {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  return JSON.parse(cleaned);
}
function getErrorStatus(err) {
  const errObj = err;
  if (typeof errObj?.status === "number" && errObj.status >= 400 && errObj.status < 600) {
    return errObj.status;
  }
  if (typeof errObj?.code === "number" && errObj.code >= 400 && errObj.code < 600) {
    return errObj.code;
  }
  const msg = String(errObj?.message || "");
  if (msg.includes('"code":503') || msg.includes("UNAVAILABLE")) return 503;
  if (msg.includes('"code":429') || msg.includes("RESOURCE_EXHAUSTED")) return 429;
  if (msg.includes('"code":403') || msg.includes("PERMISSION_DENIED")) return 403;
  if (msg.includes('"code":400') || msg.includes("API_KEY_INVALID")) return 400;
  if (msg.includes('"code":404') || msg.includes("NOT_FOUND")) return 404;
  return 502;
}
function formatGeminiError(err) {
  const status = getErrorStatus(err);
  let rawMessage = String(err?.message || "").trim();
  if (rawMessage.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawMessage);
      if (parsed?.error?.message) rawMessage = parsed.error.message;
    } catch {
    }
  }
  if (status === 503 || rawMessage.toLowerCase().includes("high demand")) {
    return {
      status: 503,
      error: "A IA Gemini est\xE1 com pico tempor\xE1rio de demanda no momento (503). Tente novamente em alguns segundos."
    };
  }
  if (status === 429) {
    return {
      status: 429,
      error: "Limite tempor\xE1rio de requisi\xE7\xF5es da IA Gemini atingido (429). Aguarde alguns segundos e tente novamente."
    };
  }
  if (status === 400 || status === 403) {
    return {
      status,
      error: "Chave Gemini inv\xE1lida ou sem permiss\xE3o no servidor. Verifique GEMINI_API_KEY nas configura\xE7\xF5es."
    };
  }
  return {
    status,
    error: rawMessage || "Falha ao consultar a IA Gemini no servidor."
  };
}
async function generateContentWithRetry(ai, params, maxAttempts = 3) {
  let lastErr;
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
function buildQuantBestPickFallback(enriched, category) {
  const chosen = enriched[0];
  const q = chosen.quant ?? computeQuantitativeMetrics(chosen);
  const chosenDepthUsd = chosen.liquidityUsd ?? chosen.volume24hUsd ?? 0;
  const riskLevel = q.volatility24hPct >= 14 || chosenDepthUsd > 0 && chosenDepthUsd < 5e5 ? "Alto" : q.volatility24hPct >= 6 ? "Moderado" : "Controlado";
  const marketRegime = chosen.change24h >= 4 && q.buyPressurePct >= 54 ? "Acumula\xE7\xE3o / Expans\xE3o Compradora" : chosen.change24h <= -4 ? "Corre\xE7\xE3o / Teste de Suporte" : "Consolida\xE7\xE3o Direcional";
  const criteriaMatched = [
    `Score Quant ${q.quantScore}/100 (${category === "memes" ? "On-Chain DEX" : "Mercado Spot"})`,
    `Press\xE3o compradora bayesiana de ${q.buyPressurePct}%`,
    `EV 24h estimado em ${q.ev24hPct >= 0 ? "+" : ""}${q.ev24hPct}% (R/R ${q.riskReward}x)`
  ];
  if (q.turnoverRatio > 0.08) {
    criteriaMatched.push(`Giro Volume/MarketCap saud\xE1vel (${(q.turnoverRatio * 100).toFixed(1)}%)`);
  }
  const runnerUps = enriched.slice(1, 4).map((a) => {
    const rq = a.quant ?? computeQuantitativeMetrics(a);
    return {
      assetId: a.id,
      symbol: a.symbol,
      name: a.name,
      score: Math.round(rq.quantScore),
      probAltaPct: Math.round(rq.probAltaPct),
      reasonPtBr: `Score ${Math.round(rq.quantScore)} \xB7 Fluxo comprador ${rq.buyPressurePct}% e EV 24h ${rq.ev24hPct >= 0 ? "+" : ""}${rq.ev24hPct}%.`
    };
  });
  return {
    bestAssetId: chosen.id,
    bestSymbol: chosen.symbol,
    bestName: chosen.name,
    score: clamp2(Math.round(q.quantScore), 1, 99),
    probAltaPct: clamp2(Math.round(q.probAltaPct), 5, 95),
    riskLevel,
    marketRegime,
    headlinePtBr: `${chosen.symbol} lidera o destaque estat\xEDstico 24h SYNQ (${Math.round(q.probAltaPct)}% \xEDndice de for\xE7a compradora).`,
    reasoningPtBr: `Com profundidade estimada de $${Math.round(chosenDepthUsd).toLocaleString("en-US")}, \xEDndice de for\xE7a compradora de ${q.buyPressurePct}% e rela\xE7\xE3o risco/volatilidade ${q.riskReward}x, ${chosen.name} (${chosen.symbol}) apresenta o maior \xEDndice quantitativo na categoria ${category} (fins educacionais, sem recomenda\xE7\xE3o financeira). Volatilidade 24h estimada em ${q.volatility24hPct}%.`,
    criteriaMatched,
    runnerUps,
    quantMetrics: q
  };
}
function buildQuantProbFallback(target, quant) {
  const [probAltaPct, probLateralPct, probQuedaPct] = roundTripletTo100(
    quant.probAltaPct,
    quant.probLateralPct,
    quant.probQuedaPct
  );
  const depthUsd = target.liquidityUsd ?? target.volume24hUsd ?? 0;
  const riskLevel = quant.volatility24hPct >= 14 || depthUsd > 0 && depthUsd < 5e5 ? "Alto" : quant.volatility24hPct >= 6 ? "Moderado" : "Controlado";
  return {
    symbol: target.symbol,
    probAltaPct,
    probLateralPct,
    probQuedaPct,
    confidencePct: Math.round(clamp2(quant.confidencePct, 25, 94)),
    horizon: "24h",
    riskLevel,
    bullScenarioPtBr: `Leitura matem\xE1tica de for\xE7a compradora em ${quant.buyPressurePct}% e raz\xE3o estat\xEDstica de ${quant.riskReward}x (dados hist\xF3ricos/educacionais).`,
    bearScenarioPtBr: `Oscila\xE7\xE3o de volume ou aumento de volatilidade (${quant.volatility24hPct}%) eleva a dispers\xE3o estat\xEDstica de curto prazo.`,
    rationalePtBr: `Leitura estat\xEDstica em tempo real para ${target.symbol}: varia\xE7\xE3o matem\xE1tica 24h de ${quant.ev24hPct >= 0 ? "+" : ""}${quant.ev24hPct}%, score quantitativo ${Math.round(quant.quantScore)}/100 e giro di\xE1rio ${(quant.turnoverRatio * 100).toFixed(1)}%. Dados educacionais; n\xE3o constitui recomenda\xE7\xE3o de investimento.`,
    keySignals: [
      {
        label: `\xCDndice de for\xE7a compradora: ${quant.buyPressurePct}%`,
        impact: quant.buyPressurePct >= 52 ? "elevado" : "neutro"
      },
      {
        label: `Volatilidade 24h: ${quant.volatility24hPct}%`,
        impact: quant.volatility24hPct > 15 ? "alta oscila\xE7\xE3o" : "moderada"
      },
      {
        label: `Score Quant SYNQ: ${Math.round(quant.quantScore)}/100`,
        impact: quant.quantScore >= 60 ? "alto" : "moderado"
      }
    ],
    quantMetrics: quant
  };
}
async function runCryptoGeminiAnalysis(body) {
  const action = body.action === "probabilities" ? "probabilities" : "best_pick";
  const category = typeof body.category === "string" ? body.category : "all";
  const { ai } = getGeminiClient();
  try {
    if (action === "best_pick") {
      let candidates = Array.isArray(body.assets) ? body.assets : [];
      if (candidates.length === 0) {
        const live = await fetchLiveMarkets({ mode: category });
        candidates = live.assets;
      }
      if (candidates.length === 0) {
        return { status: 400, error: "Nenhum ativo dispon\xEDvel para an\xE1lise no momento." };
      }
      const enriched = candidates.map(attachQuant).sort((a, b) => {
        const qa = a.quant?.quantScore ?? 50;
        const qb = b.quant?.quantScore ?? 50;
        return qb - qa;
      });
      const compactList = enriched.slice(0, 18).map(compactAssetForPrompt);
      const cacheKey = `${category}:${compactList.slice(0, 6).map((c) => `${c.id}:${Math.round(c.change24hPct)}`).join("|")}`;
      const cachedPick = aiBestPickCache.get(cacheKey);
      if (cachedPick && Date.now() - cachedPick.updatedAt < 45e3) {
        return { status: 200, data: cachedPick.data };
      }
      if (!ai) {
        const quantPayload2 = buildQuantBestPickFallback(enriched, category);
        aiBestPickCache.set(cacheKey, { updatedAt: Date.now(), data: quantPayload2 });
        return { status: 200, data: quantPayload2 };
      }
      try {
        const response = await generateContentWithRetry(ai, {
          model: "gemini-4-hydrogen",
          contents: `Voc\xEA recebeu uma lista de ativos ao vivo (categoria="${category}") pr\xE9-calculada com m\xE9tricas matem\xE1ticas em "quantModel" (liquidez, turnover, for\xE7a compradora bayesiana, momentum e volatilidade 24h). Identifique o DESTAQUE ESTAT\xCDSTICO 24h estritamente por crit\xE9rios matem\xE1ticos, sem emitir recomenda\xE7\xE3o de compra/investimento, escolhendo bestAssetId exato da lista:
${JSON.stringify(compactList)}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel2.LOW },
            systemInstruction: 'Voc\xEA \xE9 um sistema estat\xEDstico descritivo de criptoativos. Use os valores matem\xE1ticos de quantModel de forma estritamente informativa e educacional. Nunca recomende compra, venda ou investimento. Escolha bestAssetId igual a um "id" existente na lista e responda em Portugu\xEAs do Brasil.',
            responseMimeType: "application/json",
            responseSchema: {
              type: Type2.OBJECT,
              properties: {
                bestAssetId: { type: Type2.STRING },
                bestSymbol: { type: Type2.STRING },
                bestName: { type: Type2.STRING },
                score: { type: Type2.NUMBER },
                probAltaPct: { type: Type2.NUMBER },
                riskLevel: { type: Type2.STRING },
                marketRegime: { type: Type2.STRING },
                headlinePtBr: { type: Type2.STRING },
                reasoningPtBr: { type: Type2.STRING },
                criteriaMatched: {
                  type: Type2.ARRAY,
                  items: { type: Type2.STRING }
                },
                runnerUps: {
                  type: Type2.ARRAY,
                  items: {
                    type: Type2.OBJECT,
                    properties: {
                      assetId: { type: Type2.STRING },
                      symbol: { type: Type2.STRING },
                      name: { type: Type2.STRING },
                      score: { type: Type2.NUMBER },
                      probAltaPct: { type: Type2.NUMBER },
                      reasonPtBr: { type: Type2.STRING }
                    },
                    required: ["assetId", "symbol", "name", "score", "probAltaPct", "reasonPtBr"]
                  }
                }
              },
              required: [
                "bestAssetId",
                "bestSymbol",
                "bestName",
                "score",
                "probAltaPct",
                "riskLevel",
                "marketRegime",
                "headlinePtBr",
                "reasoningPtBr",
                "criteriaMatched",
                "runnerUps"
              ]
            }
          }
        });
        const raw = response.text;
        if (raw) {
          const parsed = extractJsonObject(raw);
          const chosen = enriched.find((a) => a.id === parsed.bestAssetId) || enriched.find((a) => a.symbol.toLowerCase() === String(parsed.bestSymbol || "").toLowerCase()) || enriched[0];
          const safeCriteria = Array.isArray(parsed.criteriaMatched) ? parsed.criteriaMatched.map((c) => String(c)).filter(Boolean) : [];
          const safeRunnerUps = Array.isArray(parsed.runnerUps) ? parsed.runnerUps : [];
          const resultPayload = {
            ...parsed,
            bestAssetId: chosen.id,
            bestSymbol: chosen.symbol,
            bestName: chosen.name,
            score: clamp2(Math.round(Number(parsed.score || chosen.quant?.quantScore || 50)), 1, 99),
            probAltaPct: clamp2(Math.round(Number(parsed.probAltaPct || chosen.quant?.probAltaPct || 50)), 5, 95),
            riskLevel: String(parsed.riskLevel || "Moderado"),
            marketRegime: String(parsed.marketRegime || "Direcional"),
            headlinePtBr: String(parsed.headlinePtBr || `${chosen.symbol} selecionado pelo modelo quantitativo.`),
            reasoningPtBr: String(parsed.reasoningPtBr || ""),
            criteriaMatched: safeCriteria,
            runnerUps: safeRunnerUps,
            quantMetrics: chosen.quant
          };
          if (aiBestPickCache.size > 30) {
            const oldest = aiBestPickCache.keys().next().value;
            if (oldest) aiBestPickCache.delete(oldest);
          }
          aiBestPickCache.set(cacheKey, { updatedAt: Date.now(), data: resultPayload });
          return {
            status: 200,
            data: resultPayload
          };
        }
      } catch {
      }
      const quantPayload = buildQuantBestPickFallback(enriched, category);
      aiBestPickCache.set(cacheKey, { updatedAt: Date.now(), data: quantPayload });
      return { status: 200, data: quantPayload };
    }
    const target = body.asset;
    if (!target || !target.symbol) {
      return { status: 400, error: "Selecione um token para calcular a an\xE1lise estat\xEDstica." };
    }
    const quant = computeQuantitativeMetrics(target);
    const probCacheKey = `${target.id}:${target.price.toPrecision(4)}:${Math.round(target.change24h)}`;
    const cachedProb = aiProbCache.get(probCacheKey);
    if (cachedProb && Date.now() - cachedProb.updatedAt < 9e4) {
      return { status: 200, data: cachedProb.data };
    }
    if (!ai) {
      const quantProb2 = buildQuantProbFallback(target, quant);
      aiProbCache.set(probCacheKey, { updatedAt: Date.now(), data: quantProb2 });
      return { status: 200, data: quantProb2 };
    }
    try {
      const compactTarget = compactAssetForPrompt({ ...target, quant });
      const response = await generateContentWithRetry(ai, {
        model: "gemini-4-hydrogen",
        contents: `Calcule os \xEDndices estat\xEDsticos descritivos nas \xFAltimas/pr\xF3ximas 24h para este ativo com base em suas m\xE9tricas reais e nos c\xE1lculos em "quantModel" (\xCDndice For\xE7a Compradora=${quant.probAltaPct}%, Equil\xEDbrio=${quant.probLateralPct}%, Press\xE3o Vendedora=${quant.probQuedaPct}%, EV=${quant.ev24hPct}%, Vol=${quant.volatility24hPct}%, Press\xE3o Bayesiana=${quant.buyPressurePct}%, R/R=${quant.riskReward}):
${JSON.stringify(compactTarget)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel2.LOW },
          systemInstruction: "Voc\xEA \xE9 um m\xF3dulo estat\xEDstico descritivo de criptoativos. Mantenha consist\xEAncia estrita com o quantModel matem\xE1tico, fa\xE7a probAltaPct + probLateralPct + probQuedaPct somarem 100 e N\xC3O forne\xE7a recomenda\xE7\xE3o de compra ou investimento. Responda de forma educacional em Portugu\xEAs do Brasil.",
          responseMimeType: "application/json",
          responseSchema: {
            type: Type2.OBJECT,
            properties: {
              symbol: { type: Type2.STRING },
              probAltaPct: { type: Type2.NUMBER },
              probLateralPct: { type: Type2.NUMBER },
              probQuedaPct: { type: Type2.NUMBER },
              confidencePct: { type: Type2.NUMBER },
              horizon: { type: Type2.STRING },
              riskLevel: { type: Type2.STRING },
              bullScenarioPtBr: { type: Type2.STRING },
              bearScenarioPtBr: { type: Type2.STRING },
              rationalePtBr: { type: Type2.STRING },
              keySignals: {
                type: Type2.ARRAY,
                items: {
                  type: Type2.OBJECT,
                  properties: {
                    label: { type: Type2.STRING },
                    impact: { type: Type2.STRING }
                  },
                  required: ["label", "impact"]
                }
              }
            },
            required: [
              "symbol",
              "probAltaPct",
              "probLateralPct",
              "probQuedaPct",
              "confidencePct",
              "horizon",
              "riskLevel",
              "bullScenarioPtBr",
              "bearScenarioPtBr",
              "rationalePtBr",
              "keySignals"
            ]
          }
        }
      });
      const raw = response.text;
      if (raw) {
        const parsed = extractJsonObject(raw);
        const rawBull = Number(parsed.probAltaPct);
        const rawFlat = Number(parsed.probLateralPct);
        const rawBear = Number(parsed.probQuedaPct);
        const blendedBull = Number.isFinite(rawBull) ? 0.55 * quant.probAltaPct + 0.45 * rawBull : quant.probAltaPct;
        const blendedFlat = Number.isFinite(rawFlat) ? 0.55 * quant.probLateralPct + 0.45 * rawFlat : quant.probLateralPct;
        const blendedBear = Number.isFinite(rawBear) ? 0.55 * quant.probQuedaPct + 0.45 * rawBear : quant.probQuedaPct;
        const [probAltaPct, probLateralPct, probQuedaPct] = roundTripletTo100(blendedBull, blendedFlat, blendedBear);
        const rawConf = Number(parsed.confidencePct);
        const confidencePct = Math.round(
          clamp2(Number.isFinite(rawConf) ? 0.55 * quant.confidencePct + 0.45 * rawConf : quant.confidencePct, 25, 94)
        );
        const safeSignals = Array.isArray(parsed.keySignals) ? parsed.keySignals : [];
        const probResult = {
          ...parsed,
          symbol: target.symbol,
          probAltaPct,
          probLateralPct,
          probQuedaPct,
          confidencePct,
          horizon: String(parsed.horizon || "24h"),
          riskLevel: String(parsed.riskLevel || "Moderado"),
          bullScenarioPtBr: String(parsed.bullScenarioPtBr || "Varia\xE7\xE3o hist\xF3rica positiva de fluxo comprador (leitura puramente matem\xE1tica)."),
          bearScenarioPtBr: String(parsed.bearScenarioPtBr || "Dispers\xE3o estat\xEDstica de curto prazo associada \xE0 volatilidade do par."),
          rationalePtBr: String(parsed.rationalePtBr || ""),
          keySignals: safeSignals,
          quantMetrics: quant
        };
        if (aiProbCache.size > 60) {
          const oldest = aiProbCache.keys().next().value;
          if (oldest) aiProbCache.delete(oldest);
        }
        aiProbCache.set(probCacheKey, { updatedAt: Date.now(), data: probResult });
        return {
          status: 200,
          data: probResult
        };
      }
    } catch {
    }
    const quantProb = buildQuantProbFallback(target, quant);
    aiProbCache.set(probCacheKey, { updatedAt: Date.now(), data: quantProb });
    return { status: 200, data: quantProb };
  } catch (err) {
    return formatGeminiError(err);
  }
}
var CALL_SIGNAL_TTL_MS = 12e4;
var callSignalStore = globalThis.__synqCallSignalStore || /* @__PURE__ */ new Map();
globalThis.__synqCallSignalStore = callSignalStore;
function pruneCallMailboxBucket(bucket, now) {
  return bucket.filter((item) => now - item.ts <= CALL_SIGNAL_TTL_MS).slice(-40);
}
function pushCallSignalMailbox(signal) {
  const now = Date.now();
  const id = String(signal.signalId || `${now}-${crypto.randomBytes(3).toString("hex")}`);
  const entry = { id, ts: now, signal };
  const keys = [];
  if (typeof signal.toUserId === "string" && signal.toUserId.trim()) {
    keys.push(`user:${signal.toUserId.trim()}`);
  }
  if (typeof signal.callId === "string" && signal.callId.trim()) {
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
function readCallSignalMailbox(opts) {
  const now = Date.now();
  const since = Number(opts.since || 0) || 0;
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const keys = [];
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
function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data === void 0 ? {} : data));
}
function sendHtml(res, statusCode, html) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(html);
}
var ALLOWED_CALL_SIGNAL_TYPES = /* @__PURE__ */ new Set([
  "call:invite",
  "call:ringing",
  "call:accept",
  "call:reject",
  "call:end",
  "call:offer",
  "call:answer",
  "call:ice",
  "call:media-state"
]);
function stripUnsafeObjectKeys(val, depth = 0) {
  if (depth > 8 || val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    return val.slice(0, 120).map((item) => stripUnsafeObjectKeys(item, depth + 1));
  }
  const clean = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    clean[k] = stripUnsafeObjectKeys(v, depth + 1);
  }
  return clean;
}
var apiRateBuckets = globalThis.__synqRateBuckets || /* @__PURE__ */ new Map();
globalThis.__synqRateBuckets = apiRateBuckets;
function checkApiRateLimit(req, bucket, maxRequests, windowMs) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0]?.trim();
  const ip = fwd || req.socket?.remoteAddress || "anon";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  if (apiRateBuckets.size > 4e3) {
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
function getCallerToken(req) {
  const authHeader = String(req.headers.authorization || "");
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}
function resolveSafeHostOrigin(req) {
  const fwdHost = String(req.headers["x-forwarded-host"] || "").split(",")[0]?.trim();
  const host = (fwdHost || String(req.headers.host || "")).trim();
  if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return "";
  const protoHeader = String(req.headers["x-forwarded-proto"] || "").split(",")[0]?.trim().toLowerCase();
  const proto = protoHeader === "http" || protoHeader === "https" ? protoHeader : "https";
  return `${proto}://${host}`;
}
async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") {
    return stripUnsafeObjectKeys(req.body);
  }
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? stripUnsafeObjectKeys(parsed) : {};
    } catch {
      return {};
    }
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 8 * 1024 * 1024) {
      throw new Error("Payload muito grande.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? stripUnsafeObjectKeys(parsed) : {};
  } catch {
    return {};
  }
}
function normalizeHandle(raw) {
  const cleaned = raw.trim().toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9._]/g, "");
  return `@${cleaned || "user"}`;
}
function buildUserFromSupabase(sbUser, profileRow) {
  const cleanEmail = ((profileRow?.email ? String(profileRow.email) : "") || sbUser.email || "").trim().toLowerCase();
  const founder = cleanEmail === FOUNDER_EMAIL || Boolean(profileRow?.is_founder);
  const metaHandle = String(profileRow?.username || sbUser.user_metadata?.username || "").trim();
  const handle = metaHandle ? normalizeHandle(metaHandle) : normalizeHandle(cleanEmail.split("@")[0] || "user");
  const name = String(profileRow?.display_name || sbUser.user_metadata?.display_name || "").trim() || (founder ? "Fundador SYNQ" : handle.slice(1));
  const remoteTier = String(profileRow?.badge_tier || "");
  const badgeTier = founder ? "platinum" : remoteTier === "blue" || remoteTier === "monochrome" || remoteTier === "gold" ? remoteTier : profileRow?.is_verified ? "blue" : "none";
  return {
    id: sbUser.id,
    name,
    handle,
    email: founder ? FOUNDER_EMAIL : cleanEmail,
    avatar: profileRow?.avatar_url ? String(profileRow.avatar_url) : void 0,
    banner: profileRow?.banner_url ? String(profileRow.banner_url) : "",
    bio: profileRow?.bio ? String(profileRow.bio) : "",
    statusBubble: profileRow?.status_bubble || {
      emoji: "\u{1F311}",
      text: ""
    },
    link: profileRow?.link ? String(profileRow.link) : "",
    bioSong: profileRow?.bio_song || void 0,
    spotifyActivity: profileRow?.spotify_activity || EMPTY_SPOTIFY_ACTIVITY,
    connections: Array.isArray(profileRow?.connections) ? profileRow.connections : DEFAULT_CONNECTIONS,
    badges: founder ? [{ id: "badge-founder", label: "Fundador", dataUrl: OWNER_BADGE_SVG }] : [],
    followersList: Array.isArray(profileRow?.followers_list) ? profileRow.followers_list : [],
    followingList: Array.isArray(profileRow?.following_list) ? profileRow.following_list : [],
    role: founder ? "owner" : profileRow?.role === "moderator" ? "moderator" : profileRow?.role === "owner" ? "owner" : "user",
    badgeTier,
    verified: badgeTier !== "none",
    isFounder: founder,
    isOfficial: false,
    isGhost: false,
    suspended: founder ? false : Boolean(profileRow?.suspended || profileRow?.banned),
    banned: founder ? false : Boolean(profileRow?.banned),
    suspendedReason: founder || !profileRow?.suspended_reason ? void 0 : String(profileRow.suspended_reason),
    warningMessage: founder || !profileRow?.warning_message ? void 0 : String(profileRow.warning_message),
    warningAt: founder || !profileRow?.warning_at ? void 0 : Number(profileRow.warning_at),
    settings: profileRow?.settings || {},
    createdAt: profileRow?.created_at ? new Date(String(profileRow.created_at)).getTime() : Date.now()
  };
}
async function fetchSupabaseUser(accessToken) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${accessToken}`
    }
  });
  if (!res.ok) return null;
  return await res.json();
}
async function fetchSupabaseProfile(userId, authKey) {
  try {
    const keyToUse = authKey || SUPABASE_KEY;
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?select=*&id=eq.${encodeURIComponent(userId)}&limit=1`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${keyToUse}`
        }
      }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    return rows[0] || null;
  } catch {
    return null;
  }
}
async function handler(req, res) {
  try {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "geolocation=(), payment=(), usb=()");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    const urlObj = new URL(req.url || "/", "https://vercel.local");
    const rawQueryPath = urlObj.searchParams.get("__path") || (typeof req.query?.__path === "string" ? req.query.__path : Array.isArray(req.query?.__path) ? req.query.__path[0] : "");
    const rawPathname = urlObj.pathname.replace(/\/+$/, "") || "/";
    const pathname = /^\/api(?:\/index(?:\.[cm]?[jt]s)?)?$/i.test(rawPathname) && rawQueryPath ? `/api/${rawQueryPath.replace(/^\/+/, "").replace(/\/+$/, "")}` : rawPathname;
    const method = (req.method || "GET").toUpperCase();
    if (pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        brand: "SYNQ",
        runtime: "vercel",
        realtimeWs: false
      });
      return;
    }
    if (pathname === "/api/oauth/spotify/callback") {
      const code = urlObj.searchParams.get("code") || "";
      const state = urlObj.searchParams.get("state") || "";
      const error = urlObj.searchParams.get("error") || "";
      const payloadJson = JSON.stringify({
        type: "SPOTIFY_OAUTH_CALLBACK",
        code,
        state,
        error
      }).replace(/</g, "\\u003c");
      const targetOriginJson = JSON.stringify(resolveSafeHostOrigin(req)).replace(/</g, "\\u003c");
      sendHtml(
        res,
        200,
        `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SYNQ \xB7 Spotify</title>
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
    <h1>${error ? "Autoriza\xE7\xE3o cancelada" : "Spotify conectado"}</h1>
    <p>${error ? "Voc\xEA pode fechar esta janela e tentar novamente no SYNQ." : "Concluindo conex\xE3o com sua conta SYNQ\u2026"}</p>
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
    if (pathname === "/api/crypto/markets") {
      if (!checkApiRateLimit(req, "crypto-markets", 120, 6e4)) {
        sendJson(res, 429, { error: "Muitas consultas em sequ\xEAncia. Aguarde alguns segundos.", assets: [] });
        return;
      }
      res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
      const mode = urlObj.searchParams.get("mode") || "all";
      const q = urlObj.searchParams.get("q") || "";
      try {
        const payload = await fetchLiveMarkets({ mode, q });
        sendJson(res, 200, payload);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Servi\xE7o de cota\xE7\xF5es indispon\xEDvel no momento.";
        sendJson(res, 503, { error: msg, assets: [] });
      }
      return;
    }
    if (pathname === "/api/calls/signal") {
      if (!checkApiRateLimit(req, "calls-signal", 90, 1e4)) {
        sendJson(res, 429, { error: "Muitos sinais de chamada em sequ\xEAncia." });
        return;
      }
      const token = getCallerToken(req);
      const sbUser = token ? await fetchSupabaseUser(token) : null;
      if (!sbUser) {
        sendJson(res, 401, { error: "Sess\xE3o obrigat\xF3ria para sinaliza\xE7\xE3o de chamadas." });
        return;
      }
      if (method === "POST") {
        const body = await readJsonBody(req);
        const signal = body.signal || body;
        const sigType = typeof signal?.type === "string" ? signal.type.trim() : "";
        if (!signal || typeof signal !== "object" || !ALLOWED_CALL_SIGNAL_TYPES.has(sigType)) {
          sendJson(res, 400, { error: "Sinal de chamada inv\xE1lido." });
          return;
        }
        if (typeof signal.fromId === "string" && signal.fromId.trim() && signal.fromId.trim() !== sbUser.id) {
          sendJson(res, 403, { error: "Identidade de chamada n\xE3o corresponde \xE0 sess\xE3o atual." });
          return;
        }
        const sanitizedSignal = {
          ...signal,
          type: sigType,
          fromId: sbUser.id,
          callId: typeof signal.callId === "string" ? signal.callId.trim().slice(0, 120) : "",
          toId: typeof signal.toId === "string" ? signal.toId.trim().slice(0, 120) : ""
        };
        const entry = pushCallSignalMailbox(sanitizedSignal);
        sendJson(res, 200, { ok: true, id: entry.id, ts: entry.ts });
        return;
      }
      if (method === "GET") {
        const requestedUserId = urlObj.searchParams.get("userId") || void 0;
        const callId = urlObj.searchParams.get("callId") || void 0;
        if (requestedUserId && requestedUserId !== sbUser.id) {
          sendJson(res, 403, { error: "Sem permiss\xE3o para ler sinais de outro usu\xE1rio." });
          return;
        }
        const since = Number(urlObj.searchParams.get("since") || 0) || 0;
        const rawSignals = readCallSignalMailbox({
          userId: callId ? void 0 : sbUser.id,
          callId,
          since
        });
        const signals = rawSignals.filter((item) => {
          const sig = item.signal;
          return sig.toId === sbUser.id || sig.fromId === sbUser.id || sig.toUserId === sbUser.id;
        });
        sendJson(res, 200, { signals, now: Date.now() });
        return;
      }
    }
    if (pathname === "/api/crypto/ai-analyze" && method === "POST") {
      const body = await readJsonBody(req);
      const result = await runCryptoGeminiAnalysis(body);
      if (result.error) {
        sendJson(res, result.status, { error: result.error });
        return;
      }
      sendJson(res, 200, result.data);
      return;
    }
    if (pathname.startsWith("/api/cinema/")) {
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
      const authHeader = String(req.headers.authorization || "");
      const callerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      const loadRemoteCinema = async () => {
        try {
          const resCinema = await fetch(
            `${SUPABASE_URL}/rest/v1/cinema_state?select=state&id=eq.global&limit=1`,
            {
              headers: {
                apikey: serviceKey || SUPABASE_KEY,
                Authorization: `Bearer ${serviceKey || callerToken || SUPABASE_KEY}`
              }
            }
          );
          if (resCinema.ok) {
            const rows = await resCinema.json();
            if (rows[0]?.state && Array.isArray(rows[0].state.candidates)) {
              return rows[0].state;
            }
          }
        } catch {
        }
        return null;
      };
      const saveRemoteCinema = async (stateToSave, syncScreening = false) => {
        globalThis.__synqCinemaState = stateToSave;
        const writeToken = serviceKey || callerToken;
        if (!writeToken) return;
        try {
          await fetch(`${SUPABASE_URL}/rest/v1/cinema_state`, {
            method: "POST",
            headers: {
              apikey: serviceKey || SUPABASE_KEY,
              Authorization: `Bearer ${writeToken}`,
              "Content-Type": "application/json",
              Prefer: "resolution=merge-duplicates"
            },
            body: JSON.stringify({
              id: "global",
              state: stateToSave,
              updated_at: (/* @__PURE__ */ new Date()).toISOString()
            })
          }).catch(() => void 0);
          if (syncScreening && stateToSave.nowScreening) {
            const wpSync = buildWatchPartySyncFromScreening(stateToSave.nowScreening);
            if (wpSync) {
              await fetch(`${SUPABASE_URL}/rest/v1/watch_party_rooms`, {
                method: "POST",
                headers: {
                  apikey: serviceKey || SUPABASE_KEY,
                  Authorization: `Bearer ${writeToken}`,
                  "Content-Type": "application/json",
                  Prefer: "resolution=merge-duplicates"
                },
                body: JSON.stringify({
                  room_id: wpSync.roomId,
                  video_url: wpSync.videoUrl,
                  title: wpSync.title,
                  playing: true,
                  playback_time: 0,
                  room_shutdown: false,
                  updated_at: (/* @__PURE__ */ new Date()).toISOString()
                })
              }).catch(() => void 0);
            }
          }
        } catch {
        }
      };
      const gCache = globalThis.__synqCinemaState;
      let currentState = await loadRemoteCinema() || gCache || buildEmptyCinemaState();
      const ticked = tickCinemaStateSync(currentState);
      currentState = ticked.state;
      if (ticked.advanced) {
        await saveRemoteCinema(currentState, true);
      }
      if (pathname === "/api/cinema/state" && method === "GET") {
        if (currentState.candidates.length === 0) {
          const curated = await runAutonomousCinemaCuration(currentState, false);
          if (curated.state) {
            currentState = curated.state;
            await saveRemoteCinema(currentState, true);
            sendJson(res, 200, { state: currentState });
            return;
          }
          sendJson(res, curated.status || 503, { error: curated.error || "Falha ao iniciar Cinema IA.", state: currentState });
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
      if (pathname === "/api/cinema/curate" && method === "POST") {
        const curated = await runAutonomousCinemaCuration(currentState, true);
        if (curated.error || !curated.state) {
          sendJson(res, curated.status || 503, { error: curated.error || "Falha ao atualizar programa\xE7\xE3o." });
          return;
        }
        currentState = curated.state;
        await saveRemoteCinema(currentState, false);
        sendJson(res, 200, { state: currentState });
        return;
      }
      if (pathname === "/api/cinema/vote" && method === "POST") {
        const body = await readJsonBody(req);
        const candidateId = String(body.candidateId || "").trim();
        let voterId = String(body.userId || "").trim();
        if (callerToken) {
          const sbUser = await fetchSupabaseUser(callerToken);
          if (sbUser?.id) voterId = sbUser.id;
        }
        if (!candidateId || !voterId) {
          sendJson(res, 400, { error: "Fa\xE7a login para votar na programa\xE7\xE3o do Cinema." });
          return;
        }
        currentState = applyVoteToCinemaState(currentState, candidateId, voterId);
        await saveRemoteCinema(currentState, false);
        sendJson(res, 200, { state: currentState });
        return;
      }
      if (pathname === "/api/cinema/advance" && method === "POST") {
        const { nextState, changedScreening } = advanceCinemaRoundInState(currentState);
        currentState = nextState;
        await saveRemoteCinema(currentState, changedScreening);
        sendJson(res, 200, { state: currentState });
        return;
      }
      if (pathname === "/api/cinema/catalog" && method === "GET") {
        const urlObj2 = new URL(req.url || "/api/cinema/catalog", "http://localhost");
        const query = urlObj2.searchParams.get("q") || "";
        const rawCat = urlObj2.searchParams.get("category") || "all";
        const category = rawCat === "Filme" || rawCat === "S\xE9rie" || rawCat === "Anime" || rawCat === "Ao Vivo" || rawCat === "Gr\xE1tis" ? rawCat : "all";
        const cursor = urlObj2.searchParams.get("cursor") || void 0;
        const page = Number(urlObj2.searchParams.get("page") || 1) || 1;
        const dubbedOnly = urlObj2.searchParams.get("dubbed") === "strict";
        const catalog = await fetchCinemaCatalog({ query, category, cursor, page, dubbedOnly });
        sendJson(res, 200, catalog);
        return;
      }
      if (pathname === "/api/cinema/resolve-trailer" && method === "POST") {
        const body = await readJsonBody(req);
        const title = String(body.title || "").trim();
        if (!title) {
          sendJson(res, 400, { error: "T\xEDtulo obrigat\xF3rio para buscar trailer." });
          return;
        }
        const rawCat = String(body.category || "Filme");
        const category = rawCat === "Anime" || rawCat === "S\xE9rie" || rawCat === "Ao Vivo" ? rawCat : "Filme";
        const resolved = await resolveCinemaTrailerLive({
          title,
          originalTitle: typeof body.originalTitle === "string" ? body.originalTitle : void 0,
          category,
          existingYoutubeId: typeof body.existingYoutubeId === "string" ? body.existingYoutubeId : void 0,
          existingImdbId: typeof body.existingImdbId === "string" ? body.existingImdbId : void 0,
          existingTmdbId: typeof body.existingTmdbId === "string" ? body.existingTmdbId : void 0,
          preferDubbed: body.preferDubbed !== false,
          mode: body.mode === "full" ? "full" : "trailer",
          forceReplace: Boolean(body.forceReplace)
        });
        sendJson(res, 200, resolved);
        return;
      }
      if (pathname === "/api/cinema/nominate" && method === "POST") {
        const body = await readJsonBody(req);
        const candidateInput = body.candidate || {};
        if (!candidateInput.title) {
          sendJson(res, 400, { error: "T\xEDtulo inv\xE1lido para indica\xE7\xE3o." });
          return;
        }
        let voterId = String(body.userId || "").trim();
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
    if (pathname === "/api/auth/me") {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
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
    if (pathname === "/api/auth/supabase-bridge" && method === "POST") {
      const body = await readJsonBody(req);
      const accessToken = String(body.accessToken || "").trim();
      if (!accessToken) {
        sendJson(res, 400, { error: "Token Supabase inv\xE1lido." });
        return;
      }
      const sbUser = await fetchSupabaseUser(accessToken);
      if (!sbUser) {
        sendJson(res, 401, { error: "Sess\xE3o Supabase inv\xE1lida ou expirada." });
        return;
      }
      if (!sbUser.email) {
        sendJson(res, 410, { error: "Modo ID Fantasma foi desativado permanentemente." });
        return;
      }
      const profileRow = await fetchSupabaseProfile(sbUser.id, accessToken);
      const user = buildUserFromSupabase(sbUser, profileRow);
      sendJson(res, 200, { user, token: accessToken });
      return;
    }
    if (pathname === "/api/auth/login" && method === "POST") {
      if (!checkApiRateLimit(req, "auth-login", 20, 6e4)) {
        sendJson(res, 429, { error: "Muitas tentativas de login. Aguarde 1 minuto e tente novamente." });
        return;
      }
      const body = await readJsonBody(req);
      const identifier = String(body.identifier || "").trim().toLowerCase();
      const password = String(body.password || "").trim();
      if (!identifier || !password) {
        sendJson(res, 400, { error: "Informe seu e-mail e senha." });
        return;
      }
      let email = identifier;
      if (!identifier.includes("@") || identifier.startsWith("@")) {
        const handle = identifier.startsWith("@") ? identifier : `@${identifier}`;
        try {
          const lookup = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?select=email&username=ilike.${encodeURIComponent(handle)}&limit=1`,
            { headers: { apikey: SUPABASE_KEY } }
          );
          if (lookup.ok) {
            const rows = await lookup.json();
            if (rows[0]?.email) email = rows[0].email.toLowerCase();
          }
        } catch {
        }
      }
      if (!email.includes("@") || email.startsWith("@")) {
        sendJson(res, 401, {
          error: 'Informe o e-mail da sua conta para entrar ou clique em "Criar Conta".',
          code: "ACCOUNT_NOT_FOUND"
        });
        return;
      }
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ email, password })
      });
      const sbData = await sbRes.json().catch(() => ({}));
      if (!sbRes.ok || !sbData.user || !sbData.access_token) {
        sendJson(res, 401, {
          error: 'E-mail ou senha incorretos. Se ainda n\xE3o criou sua conta na nuvem, clique em "Criar Conta" ou em "Esqueceu a senha?".',
          code: "INVALID_CREDENTIALS"
        });
        return;
      }
      const profileRow = await fetchSupabaseProfile(sbData.user.id, sbData.access_token);
      sendJson(res, 200, {
        user: buildUserFromSupabase(sbData.user, profileRow),
        token: sbData.access_token
      });
      return;
    }
    if (pathname === "/api/auth/register" && method === "POST") {
      if (!checkApiRateLimit(req, "auth-register", 15, 6e4)) {
        sendJson(res, 429, { error: "Muitas cria\xE7\xF5es de conta em sequ\xEAncia. Aguarde um minuto." });
        return;
      }
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "").trim();
      const name = String(body.name || "").trim();
      const handle = normalizeHandle(String(body.handle || email.split("@")[0] || "user"));
      if (!email || !email.includes("@")) {
        sendJson(res, 400, { error: "Informe um e-mail v\xE1lido." });
        return;
      }
      if (password.length < 6) {
        sendJson(res, 400, { error: "A senha precisa ter pelo menos 6 caracteres." });
        return;
      }
      if (handle === OFFICIAL_HANDLE || handle.startsWith("@synq.")) {
        sendJson(res, 403, { error: "Este @handle \xE9 reservado para contas oficiais SYNQ." });
        return;
      }
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          email,
          password,
          data: { username: handle, display_name: name || handle.slice(1) }
        })
      });
      const sbData = await sbRes.json().catch(() => ({}));
      if (!sbRes.ok || !sbData.user) {
        const msg = String(sbData.msg || sbData.error_description || "").toLowerCase();
        if (msg.includes("already registered")) {
          sendJson(res, 409, {
            error: 'Este e-mail j\xE1 est\xE1 cadastrado. Use Entrar ou clique em "Esqueceu a senha?".',
            code: "EMAIL_EXISTS"
          });
          return;
        }
        sendJson(res, 400, { error: sbData.msg || sbData.error_description || "N\xE3o foi poss\xEDvel criar a conta." });
        return;
      }
      const profileRow = sbData.access_token ? await fetchSupabaseProfile(sbData.user.id, sbData.access_token) : null;
      sendJson(res, 200, {
        user: buildUserFromSupabase(sbData.user, profileRow),
        token: sbData.access_token || ""
      });
      return;
    }
    if (pathname === "/api/auth/ghost" && method === "POST") {
      sendJson(res, 410, { error: "Modo ID Fantasma foi desativado permanentemente." });
      return;
    }
    if (pathname === "/api/auth/logout" && method === "POST") {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === "/api/auth/update-password" && method === "POST") {
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      const body = await readJsonBody(req);
      const password = String(body.password || "").trim();
      if (!token) {
        sendJson(res, 401, { error: "Sess\xE3o inv\xE1lida." });
        return;
      }
      if (password.length < 6) {
        sendJson(res, 400, { error: "A nova senha precisa ter pelo menos 6 caracteres." });
        return;
      }
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        method: "PUT",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ password })
      });
      if (!sbRes.ok) {
        sendJson(res, 400, { error: "N\xE3o foi poss\xEDvel atualizar a senha." });
        return;
      }
      sendJson(res, 200, { ok: true });
      return;
    }
    if (pathname === "/api/bootstrap") {
      sendJson(res, 200, {
        authoritative: false,
        brandName: "SYNQ",
        accounts: [
          {
            id: "synq-official",
            name: "SYNQ Official",
            handle: "@synq.official",
            email: "",
            avatar: APP_LOGO,
            banner: "",
            bio: "Canal oficial principal e an\xFAncios da plataforma SYNQ.",
            statusBubble: { emoji: "\u{1F311}", text: "" },
            link: "",
            spotifyActivity: EMPTY_SPOTIFY_ACTIVITY,
            connections: DEFAULT_CONNECTIONS,
            badges: [{ id: "badge-founder", label: "Oficial", dataUrl: OWNER_BADGE_SVG }],
            followersList: [],
            followingList: [],
            role: "owner",
            badgeTier: "platinum",
            verified: true,
            isOfficial: true,
            authorizedUserIds: [],
            createdAt: Date.now()
          }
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
        sentinelaAlerts: []
      });
      return;
    }
    if (pathname === "/api/profiles/search") {
      const q = (urlObj.searchParams.get("q") || "").trim();
      try {
        const filter = q ? `&or=(username.ilike.*${encodeURIComponent(q)}*,display_name.ilike.*${encodeURIComponent(q)}*)` : "";
        const fullPublicCols = "id,username,display_name,avatar_url,banner_url,bio,link,is_verified,is_founder,badge_tier,role,followers_list,following_list,connections,spotify_activity,status_bubble,bio_song,settings,suspended,banned,suspended_reason,warning_message,warning_at,created_at";
        const corePublicCols = "id,username,display_name,avatar_url,banner_url,bio,link,is_verified,is_founder,badge_tier,role,followers_list,following_list,connections,spotify_activity,status_bubble,bio_song,settings,created_at";
        let r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=${fullPublicCols}&limit=30${filter}`, {
          headers: { apikey: SUPABASE_KEY }
        });
        if (!r.ok && r.status === 400) {
          r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=${corePublicCols}&limit=30${filter}`, {
            headers: { apikey: SUPABASE_KEY }
          });
        }
        if (r.ok) {
          const rows = await r.json();
          const profiles = rows.filter((row) => {
            if (!(row.is_founder || !row.suspended && !row.banned)) return false;
            const handle = String(row.username || "").trim().toLowerCase();
            const dName = String(row.display_name || "").trim();
            if (handle.startsWith("@ghost_") || String(row.id || "").startsWith("ghost-")) return false;
            if (!row.is_founder && /^fantasma\s/i.test(dName)) return false;
            return true;
          }).map((row) => ({
            id: String(row.id),
            name: String(row.display_name || row.username || "Usu\xE1rio"),
            handle: String(row.username || "@user"),
            email: "",
            avatar: row.avatar_url ? String(row.avatar_url) : void 0,
            banner: row.banner_url ? String(row.banner_url) : "",
            bio: String(row.bio || ""),
            statusBubble: row.status_bubble || { emoji: "", text: "" },
            link: String(row.link || ""),
            spotifyActivity: row.spotify_activity || EMPTY_SPOTIFY_ACTIVITY,
            connections: Array.isArray(row.connections) ? row.connections : DEFAULT_CONNECTIONS,
            badges: [],
            followersList: Array.isArray(row.followers_list) ? row.followers_list : [],
            followingList: Array.isArray(row.following_list) ? row.following_list : [],
            settings: {
              privateAccount: Boolean(row.settings?.privateAccount)
            },
            role: row.is_founder ? "owner" : row.role === "moderator" ? "moderator" : "user",
            isFounder: Boolean(row.is_founder),
            badgeTier: String(row.badge_tier || "none"),
            verified: Boolean(row.is_verified),
            createdAt: row.created_at ? new Date(String(row.created_at)).getTime() : Date.now()
          }));
          sendJson(res, 200, { profiles });
          return;
        }
      } catch {
      }
      sendJson(res, 200, { profiles: [] });
      return;
    }
    if (pathname === "/api/admin/action" && method === "POST") {
      if (!checkApiRateLimit(req, "admin-action", 40, 6e4)) {
        sendJson(res, 429, { error: "Limite de requisi\xE7\xF5es administrativas excedido." });
        return;
      }
      const token = getCallerToken(req);
      if (!token) {
        sendJson(res, 401, { error: "Sess\xE3o inv\xE1lida." });
        return;
      }
      const sbUser = await fetchSupabaseUser(token);
      if (!sbUser) {
        sendJson(res, 401, { error: "Sess\xE3o Supabase expirada." });
        return;
      }
      const callerEmail = (sbUser.email || "").trim().toLowerCase();
      const callerIsFounder = callerEmail === FOUNDER_EMAIL;
      const callerProfile = !callerIsFounder ? await fetchSupabaseProfile(sbUser.id, token) : null;
      if (!callerIsFounder && (callerProfile?.suspended || callerProfile?.banned)) {
        sendJson(res, 403, { error: "Conta suspensa ou banida n\xE3o pode executar a\xE7\xF5es administrativas." });
        return;
      }
      const callerIsModerator = !callerIsFounder && callerProfile?.role === "moderator";
      if (!callerIsFounder && !callerIsModerator) {
        sendJson(res, 403, { error: "Acesso restrito ao Fundador ou Moderadores." });
        return;
      }
      const body = await readJsonBody(req);
      const action = String(body.action || "");
      const payload = body.payload && typeof body.payload === "object" ? body.payload : {};
      const founderOnlyActions = /* @__PURE__ */ new Set([
        "set_role",
        "set_brand",
        "create_official",
        "grant_official",
        "revoke_official"
      ]);
      if (!callerIsFounder && founderOnlyActions.has(action)) {
        sendJson(res, 403, { error: "Esta a\xE7\xE3o administrativa \xE9 exclusiva do Fundador." });
        return;
      }
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
      const targetId = payload.targetUserId ? String(payload.targetUserId) : "";
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId);
      if (isUuid) {
        const targetProfile = await fetchSupabaseProfile(targetId, serviceKey || token);
        if (targetProfile?.is_founder || String(targetProfile?.email || "").toLowerCase() === FOUNDER_EMAIL) {
          sendJson(res, 403, { error: "A conta Fundador \xE9 protegida." });
          return;
        }
        if (!callerIsFounder && targetProfile && (targetProfile.role === "owner" || targetProfile.role === "moderator")) {
          sendJson(res, 403, { error: "Moderadores n\xE3o podem alterar outros moderadores ou administradores." });
          return;
        }
      }
      const writeAuthToken = serviceKey || token;
      const writeApiKey = serviceKey || SUPABASE_KEY;
      if (isUuid && writeAuthToken) {
        const adminHeaders = {
          apikey: writeApiKey,
          Authorization: `Bearer ${writeAuthToken}`,
          "Content-Type": "application/json",
          Prefer: "return=representation"
        };
        if (action === "delete_user") {
          try {
            const reasonText = String(payload.reason || "Conta exclu\xEDda pela administra\xE7\xE3o.");
            try {
              const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_moderate_user`, {
                method: "POST",
                headers: {
                  apikey: writeApiKey,
                  Authorization: `Bearer ${writeAuthToken}`,
                  "Content-Type": "application/json"
                },
                body: JSON.stringify({
                  target_user_id: targetId,
                  action_type: "delete",
                  reason: reasonText
                })
              });
              if (rpcRes.ok) {
                if (serviceKey) {
                  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
                    method: "DELETE",
                    headers: {
                      apikey: serviceKey,
                      Authorization: `Bearer ${serviceKey}`
                    }
                  }).catch(() => void 0);
                }
                sendJson(res, 200, { ok: true, persistedCloud: true });
                return;
              }
            } catch {
            }
            const targetProfile = await fetchSupabaseProfile(targetId, writeAuthToken);
            const targetEmail = String(targetProfile?.email || "").trim().toLowerCase();
            if (targetEmail !== FOUNDER_EMAIL) {
              await fetch(`${SUPABASE_URL}/rest/v1/account_bans`, {
                method: "POST",
                headers: {
                  apikey: writeApiKey,
                  Authorization: `Bearer ${writeAuthToken}`,
                  "Content-Type": "application/json",
                  Prefer: "resolution=merge-duplicates"
                },
                body: JSON.stringify({
                  id: targetId,
                  email: targetEmail || null,
                  action_type: "deleted",
                  reason: reasonText
                })
              }).catch(() => void 0);
            }
            await Promise.all([
              fetch(`${SUPABASE_URL}/rest/v1/likes?user_id=eq.${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0),
              fetch(`${SUPABASE_URL}/rest/v1/comments?author_id=eq.${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0),
              fetch(`${SUPABASE_URL}/rest/v1/follows?or=(follower_id.eq.${encodeURIComponent(targetId)},following_id.eq.${encodeURIComponent(targetId)})`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0),
              fetch(`${SUPABASE_URL}/rest/v1/posts?author_id=eq.${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0),
              fetch(`${SUPABASE_URL}/rest/v1/stories?author_id=eq.${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0),
              fetch(`${SUPABASE_URL}/rest/v1/highlights?owner_id=eq.${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0),
              fetch(`${SUPABASE_URL}/rest/v1/chat_notes?user_id=eq.${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: adminHeaders
              }).catch(() => void 0)
            ]);
            const delProfile = await fetch(
              `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`,
              { method: "DELETE", headers: adminHeaders }
            );
            if (serviceKey) {
              await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
                method: "DELETE",
                headers: {
                  apikey: serviceKey,
                  Authorization: `Bearer ${serviceKey}`
                }
              }).catch(() => void 0);
            }
            if (delProfile.ok) {
              sendJson(res, 200, { ok: true, persistedCloud: true });
              return;
            }
          } catch {
          }
        }
        let patchBody = null;
        if (action === "set_badge") {
          const rawTier = String(payload.tier || "none");
          const safeTier = rawTier === "blue" || rawTier === "monochrome" || rawTier === "gold" ? rawTier : rawTier === "platinum" ? "gold" : "none";
          try {
            const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_set_badge_tier`, {
              method: "POST",
              headers: {
                apikey: writeApiKey,
                Authorization: `Bearer ${writeAuthToken}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ target_user_id: targetId, new_tier: safeTier })
            });
            if (rpcRes.ok) {
              sendJson(res, 200, { ok: true, persistedCloud: true });
              return;
            }
          } catch {
          }
          patchBody = { badge_tier: safeTier, is_verified: safeTier !== "none" };
        } else if (action === "set_role") {
          const nextRole = payload.role === "moderator" ? "moderator" : "user";
          try {
            const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_set_user_role`, {
              method: "POST",
              headers: {
                apikey: writeApiKey,
                Authorization: `Bearer ${writeAuthToken}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ target_user_id: targetId, new_role: nextRole })
            });
            if (rpcRes.ok) {
              sendJson(res, 200, { ok: true, persistedCloud: true });
              return;
            }
          } catch {
          }
          patchBody = { role: nextRole };
        } else if (action === "suspend_user" || action === "ban_user" || action === "warn_user") {
          const modType = action === "ban_user" ? "ban" : action === "warn_user" ? "warn" : payload.suspended ? "suspend" : "unsuspend";
          const modReason = String(
            payload.reason || (modType === "ban" ? "Conta banida permanentemente pela administra\xE7\xE3o." : modType === "warn" ? "Aviso oficial da administra\xE7\xE3o SYNQ." : payload.suspended ? "Conta suspensa pela administra\xE7\xE3o." : "")
          );
          try {
            const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_moderate_user`, {
              method: "POST",
              headers: {
                apikey: writeApiKey,
                Authorization: `Bearer ${writeAuthToken}`,
                "Content-Type": "application/json"
              },
              body: JSON.stringify({
                target_user_id: targetId,
                action_type: modType,
                reason: modReason
              })
            });
            if (rpcRes.ok) {
              sendJson(res, 200, { ok: true, persistedCloud: true });
              return;
            }
          } catch {
          }
          if (action === "suspend_user") {
            const suspended = Boolean(payload.suspended);
            patchBody = {
              suspended,
              banned: false,
              suspended_reason: suspended ? modReason : null
            };
          } else if (action === "ban_user") {
            patchBody = {
              suspended: true,
              banned: true,
              suspended_reason: modReason
            };
          } else {
            patchBody = {
              warning_message: modReason,
              warning_at: (/* @__PURE__ */ new Date()).toISOString()
            };
          }
        }
        if (patchBody) {
          try {
            const idFilter = action === "set_badge" && callerIsFounder ? `id=eq.${encodeURIComponent(targetId)}` : `id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`;
            const patchRes = await fetch(
              `${SUPABASE_URL}/rest/v1/profiles?${idFilter}`,
              {
                method: "PATCH",
                headers: adminHeaders,
                body: JSON.stringify(patchBody)
              }
            );
            if (patchRes.ok) {
              if (action === "ban_user") {
                const targetProfile = await fetchSupabaseProfile(targetId, writeAuthToken);
                const targetEmail = String(targetProfile?.email || "").trim().toLowerCase();
                if (targetEmail !== FOUNDER_EMAIL) {
                  await fetch(`${SUPABASE_URL}/rest/v1/account_bans`, {
                    method: "POST",
                    headers: {
                      apikey: writeApiKey,
                      Authorization: `Bearer ${writeAuthToken}`,
                      "Content-Type": "application/json",
                      Prefer: "resolution=merge-duplicates"
                    },
                    body: JSON.stringify({
                      id: targetId,
                      email: targetEmail || null,
                      action_type: "banned",
                      reason: String(payload.reason || "Conta banida permanentemente pela administra\xE7\xE3o.")
                    })
                  }).catch(() => void 0);
                }
              } else if (action === "suspend_user" && !payload.suspended) {
                await fetch(
                  `${SUPABASE_URL}/rest/v1/account_bans?id=eq.${encodeURIComponent(targetId)}`,
                  { method: "DELETE", headers: adminHeaders }
                ).catch(() => void 0);
              }
              sendJson(res, 200, { ok: true, persistedCloud: true });
              return;
            }
          } catch {
          }
        }
      }
      sendJson(res, 200, { ok: true, skippedCloud: true });
      return;
    }
    if (pathname.startsWith("/api/profiles/") && method === "DELETE") {
      const targetId = decodeURIComponent(pathname.slice("/api/profiles/".length).replace(/\/+$/, ""));
      const authHeader = String(req.headers.authorization || "");
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) {
        sendJson(res, 401, { error: "Sess\xE3o inv\xE1lida para excluir conta." });
        return;
      }
      const sbUser = await fetchSupabaseUser(token);
      if (!sbUser) {
        sendJson(res, 401, { error: "Sess\xE3o expirada." });
        return;
      }
      const callerEmail = (sbUser.email || "").trim().toLowerCase();
      const callerIsFounder = callerEmail === FOUNDER_EMAIL;
      if (sbUser.id !== targetId && !callerIsFounder) {
        sendJson(res, 403, { error: "Sem permiss\xE3o para excluir esta conta." });
        return;
      }
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
      const writeToken = serviceKey || token;
      const writeKey = serviceKey || SUPABASE_KEY;
      const targetProfile = await fetchSupabaseProfile(targetId, writeToken);
      const targetEmail = String(targetProfile?.email || (sbUser.id === targetId ? callerEmail : "")).trim().toLowerCase();
      if (targetProfile?.is_founder || targetProfile?.is_official || targetEmail === FOUNDER_EMAIL) {
        sendJson(res, 403, { error: "Contas Fundador ou Oficiais s\xE3o protegidas contra exclus\xE3o." });
        return;
      }
      if (sbUser.id === targetId) {
        try {
          const rpcRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/delete_own_account`, {
            method: "POST",
            headers: {
              apikey: SUPABASE_KEY,
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json"
            },
            body: "{}"
          });
          if (rpcRes.ok) {
            sendJson(res, 200, { ok: true, persistedCloud: true });
            return;
          }
        } catch {
        }
      }
      const adminHeaders = {
        apikey: writeKey,
        Authorization: `Bearer ${writeToken}`,
        "Content-Type": "application/json",
        Prefer: "return=representation"
      };
      try {
        await fetch(`${SUPABASE_URL}/rest/v1/account_bans`, {
          method: "POST",
          headers: {
            apikey: writeKey,
            Authorization: `Bearer ${writeToken}`,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates"
          },
          body: JSON.stringify({
            id: targetId,
            email: targetEmail || null,
            action_type: "deleted",
            reason: sbUser.id === targetId ? "Conta exclu\xEDda pelo pr\xF3prio usu\xE1rio." : "Conta exclu\xEDda pela administra\xE7\xE3o."
          })
        }).catch(() => void 0);
        await Promise.all([
          fetch(`${SUPABASE_URL}/rest/v1/likes?user_id=eq.${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0),
          fetch(`${SUPABASE_URL}/rest/v1/comments?author_id=eq.${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0),
          fetch(`${SUPABASE_URL}/rest/v1/follows?or=(follower_id.eq.${encodeURIComponent(targetId)},following_id.eq.${encodeURIComponent(targetId)})`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0),
          fetch(`${SUPABASE_URL}/rest/v1/posts?author_id=eq.${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0),
          fetch(`${SUPABASE_URL}/rest/v1/stories?author_id=eq.${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0),
          fetch(`${SUPABASE_URL}/rest/v1/highlights?owner_id=eq.${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0),
          fetch(`${SUPABASE_URL}/rest/v1/chat_notes?user_id=eq.${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: adminHeaders
          }).catch(() => void 0)
        ]);
        const delProfile = await fetch(
          `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`,
          { method: "DELETE", headers: adminHeaders }
        );
        if (serviceKey) {
          await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(targetId)}`, {
            method: "DELETE",
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`
            }
          }).catch(() => void 0);
        }
        if (delProfile.ok) {
          sendJson(res, 200, { ok: true, persistedCloud: true });
          return;
        }
        sendJson(res, 500, { error: "Execute o script supabase/schema.sql no Supabase para habilitar exclus\xE3o na nuvem." });
        return;
      } catch {
        sendJson(res, 500, { error: "Erro ao excluir conta na nuvem." });
        return;
      }
    }
    const chatMsgMatch = pathname.match(/^\/api\/chats\/([^/]+)\/messages\/([^/]+)$/);
    if (chatMsgMatch && method === "DELETE") {
      const chatId = decodeURIComponent(chatMsgMatch[1]);
      const msgId = decodeURIComponent(chatMsgMatch[2]);
      const token = getCallerToken(req);
      if (!token) {
        sendJson(res, 401, { error: "Sess\xE3o obrigat\xF3ria para apagar mensagens." });
        return;
      }
      const sbUser = await fetchSupabaseUser(token);
      if (!sbUser) {
        sendJson(res, 401, { error: "Sess\xE3o expirada." });
        return;
      }
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
      const writeToken = serviceKey || token;
      const writeKey = serviceKey || SUPABASE_KEY;
      const callerEmail = (sbUser.email || "").trim().toLowerCase();
      const callerIsFounder = callerEmail === FOUNDER_EMAIL;
      const callerProfile = !callerIsFounder ? await fetchSupabaseProfile(sbUser.id, token) : null;
      const callerIsActiveMod = !callerIsFounder && callerProfile?.role === "moderator" && !callerProfile?.suspended && !callerProfile?.banned;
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
          )
        ]);
        const msgRows = msgRes.ok ? await msgRes.json() : [];
        const chatRows = chatRes.ok ? await chatRes.json() : [];
        const targetMsg = msgRows[0];
        const targetChat = chatRows[0];
        if (!targetMsg) {
          sendJson(res, 200, { ok: true, mode: "vercel", msgId });
          return;
        }
        const isParticipant = Boolean(targetChat) && (targetChat.owner_id === sbUser.id || Array.isArray(targetChat.participant_ids) && targetChat.participant_ids.includes(sbUser.id));
        const canDelete = callerIsFounder || callerIsActiveMod || targetMsg.sender_id === sbUser.id || Boolean(targetChat) && !targetChat.is_official && isParticipant;
        if (!canDelete) {
          sendJson(res, 403, { error: "Sem permiss\xE3o para apagar esta mensagem." });
          return;
        }
        const delRes = await fetch(
          `${SUPABASE_URL}/rest/v1/chat_messages?id=eq.${encodeURIComponent(msgId)}&chat_id=eq.${encodeURIComponent(chatId)}`,
          {
            method: "DELETE",
            headers: readHeaders
          }
        );
        if (delRes.ok) {
          sendJson(res, 200, { ok: true, deleted: true, msgId });
          return;
        }
      } catch {
      }
      sendJson(res, 200, { ok: true, mode: "vercel", msgId });
      return;
    }
    if (pathname.startsWith("/api/posts") || pathname.startsWith("/api/stories") || pathname.startsWith("/api/highlights") || pathname.startsWith("/api/chats") || pathname.startsWith("/api/notes") || pathname.startsWith("/api/profiles") || pathname.startsWith("/api/watch-party") || pathname.startsWith("/api/requests") || pathname.startsWith("/api/reports") || pathname.startsWith("/api/notifications") || pathname.startsWith("/api/announcements") || pathname.startsWith("/api/sentinela")) {
      sendJson(res, 200, { ok: true, mode: "vercel" });
      return;
    }
    sendJson(res, 404, { error: "Rota de API n\xE3o encontrada." });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro interno no servidor.";
    if (!res.headersSent) {
      sendJson(res, 500, { error: msg });
    }
  }
}
export {
  computeQuantitativeMetrics,
  config,
  handler as default,
  fetchLiveMarkets,
  formatCompactUsd,
  pushCallSignalMailbox,
  readCallSignalMailbox,
  runCryptoGeminiAnalysis
};
