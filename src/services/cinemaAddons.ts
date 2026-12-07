import { sanitizeSingleLineInput, sanitizeStrictHttpsAddonUrl, sanitizeStrictHttpsStreamUrl } from '@/utils/sanitize';
import type { CinemaCandidate, CinemaCategory } from '@/components/CinemaView';

export type LocalAddonKind = 'stremio' | 'm3u' | 'json';

export interface LocalAddonCatalogSpec {
  type: string;
  id: string;
  name?: string;
  supportsSearch?: boolean;
}

export const ADDON_PRESET_TAGS = [
  'Dublado PT-BR',
  'Anime',
  'Ação',
  'Filmes',
  'Séries',
  'Infantil',
  'Comédia',
  'Terror',
  'Sci-Fi',
  'Ao Vivo',
] as const;

export interface LocalAddonEntry {
  id: string;
  kind: LocalAddonKind;
  name: string;
  manifestUrl: string;
  description?: string;
  types: string[];
  streamTypes?: string[];
  idPrefixes: string[];
  catalogs: LocalAddonCatalogSpec[];
  hasStreamResource: boolean;
  hasMetaResource?: boolean;
  configurationRequired?: boolean;
  tags?: string[];
  itemsCount?: number;
  addedAt: number;
}

export interface LocalAddonSubtitle {
  id: string;
  url: string;
  lang: string;
}

export type AddonPlaybackMode = 'hls' | 'video' | 'iframe' | 'youtube' | 'external';

export interface LocalAddonStream {
  id: string;
  addonId: string;
  addonName: string;
  title: string;
  url?: string;
  ytId?: string;
  externalUrl?: string;
  subtitles?: LocalAddonSubtitle[];
  playbackMode: AddonPlaybackMode;
  isDubbedPtBr?: boolean;
}

export interface ParsedPlaylistEntry {
  id: string;
  title: string;
  group?: string;
  logo?: string;
  url: string;
  playbackMode: 'hls' | 'video';
}

const LOCAL_ADDONS_STORAGE_KEY = 'synq_local_cinema_addons_v2';
const LEGACY_ADDONS_STORAGE_KEY = 'synq_local_cinema_addons_v1';
const LOCAL_ADDON_DISCLAIMER_KEY = 'synq_local_addon_disclaimer_v1';
const PLAYLIST_ITEMS_PREFIX = 'synq_local_addon_items_';

const memoryPlaylistCache = new Map<string, ParsedPlaylistEntry[]>();

function normalizeTextForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectPtBrCue(raw: string): boolean {
  const s = String(raw || '');
  return /\b(?:pt-?br|dublado|dub|portugu[eê]s|brasil|nacional|audio\s*br|dual\s*audio)\b|\[(?:pt|br|dub)\]|🇧🇷|🇵🇹/i.test(
    s
  );
}

export function detectAddonAutoTags(input: {
  name: string;
  description?: string;
  manifestUrl: string;
  types: string[];
  catalogs: LocalAddonCatalogSpec[];
  groupSamples?: string[];
}): string[] {
  const blob = [
    input.name,
    input.description || '',
    input.manifestUrl,
    ...input.types,
    ...input.catalogs.map((c) => `${c.type} ${c.id} ${c.name || ''}`),
    ...(input.groupSamples || []),
  ].join(' ');

  const tags = new Set<string>();
  if (detectPtBrCue(blob) || /brazuc|mico|superflix|redecanais|animesbr|ptbr|brasil/i.test(blob)) {
    tags.add('Dublado PT-BR');
  }
  if (
    input.types.some((t) => t.toLowerCase() === 'anime') ||
    /\banime|otaku|kitsu|anilist|shonen|crunchy/i.test(blob)
  ) {
    tags.add('Anime');
  }
  if (/\ba[cç][aã]o|action\b/i.test(blob)) tags.add('Ação');
  if (input.types.some((t) => t.toLowerCase() === 'movie') || /\bfilme|movies?\b/i.test(blob)) {
    tags.add('Filmes');
  }
  if (input.types.some((t) => t.toLowerCase() === 'series') || /\bs[eé]rie|series?\b/i.test(blob)) {
    tags.add('Séries');
  }
  if (/\binfantil|desenho|kids|cartoon\b/i.test(blob)) tags.add('Infantil');
  if (
    input.types.some((t) => t.toLowerCase() === 'tv' || t.toLowerCase() === 'channel') ||
    /\biptv|ao\s*vivo|live|tv|canais|canal\b/i.test(blob)
  ) {
    tags.add('Ao Vivo');
  }

  return Array.from(tags);
}

export function matchesAddonGenreFilter(item: CinemaCandidate, genreKey: string): boolean {
  if (!genreKey || genreKey === 'Todos') return true;
  const hay = `${item.category} ${item.genre} ${item.title} ${item.synopsisPtBr} ${item.languageLabel || ''}`.toLowerCase();
  const hayNorm = hay.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  switch (genreKey) {
    case 'Anime':
      return item.category === 'Anime' || /\banime|shonen|isekai|mecha|seinen|animacao\b/i.test(hayNorm);
    case 'Ação':
      return /\bacao|action|aventura|adventure|luta|fight|guerra|war|super-?heroi|hero\b/i.test(hayNorm);
    case 'Filmes':
      return item.category === 'Filme';
    case 'Séries':
      return item.category === 'Série';
    case 'Infantil':
      return /\bdesenho|infantil|kids|family|familia|cartoon|animation|animacao\b/i.test(hayNorm);
    case 'Comédia':
      return /\bcomedia|comedy|humor\b/i.test(hayNorm);
    case 'Terror':
      return /\bterror|horror|suspense|thriller|misterio|mystery|crime\b/i.test(hayNorm);
    case 'Sci-Fi':
      return /\bficcao|sci-?fi|science fiction|fantasia|fantasy|cyberpunk\b/i.test(hayNorm);
    case 'Ao Vivo':
      return item.category === 'Ao Vivo' || /\bao vivo|live|tv|24h|canal\b/i.test(hayNorm);
    default:
      return hayNorm.includes(genreKey.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  }
}

export function classifyUrlPlaybackMode(
  url: string,
  behaviorHints?: { notWebReady?: boolean }
): 'hls' | 'video' | 'iframe' {
  if (/\.m3u8(?:$|\?)|[/?&]format=m3u8\b|\/hls(?:\/|\?|$)/i.test(url)) {
    return 'hls';
  }
  if (/\.(?:html?|php|asp)(?:$|\?)|\/embed(?:\/|\?|$)|\/player(?:\/|\?|$)|\/watch(?:\/|\?|$)/i.test(url)) {
    return 'iframe';
  }
  if (behaviorHints?.notWebReady === true && !/\.(?:mp4|webm|ogg|m4v|mov)(?:$|\?)/i.test(url)) {
    return 'video';
  }
  return 'video';
}

export function readLocalAddonDisclaimerAccepted(): boolean {
  try {
    return localStorage.getItem(LOCAL_ADDON_DISCLAIMER_KEY) === 'accepted';
  } catch {
    return false;
  }
}

export function saveLocalAddonDisclaimerAccepted(): void {
  try {
    localStorage.setItem(LOCAL_ADDON_DISCLAIMER_KEY, 'accepted');
  } catch {
    // ignore storage errors
  }
}

export function readLocalAddons(): LocalAddonEntry[] {
  const valid: LocalAddonEntry[] = [];
  const seen = new Set<string>();

  const ingest = (rawJson: string | null) => {
    if (!rawJson) return;
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Partial<LocalAddonEntry>;
        if (typeof obj.id !== 'string' || typeof obj.manifestUrl !== 'string') continue;
        const safeUrl = sanitizeStrictHttpsAddonUrl(obj.manifestUrl);
        if (!safeUrl || seen.has(safeUrl)) continue;
        seen.add(safeUrl);
        const cleanName = sanitizeSingleLineInput(obj.name || 'Addon Local', 60) || 'Addon Local';
        const cleanDesc = obj.description ? sanitizeSingleLineInput(obj.description, 160) : undefined;
        const cleanTypes = Array.isArray(obj.types)
          ? obj.types.filter((t): t is string => typeof t === 'string').slice(0, 12)
          : ['movie', 'series'];
        const cleanCatalogs = Array.isArray(obj.catalogs)
          ? obj.catalogs
              .filter(
                (c): c is LocalAddonCatalogSpec =>
                  Boolean(c && typeof c === 'object' && typeof c.type === 'string' && typeof c.id === 'string')
              )
              .slice(0, 20)
          : [];
        valid.push({
          id: obj.id,
          kind: obj.kind === 'm3u' || obj.kind === 'json' ? obj.kind : 'stremio',
          name: cleanName,
          manifestUrl: safeUrl,
          description: cleanDesc,
          types: cleanTypes,
          streamTypes: Array.isArray(obj.streamTypes)
            ? obj.streamTypes.filter((t): t is string => typeof t === 'string').slice(0, 12)
            : undefined,
          idPrefixes: Array.isArray(obj.idPrefixes)
            ? obj.idPrefixes.filter((p): p is string => typeof p === 'string').slice(0, 16)
            : [],
          catalogs: cleanCatalogs,
          hasStreamResource: obj.hasStreamResource !== false,
          hasMetaResource: typeof obj.hasMetaResource === 'boolean' ? obj.hasMetaResource : undefined,
          configurationRequired: Boolean(obj.configurationRequired),
          tags: Array.isArray(obj.tags)
            ? obj.tags.filter((t): t is string => typeof t === 'string').slice(0, 12)
            : detectAddonAutoTags({
                name: cleanName,
                description: cleanDesc,
                manifestUrl: safeUrl,
                types: cleanTypes,
                catalogs: cleanCatalogs,
              }),
          itemsCount: typeof obj.itemsCount === 'number' ? obj.itemsCount : undefined,
          addedAt: typeof obj.addedAt === 'number' ? obj.addedAt : Date.now(),
        });
      }
    } catch {
      // ignore corrupted entry
    }
  };

  try {
    ingest(localStorage.getItem(LOCAL_ADDONS_STORAGE_KEY));
    if (valid.length === 0) {
      ingest(localStorage.getItem(LEGACY_ADDONS_STORAGE_KEY));
    }
  } catch {
    // ignore storage errors
  }

  return valid;
}

export function saveLocalAddons(list: LocalAddonEntry[]): void {
  try {
    localStorage.setItem(LOCAL_ADDONS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function removePlaylistCacheForAddon(addonId: string): void {
  memoryPlaylistCache.delete(addonId);
  try {
    localStorage.removeItem(`${PLAYLIST_ITEMS_PREFIX}${addonId}`);
  } catch {
    // ignore
  }
}

function savePlaylistCacheForAddon(addonId: string, entries: ParsedPlaylistEntry[]): void {
  memoryPlaylistCache.set(addonId, entries);
  try {
    // Cap persisted playlist cache to keep localStorage responsive
    localStorage.setItem(`${PLAYLIST_ITEMS_PREFIX}${addonId}`, JSON.stringify(entries.slice(0, 500)));
  } catch {
    // ignore quota errors; memoryPlaylistCache keeps full entries for session
  }
}

function loadPlaylistCacheFromStorage(addonId: string): ParsedPlaylistEntry[] | null {
  const mem = memoryPlaylistCache.get(addonId);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(`${PLAYLIST_ITEMS_PREFIX}${addonId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const cleaned = parsed.filter(
      (x): x is ParsedPlaylistEntry =>
        Boolean(
          x &&
            typeof x === 'object' &&
            typeof (x as ParsedPlaylistEntry).title === 'string' &&
            typeof (x as ParsedPlaylistEntry).url === 'string' &&
            sanitizeStrictHttpsStreamUrl((x as ParsedPlaylistEntry).url)
        )
    );
    memoryPlaylistCache.set(addonId, cleaned);
    return cleaned;
  } catch {
    return null;
  }
}

export function buildStremioEndpointUrl(manifestUrl: string, endpointPath: string): string | null {
  const safe = sanitizeStrictHttpsAddonUrl(manifestUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const cleanPath = parsed.pathname
      .replace(/\/manifest\.json$/i, '')
      .replace(/\/configure$/i, '')
      .replace(/\/+$/, '');
    const normalizedEndpoint = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
    return `${parsed.origin}${cleanPath}${normalizedEndpoint}${parsed.search}`;
  } catch {
    return null;
  }
}

function parseM3uPlaylistText(text: string, fallbackUrl: string): {
  entries: ParsedPlaylistEntry[];
  isSingleMasterHls: boolean;
} {
  const lines = text.split(/\r?\n/);
  if (lines.some((l) => /^#EXT-X-STREAM-INF/i.test(l.trim()))) {
    const safeSelf = sanitizeStrictHttpsStreamUrl(fallbackUrl);
    return {
      isSingleMasterHls: Boolean(safeSelf),
      entries: safeSelf
        ? [
            {
              id: 'm3u-master-0',
              title: sanitizeSingleLineInput(new URL(safeSelf).hostname, 60) || 'Stream HLS',
              url: safeSelf,
              playbackMode: 'hls',
            },
          ]
        : [],
    };
  }

  const entries: ParsedPlaylistEntry[] = [];
  let pendingTitle = '';
  let pendingGroup = '';
  let pendingLogo = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const commaIdx = line.lastIndexOf(',');
      pendingTitle = commaIdx >= 0 ? sanitizeSingleLineInput(line.slice(commaIdx + 1), 100) : '';
      const grpMatch = line.match(/group-title="([^"]*)"/i);
      pendingGroup = grpMatch ? sanitizeSingleLineInput(grpMatch[1], 50) : '';
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      pendingLogo = (logoMatch && sanitizeStrictHttpsStreamUrl(logoMatch[1])) || '';
      continue;
    }
    if (line.startsWith('#')) continue;

    const validUrl = sanitizeStrictHttpsStreamUrl(line);
    if (validUrl) {
      const mode = classifyUrlPlaybackMode(validUrl);
      entries.push({
        id: `m3u-${entries.length}`,
        title: pendingTitle || sanitizeSingleLineInput(new URL(validUrl).pathname.split('/').pop() || 'Canal', 80),
        group: pendingGroup || undefined,
        logo: pendingLogo || undefined,
        url: validUrl,
        playbackMode: mode === 'hls' ? 'hls' : 'video',
      });
      if (entries.length >= 2500) break;
    }
    pendingTitle = '';
    pendingGroup = '';
    pendingLogo = '';
  }

  return { entries, isSingleMasterHls: false };
}

function extractGenericJsonPlaylist(json: unknown): ParsedPlaylistEntry[] {
  const rawList: unknown[] = Array.isArray(json)
    ? json
    : json && typeof json === 'object'
      ? ((json as Record<string, unknown>).items as unknown[]) ||
        ((json as Record<string, unknown>).channels as unknown[]) ||
        ((json as Record<string, unknown>).streams as unknown[]) ||
        ((json as Record<string, unknown>).results as unknown[]) ||
        ((json as Record<string, unknown>).list as unknown[]) ||
        ((json as Record<string, unknown>).movies as unknown[]) ||
        []
      : [];

  if (!Array.isArray(rawList)) return [];

  const entries: ParsedPlaylistEntry[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const rawUrl =
      obj.url ?? obj.stream_url ?? obj.streamUrl ?? obj.hls ?? obj.mp4 ?? obj.stream ?? obj.link;
    const validUrl = sanitizeStrictHttpsStreamUrl(rawUrl);
    if (!validUrl) continue;

    const rawTitle = obj.title ?? obj.name ?? obj.channel ?? obj.label ?? 'Stream';
    const cleanTitle = sanitizeSingleLineInput(rawTitle, 100) || 'Stream';
    const rawGroup = obj.group ?? obj.category ?? obj.genre;
    const rawLogo = obj.logo ?? obj.poster ?? obj.cover ?? obj.image ?? obj.thumb;
    const safeLogo = sanitizeStrictHttpsStreamUrl(rawLogo) || undefined;
    const mode = classifyUrlPlaybackMode(validUrl);

    entries.push({
      id: `json-${entries.length}`,
      title: cleanTitle,
      group: rawGroup ? sanitizeSingleLineInput(rawGroup, 50) : undefined,
      logo: safeLogo,
      url: validUrl,
      playbackMode: mode === 'hls' ? 'hls' : 'video',
    });
    if (entries.length >= 2500) break;
  }

  return entries;
}

function buildManifestCandidateUrls(validatedUrl: string): string[] {
  const candidates: string[] = [];
  const push = (u: string | null) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  try {
    const parsed = new URL(validatedUrl);
    const isPlaylistExt = /\.(?:m3u8?|txt|pls)(?:$|\?)/i.test(validatedUrl);
    const isManifestOrJson = /(?:manifest\.json|\.json)(?:$|\?)/i.test(validatedUrl);

    if (isPlaylistExt || isManifestOrJson) {
      push(sanitizeStrictHttpsAddonUrl(validatedUrl));
    }

    if (/\/configure\/?$/i.test(parsed.pathname)) {
      const stripped = parsed.pathname.replace(/\/configure\/?$/i, '');
      push(sanitizeStrictHttpsAddonUrl(`${parsed.origin}${stripped}/manifest.json${parsed.search}`));
      if (!stripped || stripped === '/') {
        push(sanitizeStrictHttpsAddonUrl(`${parsed.origin}/manifest.json${parsed.search}`));
      }
    }

    if (!isPlaylistExt && !isManifestOrJson) {
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      push(sanitizeStrictHttpsAddonUrl(`${parsed.origin}${cleanPath}/manifest.json${parsed.search}`));
      push(sanitizeStrictHttpsAddonUrl(validatedUrl));
    }
  } catch {
    push(validatedUrl);
  }

  return candidates;
}

export async function inspectAndBuildLocalAddon(rawUrlInput: string): Promise<{
  entry?: LocalAddonEntry;
  error?: string;
}> {
  const safeInput = sanitizeStrictHttpsAddonUrl(rawUrlInput);
  if (!safeInput) {
    return {
      error:
        'URL inválida. Use exclusivamente um endereço https:// ou stremio:// válido (protocolos http://, javascript:, data: e file: são bloqueados).',
    };
  }

  const candidateUrls = buildManifestCandidateUrls(safeInput);
  let lastNetworkError = '';

  for (const candidateUrl of candidateUrls) {
    try {
      const res = await fetch(candidateUrl, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          lastNetworkError = `O addon respondeu HTTP ${res.status} (autenticação/chave necessária). Gere o link personalizado no /configure do addon.`;
        } else {
          lastNetworkError = `O servidor do addon respondeu HTTP ${res.status}.`;
        }
        continue;
      }

      const finalManifestUrl =
        (res.url ? sanitizeStrictHttpsAddonUrl(res.url) : null) || candidateUrl;

      const rawText = await res.text();
      if (!rawText.trim()) {
        lastNetworkError = 'O link do addon retornou resposta vazia.';
        continue;
      }
      if (rawText.length > 8_000_000) {
        return { error: 'Arquivo de addon muito grande para processamento local (limite 8 MB).' };
      }

      const trimmed = rawText.trim();
      if (/^<!doctype\s+html|^<html[\s>]/i.test(trimmed)) {
        lastNetworkError =
          'Este link abriu uma página HTML em vez do manifest.json ou playlist. Cole o link de instalação (manifest.json / stremio://).';
        continue;
      }

      // 1) M3U / M3U8 Playlist Addon
      if (/^#EXTM3U/i.test(trimmed) || trimmed.includes('#EXTINF:')) {
        const { entries, isSingleMasterHls } = parseM3uPlaylistText(trimmed, finalManifestUrl);
        if (entries.length === 0) {
          lastNetworkError = 'Playlist M3U sem streams HTTPS válidos.';
          continue;
        }
        const hostName = new URL(finalManifestUrl).hostname;
        const addonId = `local-${Date.now().toString(36)}`;
        const entry: LocalAddonEntry = {
          id: addonId,
          kind: 'm3u',
          name: isSingleMasterHls
            ? `Stream HLS (${hostName})`
            : `Playlist M3U (${hostName} · ${entries.length})`,
          manifestUrl: finalManifestUrl,
          description: isSingleMasterHls
            ? 'Stream HLS direto compatível no navegador'
            : `${entries.length} canais/títulos carregados localmente`,
          types: ['tv', 'movie', 'series', 'anime'],
          idPrefixes: [],
          catalogs: [
            {
              type: 'tv',
              id: 'm3u-list',
              name: hostName,
              supportsSearch: true,
            },
          ],
          hasStreamResource: true,
          itemsCount: entries.length,
          addedAt: Date.now(),
        };
        savePlaylistCacheForAddon(addonId, entries);
        return { entry };
      }

      // 2) JSON (Stremio Manifest OR Generic JSON Addon/List)
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(trimmed);
      } catch {
        lastNetworkError = 'Formato não reconhecido (esperado JSON manifest.json ou lista M3U/M3U8).';
        continue;
      }

      if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
        const m = parsedJson as {
          id?: unknown;
          name?: unknown;
          description?: unknown;
          types?: unknown;
          idPrefixes?: unknown;
          resources?: unknown;
          catalogs?: unknown;
          behaviorHints?: { configurationRequired?: unknown; configurable?: unknown };
        };

        const looksLikeStremio =
          Boolean(m.resources || m.catalogs || m.types) || /manifest\.json/i.test(finalManifestUrl);

        if (looksLikeStremio) {
          const types = Array.isArray(m.types)
            ? m.types.filter((t): t is string => typeof t === 'string').slice(0, 12)
            : ['movie', 'series'];

          const idPrefixesSet = new Set<string>();
          if (Array.isArray(m.idPrefixes)) {
            for (const p of m.idPrefixes) {
              if (typeof p === 'string' && p.trim()) idPrefixesSet.add(p.trim());
            }
          }

          let hasStreamResource = !Array.isArray(m.resources);
          let hasMetaResource = !Array.isArray(m.resources);
          const streamTypesSet = new Set<string>();
          if (Array.isArray(m.resources)) {
            for (const r of m.resources) {
              if (typeof r === 'string') {
                const low = r.toLowerCase();
                if (low === 'stream') hasStreamResource = true;
                if (low === 'meta') hasMetaResource = true;
              } else if (r && typeof r === 'object') {
                const rObj = r as { name?: unknown; idPrefixes?: unknown; types?: unknown };
                if (typeof rObj.name === 'string') {
                  const low = rObj.name.toLowerCase();
                  if (low === 'meta') hasMetaResource = true;
                  if (low === 'stream') {
                    hasStreamResource = true;
                    if (Array.isArray(rObj.types)) {
                      for (const st of rObj.types) {
                        if (typeof st === 'string' && st.trim()) streamTypesSet.add(st.trim().toLowerCase());
                      }
                    }
                    if (Array.isArray(rObj.idPrefixes)) {
                      for (const p of rObj.idPrefixes) {
                        if (typeof p === 'string' && p.trim()) idPrefixesSet.add(p.trim());
                      }
                    }
                  }
                }
              }
            }
          }

          const catalogs: LocalAddonCatalogSpec[] = [];
          if (Array.isArray(m.catalogs)) {
            for (const c of m.catalogs) {
              if (!c || typeof c !== 'object') continue;
              const cObj = c as {
                type?: unknown;
                id?: unknown;
                name?: unknown;
                extra?: Array<{ name?: unknown }>;
                extraSupported?: unknown[];
              };
              if (typeof cObj.type !== 'string' || typeof cObj.id !== 'string') continue;
              const supportsSearch =
                (Array.isArray(cObj.extra) && cObj.extra.some((e) => e?.name === 'search')) ||
                (Array.isArray(cObj.extraSupported) && cObj.extraSupported.includes('search'));
              catalogs.push({
                type: sanitizeSingleLineInput(cObj.type, 30),
                id: sanitizeSingleLineInput(cObj.id, 60),
                name: cObj.name ? sanitizeSingleLineInput(cObj.name, 50) : undefined,
                supportsSearch,
              });
              if (catalogs.length >= 20) break;
            }
          }

          const configurationRequired = Boolean(m.behaviorHints?.configurationRequired);
          if (configurationRequired && catalogs.length === 0) {
            return {
              error:
                'Este addon exige configuração prévia (conta/chave Debrid ou login). Abra o /configure do próprio addon, configure suas opções e cole o link manifest.json personalizado gerado.',
            };
          }

          const addonName =
            sanitizeSingleLineInput(m.name || new URL(finalManifestUrl).hostname, 60) || 'Addon Stremio';
          const cleanDesc = m.description ? sanitizeSingleLineInput(m.description, 160) : undefined;
          const cleanTypes = types.length > 0 ? types : ['movie', 'series'];
          const streamTypes = Array.from(streamTypesSet);

          return {
            entry: {
              id: `local-${Date.now().toString(36)}`,
              kind: 'stremio',
              name: addonName,
              manifestUrl: finalManifestUrl,
              description: cleanDesc,
              types: cleanTypes,
              streamTypes: streamTypes.length > 0 ? streamTypes : undefined,
              idPrefixes: Array.from(idPrefixesSet).slice(0, 16),
              catalogs,
              hasStreamResource,
              hasMetaResource,
              configurationRequired,
              tags: detectAddonAutoTags({
                name: addonName,
                description: cleanDesc,
                manifestUrl: finalManifestUrl,
                types: cleanTypes,
                catalogs,
              }),
              addedAt: Date.now(),
            },
          };
        }
      }

      // 3) Generic JSON stream/channel list
      const jsonEntries = extractGenericJsonPlaylist(parsedJson);
      if (jsonEntries.length > 0) {
        const hostName = new URL(candidateUrl).hostname;
        const addonId = `local-${Date.now().toString(36)}`;
        savePlaylistCacheForAddon(addonId, jsonEntries);
        const listName = `Lista JSON (${hostName} · ${jsonEntries.length})`;
        return {
          entry: {
            id: addonId,
            kind: 'json',
            name: listName,
            manifestUrl: candidateUrl,
            description: `${jsonEntries.length} streams HTTPS importados localmente`,
            types: ['tv', 'movie', 'series', 'anime'],
            idPrefixes: [],
            catalogs: [{ type: 'tv', id: 'json-list', name: hostName, supportsSearch: true }],
            hasStreamResource: true,
            tags: detectAddonAutoTags({
              name: listName,
              manifestUrl: candidateUrl,
              types: ['tv', 'movie', 'series', 'anime'],
              catalogs: [],
              groupSamples: jsonEntries.slice(0, 30).map((e) => `${e.title} ${e.group || ''}`),
            }),
            itemsCount: jsonEntries.length,
            addedAt: Date.now(),
          },
        };
      }

      lastNetworkError = 'JSON válido, mas não contém manifesto Stremio nem lista de streams HTTPS.';
    } catch {
      lastNetworkError = 'Falha ao conectar diretamente no link informado (CORS bloqueado pelo site de origem ou rede).';
    }
  }

  return {
    error: lastNetworkError || 'Não foi possível validar este addon localmente.',
  };
}

async function loadOrFetchPlaylistEntries(addon: LocalAddonEntry): Promise<ParsedPlaylistEntry[]> {
  const cached = loadPlaylistCacheFromStorage(addon.id);
  if (cached && cached.length > 0) return cached;

  try {
    const res = await fetch(addon.manifestUrl, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return [];
    const text = await res.text();
    if (text.length > 8_000_000) return [];
    let entries: ParsedPlaylistEntry[] = [];
    if (addon.kind === 'm3u' || /^#EXTM3U/i.test(text.trim())) {
      entries = parseM3uPlaylistText(text, addon.manifestUrl).entries;
    } else {
      entries = extractGenericJsonPlaylist(JSON.parse(text));
    }
    if (entries.length > 0) savePlaylistCacheForAddon(addon.id, entries);
    return entries;
  } catch {
    return [];
  }
}

export async function resolveExternalIdsForItem(item: CinemaCandidate): Promise<{
  imdbId?: string;
  tmdbId?: string;
  anilistId?: string;
  kitsuId?: string;
}> {
  const rawSrc = item.sourceRawId || '';
  let imdbId =
    item.imdbId && /^tt\d{5,12}$/i.test(item.imdbId)
      ? item.imdbId
      : /^tt\d{5,12}$/i.test(rawSrc)
        ? rawSrc
        : undefined;
  let tmdbId =
    item.tmdbId && /^\d{1,12}$/.test(item.tmdbId)
      ? item.tmdbId
      : /^tmdb:(\d{1,12})$/i.test(rawSrc)
        ? rawSrc.slice(5)
        : undefined;
  let anilistId =
    item.id.startsWith('al-')
      ? item.id.slice(3)
      : /^anilist:(\d{1,12})$/i.test(rawSrc)
        ? rawSrc.slice(8)
        : undefined;
  let kitsuId: string | undefined = /^kitsu:(\d{1,12})$/i.test(rawSrc) ? rawSrc.slice(6) : undefined;

  if (item.category === 'Ao Vivo') {
    return { imdbId, tmdbId, anilistId, kitsuId };
  }

  const queries = [item.originalTitle, item.title].filter((q): q is string => Boolean(q && q.trim()));

  const tasks: Array<Promise<void>> = [];

  if (!imdbId || !tmdbId) {
    tasks.push(
      (async () => {
        const typesToTry: Array<'movie' | 'series'> =
          item.category === 'Filme' ? ['movie', 'series'] : ['series', 'movie'];
        for (const type of typesToTry) {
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
              if (!imdbId && /^tt\d{5,12}$/i.test(candImdb)) imdbId = candImdb;
              if (!tmdbId && /^\d{1,12}$/.test(candTmdb)) tmdbId = candTmdb;
              if (imdbId || tmdbId) break;
            } catch {
              // continue
            }
          }
          if (imdbId || tmdbId) break;
        }
      })()
    );
  }

  if (item.category === 'Anime' && !kitsuId && queries.length > 0) {
    tasks.push(
      (async () => {
        for (const q of queries) {
          try {
            const res = await fetch(
              `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(q.trim())}&page[limit]=3`,
              { signal: AbortSignal.timeout(4000) }
            );
            if (!res.ok) continue;
            const json = (await res.json()) as { data?: Array<{ id?: string }> };
            const firstId = json.data?.[0]?.id;
            if (firstId && /^\d+$/.test(firstId)) {
              kitsuId = firstId;
              break;
            }
          } catch {
            // continue
          }
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
  return { imdbId, tmdbId, anilistId, kitsuId };
}

function encodeStremioSegment(raw: string): string {
  // Keep ':' unencoded per official Stremio client URL convention (e.g. tt12345:1:1)
  return encodeURIComponent(raw).replace(/%3A/gi, ':');
}

function resolveCandidateStreamUrl(
  raw: unknown,
  manifestUrl: string
): { url: string | null; blockedHttp: boolean } {
  if (typeof raw !== 'string') return { url: null, blockedHttp: false };
  const trimmed = raw.trim();
  if (!trimmed) return { url: null, blockedHttp: false };
  if (/^http:\/\//i.test(trimmed)) {
    return { url: null, blockedHttp: true };
  }

  let candidate = trimmed;
  if (trimmed.startsWith('//')) {
    candidate = `https:${trimmed}`;
  } else if (trimmed.startsWith('/')) {
    try {
      const origin = new URL(manifestUrl).origin;
      candidate = `${origin}${trimmed}`;
    } catch {
      return { url: null, blockedHttp: false };
    }
  }

  const valid = sanitizeStrictHttpsStreamUrl(candidate);
  return { url: valid, blockedHttp: false };
}

function parseStremioStreamsResponse(
  addon: LocalAddonEntry,
  json: unknown
): { streams: LocalAddonStream[]; sawP2pOnly: boolean; httpBlockedCount: number } {
  const streamsRaw: Array<Record<string, unknown>> =
    json && typeof json === 'object'
      ? Array.isArray((json as { streams?: unknown }).streams)
        ? ((json as { streams: Array<Record<string, unknown>> }).streams)
        : (json as { stream?: unknown }).stream && typeof (json as { stream?: unknown }).stream === 'object'
          ? [(json as { stream: Record<string, unknown> }).stream]
          : []
      : [];

  const streams: LocalAddonStream[] = [];
  let sawP2pOnly = false;
  let httpBlockedCount = 0;

  for (const [idx, s] of streamsRaw.entries()) {
    if (!s || typeof s !== 'object') continue;
    const rawStreamCandidate =
      s.url ?? s.streamUrl ?? s.stream_url ?? s.file ?? s.hls ?? s.link ?? s.src;
    const rawExtCandidate = s.externalUrl ?? s.external_url ?? s.webUrl;
    const urlCheck = resolveCandidateStreamUrl(rawStreamCandidate, addon.manifestUrl);
    const extCheck = resolveCandidateStreamUrl(rawExtCandidate, addon.manifestUrl);
    if (urlCheck.blockedHttp || extCheck.blockedHttp) {
      httpBlockedCount += 1;
    }

    const validUrl = urlCheck.url;
    const validExt = extCheck.url;
    const rawYt = typeof s.ytId === 'string' ? s.ytId : typeof s.youtube_id === 'string' ? s.youtube_id : '';
    const validYt = /^[A-Za-z0-9_-]{6,20}$/.test(rawYt.trim()) ? rawYt.trim() : undefined;

    if (!validUrl && !validExt && !validYt) {
      if (s.infoHash || s.magnet) sawP2pOnly = true;
      continue;
    }

    const behaviorHints =
      s.behaviorHints && typeof s.behaviorHints === 'object'
        ? (s.behaviorHints as { notWebReady?: boolean })
        : undefined;

    const subtitles: LocalAddonSubtitle[] = [];
    if (Array.isArray(s.subtitles)) {
      for (const [subIdx, sub] of s.subtitles.entries()) {
        if (!sub || typeof sub !== 'object') continue;
        const subCheck = resolveCandidateStreamUrl((sub as { url?: unknown }).url, addon.manifestUrl);
        if (!subCheck.url) continue;
        subtitles.push({
          id: sanitizeSingleLineInput((sub as { id?: unknown }).id || `sub-${subIdx}`, 32),
          url: subCheck.url,
          lang: sanitizeSingleLineInput((sub as { lang?: unknown }).lang || 'pt-BR', 24) || 'pt-BR',
        });
        if (subtitles.length >= 6) break;
      }
    }

    const rawText = [s.name, s.title, s.description]
      .filter((p): p is string => Boolean(p && typeof p === 'string'))
      .join(' · ');
    const cleanLabel = sanitizeSingleLineInput(rawText || addon.name, 95) || addon.name;

    const playbackMode: LocalAddonStream['playbackMode'] = validUrl
      ? classifyUrlPlaybackMode(validUrl, behaviorHints)
      : validYt
        ? 'youtube'
        : 'external';

    const isDubbedPtBr =
      detectPtBrCue(cleanLabel) ||
      Boolean(addon.tags?.includes('Dublado PT-BR')) ||
      subtitles.some((sub) => /pt|por|br/i.test(sub.lang));

    streams.push({
      id: `${addon.id}-${idx}-${streams.length}`,
      addonId: addon.id,
      addonName: addon.name,
      title: cleanLabel,
      url: validUrl || undefined,
      ytId: validYt,
      externalUrl: validExt || undefined,
      subtitles: subtitles.length > 0 ? subtitles : undefined,
      playbackMode,
      isDubbedPtBr,
    });

    if (streams.length >= 30) break;
  }

  return { streams, sawP2pOnly, httpBlockedCount };
}

interface EndpointQueryResult {
  streams: LocalAddonStream[];
  sawP2pOnly: boolean;
  httpBlockedCount: number;
  corsOrNetworkError: boolean;
  httpStatus?: number;
  discoveredImdbId?: string;
  discoveredTmdbId?: string;
}

async function querySingleStremioEndpoint(
  addon: LocalAddonEntry,
  type: string,
  mediaId: string
): Promise<EndpointQueryResult> {
  const endpointUrl = buildStremioEndpointUrl(
    addon.manifestUrl,
    `/stream/${encodeStremioSegment(type)}/${encodeStremioSegment(mediaId)}.json`
  );
  if (!endpointUrl) {
    return { streams: [], sawP2pOnly: false, httpBlockedCount: 0, corsOrNetworkError: false };
  }

  try {
    const res = await fetch(endpointUrl, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) {
      return {
        streams: [],
        sawP2pOnly: false,
        httpBlockedCount: 0,
        corsOrNetworkError: false,
        httpStatus: res.status,
      };
    }
    const json = (await res.json()) as unknown;
    const parsed = parseStremioStreamsResponse(addon, json);
    return {
      streams: parsed.streams,
      sawP2pOnly: parsed.sawP2pOnly,
      httpBlockedCount: parsed.httpBlockedCount,
      corsOrNetworkError: false,
    };
  } catch {
    return { streams: [], sawP2pOnly: false, httpBlockedCount: 0, corsOrNetworkError: true };
  }
}

interface StremioMetaVideo {
  id?: string;
  season?: number | string;
  episode?: number | string;
  number?: number | string;
  streams?: Array<Record<string, unknown>>;
}

async function queryStremioMetaVideosFallback(
  addon: LocalAddonEntry,
  type: string,
  metaId: string,
  season: number,
  episode: number,
  extraTypes: string[] = [],
  queryStreamsOnThisAddon = true
): Promise<EndpointQueryResult> {
  const metaUrl = buildStremioEndpointUrl(
    addon.manifestUrl,
    `/meta/${encodeStremioSegment(type)}/${encodeStremioSegment(metaId)}.json`
  );
  if (!metaUrl) {
    return { streams: [], sawP2pOnly: false, httpBlockedCount: 0, corsOrNetworkError: false };
  }

  let sawP2pOnly = false;
  let httpBlockedCount = 0;
  let corsOrNetworkError = false;
  let httpStatus: number | undefined;
  let discoveredImdbId: string | undefined;
  let discoveredTmdbId: string | undefined;
  const streams: LocalAddonStream[] = [];

  try {
    const res = await fetch(metaUrl, { signal: AbortSignal.timeout(6500) });
    if (!res.ok) {
      return {
        streams: [],
        sawP2pOnly: false,
        httpBlockedCount: 0,
        corsOrNetworkError: false,
        httpStatus: res.status,
      };
    }
    const json = (await res.json()) as {
      meta?: {
        id?: string;
        type?: string;
        imdb_id?: string;
        moviedb_id?: string | number;
        behaviorHints?: { defaultVideoId?: string };
        streams?: Array<Record<string, unknown>>;
        videos?: StremioMetaVideo[];
      };
    };
    const metaObj = json?.meta;
    if (!metaObj) {
      return { streams: [], sawP2pOnly: false, httpBlockedCount: 0, corsOrNetworkError: false };
    }

    if (typeof metaObj.imdb_id === 'string' && /^tt\d{5,12}$/i.test(metaObj.imdb_id.trim())) {
      discoveredImdbId = metaObj.imdb_id.trim();
    }
    if (metaObj.moviedb_id && /^\d{1,12}$/.test(String(metaObj.moviedb_id).trim())) {
      discoveredTmdbId = String(metaObj.moviedb_id).trim();
    }

    // 1) Check streams embedded directly on meta object
    if (Array.isArray(metaObj.streams) && metaObj.streams.length > 0) {
      const embedded = parseStremioStreamsResponse(addon, { streams: metaObj.streams });
      streams.push(...embedded.streams);
      if (embedded.sawP2pOnly) sawP2pOnly = true;
      httpBlockedCount += embedded.httpBlockedCount;
      if (streams.length > 0) {
        return {
          streams,
          sawP2pOnly,
          httpBlockedCount,
          corsOrNetworkError: false,
          discoveredImdbId,
          discoveredTmdbId,
        };
      }
    }

    const videos = Array.isArray(metaObj.videos) ? metaObj.videos : [];
    const defaultVid =
      typeof metaObj.behaviorHints?.defaultVideoId === 'string' &&
      metaObj.behaviorHints.defaultVideoId.trim()
        ? metaObj.behaviorHints.defaultVideoId.trim()
        : undefined;

    if (!queryStreamsOnThisAddon) {
      return {
        streams,
        sawP2pOnly,
        httpBlockedCount,
        corsOrNetworkError: false,
        discoveredImdbId,
        discoveredTmdbId,
      };
    }

    const streamTypesToTry = Array.from(
      new Set([metaObj.type || type, type, ...extraTypes].filter(Boolean))
    ).slice(0, 3);

    if (videos.length === 0 && defaultVid && defaultVid !== metaId) {
      for (const st of streamTypesToTry) {
        const epRes = await querySingleStremioEndpoint(addon, st, defaultVid);
        streams.push(...epRes.streams);
        if (epRes.sawP2pOnly) sawP2pOnly = true;
        httpBlockedCount += epRes.httpBlockedCount;
        if (epRes.corsOrNetworkError) corsOrNetworkError = true;
        if (epRes.httpStatus) httpStatus = epRes.httpStatus;
        if (streams.length > 0) break;
      }
      return {
        streams,
        sawP2pOnly,
        httpBlockedCount,
        corsOrNetworkError,
        httpStatus,
        discoveredImdbId,
        discoveredTmdbId,
      };
    }

    if (videos.length === 0) {
      return {
        streams,
        sawP2pOnly,
        httpBlockedCount,
        corsOrNetworkError: false,
        discoveredImdbId,
        discoveredTmdbId,
      };
    }

    const epOf = (v: StremioMetaVideo): number | undefined => {
      const raw = v.episode ?? v.number;
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };
    const seasonOf = (v: StremioMetaVideo): number | undefined => {
      if (v.season === undefined || v.season === null || v.season === '') return undefined;
      const n = Number(v.season);
      return Number.isFinite(n) ? n : undefined;
    };

    const chosenVideo =
      videos.find((v) => seasonOf(v) === season && epOf(v) === episode) ||
      videos.find((v) => seasonOf(v) === undefined && epOf(v) === episode) ||
      videos.find((v) => epOf(v) === episode) ||
      videos[Math.min(Math.max(0, episode - 1), videos.length - 1)] ||
      videos[0];

    if (chosenVideo) {
      if (Array.isArray(chosenVideo.streams) && chosenVideo.streams.length > 0) {
        const vidEmbedded = parseStremioStreamsResponse(addon, { streams: chosenVideo.streams });
        streams.push(...vidEmbedded.streams);
        if (vidEmbedded.sawP2pOnly) sawP2pOnly = true;
        httpBlockedCount += vidEmbedded.httpBlockedCount;
      }

      if (streams.length === 0 && typeof chosenVideo.id === 'string' && chosenVideo.id.trim()) {
        const vidId = chosenVideo.id.trim();
        for (const st of streamTypesToTry) {
          const epRes = await querySingleStremioEndpoint(addon, st, vidId);
          streams.push(...epRes.streams);
          if (epRes.sawP2pOnly) sawP2pOnly = true;
          httpBlockedCount += epRes.httpBlockedCount;
          if (epRes.corsOrNetworkError) corsOrNetworkError = true;
          if (epRes.httpStatus) httpStatus = epRes.httpStatus;
          if (streams.length > 0) break;
        }
      }
    }
  } catch {
    corsOrNetworkError = true;
  }

  return {
    streams,
    sawP2pOnly,
    httpBlockedCount,
    corsOrNetworkError,
    httpStatus,
    discoveredImdbId,
    discoveredTmdbId,
  };
}

export async function queryAllLocalAddonsForItem(params: {
  addons: LocalAddonEntry[];
  item: CinemaCandidate;
  season: number;
  episode: number;
  resolvedIds?: {
    imdbId?: string;
    tmdbId?: string;
    anilistId?: string;
    kitsuId?: string;
  };
}): Promise<{
  streams: LocalAddonStream[];
  hasP2pOnlyStreams: boolean;
  diagnosticMessagePtBr?: string;
}> {
  const { addons, item, season, episode, resolvedIds } = params;
  if (addons.length === 0) return { streams: [], hasP2pOnlyStreams: false };

  let imdbId = resolvedIds?.imdbId || item.imdbId;
  let tmdbId = resolvedIds?.tmdbId || item.tmdbId;
  const kitsuId = resolvedIds?.kitsuId;
  const anilistId = resolvedIds?.anilistId || (item.id.startsWith('al-') ? item.id.slice(3) : undefined);

  const sNum = Math.max(1, season);
  const eNum = Math.max(1, episode);

  // If this item came from a catalog-only addon (no stream resource), first try its /meta/ to discover IMDb/TMDB IDs
  const ownerCatalogAddon = item.sourceAddonId
    ? addons.find((a) => a.id === item.sourceAddonId && a.kind === 'stremio' && !a.hasStreamResource)
    : undefined;
  if (ownerCatalogAddon && (!imdbId || !tmdbId) && item.sourceRawId) {
    const metaBridge = await queryStremioMetaVideosFallback(
      ownerCatalogAddon,
      item.sourceCatalogType || (item.category === 'Filme' ? 'movie' : 'series'),
      item.sourceRawId,
      sNum,
      eNum,
      [],
      false
    ).catch(() => null);
    if (metaBridge?.discoveredImdbId && !imdbId) imdbId = metaBridge.discoveredImdbId;
    if (metaBridge?.discoveredTmdbId && !tmdbId) tmdbId = metaBridge.discoveredTmdbId;
  }

  let hasOnlyCatalogAddons = true;
  let sawConfigRequired = false;

  const perAddonResults = await Promise.allSettled(
    addons.map(async (addon): Promise<EndpointQueryResult> => {
      const isItemOwnerAddon = item.sourceAddonId === addon.id;
      const ownDirectSafeUrl =
        isItemOwnerAddon && item.directVideoUrl
          ? sanitizeStrictHttpsStreamUrl(item.directVideoUrl)
          : null;

      // M3U / JSON playlist matching
      if (addon.kind === 'm3u' || addon.kind === 'json') {
        hasOnlyCatalogAddons = false;
        const entries = await loadOrFetchPlaylistEntries(addon);
        const qTokens = normalizeTextForMatch(item.title)
          .split(' ')
          .filter((w) => w.length >= 3);
        const origTokens = item.originalTitle
          ? normalizeTextForMatch(item.originalTitle)
              .split(' ')
              .filter((w) => w.length >= 3)
          : [];

        const matched = entries.filter((entry) => {
          const hay = normalizeTextForMatch(`${entry.title} ${entry.group || ''}`);
          if (qTokens.length > 0 && qTokens.every((t) => hay.includes(t))) return true;
          if (origTokens.length > 0 && origTokens.every((t) => hay.includes(t))) return true;
          return false;
        });

        const directOwnMatch = item.id.startsWith(`addon-${addon.id}-`)
          ? entries.find((e) => `addon-${addon.id}-${e.id}` === item.id)
          : undefined;

        const finalEntries = directOwnMatch
          ? [directOwnMatch, ...matched.filter((m) => m.id !== directOwnMatch.id)]
          : matched;

        const mappedStreams: LocalAddonStream[] = finalEntries.slice(0, 12).map((m, idx) => ({
          id: `${addon.id}-pl-${idx}`,
          addonId: addon.id,
          addonName: addon.name,
          title: m.title,
          url: m.url,
          playbackMode: m.playbackMode,
          isDubbedPtBr:
            detectPtBrCue(`${m.title} ${m.group || ''} ${addon.name}`) ||
            Boolean(addon.tags?.includes('Dublado PT-BR')),
        }));

        if (ownDirectSafeUrl && !mappedStreams.some((s) => s.url === ownDirectSafeUrl)) {
          const mode = classifyUrlPlaybackMode(ownDirectSafeUrl);
          mappedStreams.unshift({
            id: `${addon.id}-direct-own`,
            addonId: addon.id,
            addonName: addon.name,
            title: item.title,
            url: ownDirectSafeUrl,
            playbackMode: mode,
            isDubbedPtBr: Boolean(item.dubbedPtBr || addon.tags?.includes('Dublado PT-BR')),
          });
        }

        return {
          sawP2pOnly: false,
          httpBlockedCount: 0,
          corsOrNetworkError: false,
          streams: mappedStreams,
        };
      }

      if (addon.configurationRequired) sawConfigRequired = true;

      // Never hammer /stream/ on catalog-only addons (which would throw HTTP 404)
      if (!addon.hasStreamResource) {
        if (ownDirectSafeUrl) {
          return {
            sawP2pOnly: false,
            httpBlockedCount: 0,
            corsOrNetworkError: false,
            streams: [
              {
                id: `${addon.id}-catalog-direct`,
                addonId: addon.id,
                addonName: addon.name,
                title: item.title,
                url: ownDirectSafeUrl,
                playbackMode: classifyUrlPlaybackMode(ownDirectSafeUrl),
                isDubbedPtBr: Boolean(item.dubbedPtBr || addon.tags?.includes('Dublado PT-BR')),
              },
            ],
          };
        }
        return { streams: [], sawP2pOnly: false, httpBlockedCount: 0, corsOrNetworkError: false };
      }

      hasOnlyCatalogAddons = false;

      const collected: LocalAddonStream[] = [];
      let sawP2pOnly = false;
      let httpBlockedCount = 0;
      let corsOrNetworkError = false;
      let lastHttpStatus: number | undefined;

      if (ownDirectSafeUrl) {
        collected.push({
          id: `${addon.id}-catalog-direct`,
          addonId: addon.id,
          addonName: addon.name,
          title: item.title,
          url: ownDirectSafeUrl,
          playbackMode: classifyUrlPlaybackMode(ownDirectSafeUrl),
          isDubbedPtBr: Boolean(item.dubbedPtBr || addon.tags?.includes('Dublado PT-BR')),
        });
      }

      const streamAllowedTypes =
        addon.streamTypes && addon.streamTypes.length > 0
          ? addon.streamTypes.map((t) => t.toLowerCase())
          : addon.types.map((t) => t.toLowerCase());

      const desiredTypes =
        item.category === 'Ao Vivo'
          ? ['tv', 'channel']
          : item.category === 'Filme'
            ? ['movie']
            : item.category === 'Anime'
              ? ['anime', 'series', 'movie']
              : ['series'];

      const targetTypes = desiredTypes.filter(
        (t) => streamAllowedTypes.length === 0 || streamAllowedTypes.includes(t)
      );
      if (targetTypes.length === 0 && !item.isLiveChannel) {
        const fbType = item.category === 'Filme' ? 'movie' : 'series';
        if (streamAllowedTypes.length === 0 || streamAllowedTypes.includes(fbType)) {
          targetTypes.push(fbType);
        }
      }

      const prefixes = addon.idPrefixes.map((p) => p.toLowerCase());
      const allowsPrefix = (prefix: string) =>
        isItemOwnerAddon ||
        prefixes.length === 0 ||
        prefixes.some((p) => p === prefix || p.startsWith(prefix));

      const idLookups: Array<{ type: string; mediaId: string }> = [];
      const metaCandidates: Array<{ type: string; metaId: string }> = [];

      let catalogTypeExact = item.sourceCatalogType;
      let catalogRawId = item.sourceRawId;
      if ((!catalogRawId || !catalogTypeExact) && item.id.startsWith(`strem-${addon.id}-`)) {
        const afterAddon = item.id.slice(`strem-${addon.id}-`.length);
        const sepIdx = afterAddon.indexOf('::');
        if (sepIdx >= 0) {
          catalogTypeExact = catalogTypeExact || afterAddon.slice(0, sepIdx);
          catalogRawId = catalogRawId || afterAddon.slice(sepIdx + 2);
        } else {
          catalogRawId = catalogRawId || afterAddon;
        }
      }

      if (isItemOwnerAddon && catalogRawId) {
        const exactType = catalogTypeExact || targetTypes[0] || (item.category === 'Filme' ? 'movie' : 'series');
        const isEpisodicExact =
          item.category === 'Série' ||
          item.category === 'Anime' ||
          exactType.toLowerCase() === 'series' ||
          exactType.toLowerCase() === 'anime';

        if (isEpisodicExact) {
          idLookups.push({ type: exactType, mediaId: `${catalogRawId}:${sNum}:${eNum}` });
          idLookups.push({ type: exactType, mediaId: `${catalogRawId}:${eNum}` });
        }
        idLookups.push({ type: exactType, mediaId: catalogRawId });
        metaCandidates.push({ type: exactType, metaId: catalogRawId });
      }

      for (const t of targetTypes) {
        const isEpisodic = t === 'series' || t === 'anime';
        if (imdbId && allowsPrefix('tt')) {
          idLookups.push({
            type: t,
            mediaId: isEpisodic ? `${imdbId}:${sNum}:${eNum}` : imdbId,
          });
          metaCandidates.push({ type: t, metaId: imdbId });
        }
        if (tmdbId && (allowsPrefix('tmdb:') || allowsPrefix('tmdb'))) {
          idLookups.push({
            type: t,
            mediaId: isEpisodic ? `tmdb:${tmdbId}:${sNum}:${eNum}` : `tmdb:${tmdbId}`,
          });
          metaCandidates.push({ type: t, metaId: `tmdb:${tmdbId}` });
        }
        if (kitsuId && (allowsPrefix('kitsu:') || allowsPrefix('kitsu') || t === 'anime')) {
          idLookups.push({
            type: t,
            mediaId: isEpisodic ? `kitsu:${kitsuId}:${eNum}` : `kitsu:${kitsuId}`,
          });
          if (isEpisodic) {
            idLookups.push({ type: t, mediaId: `kitsu:${kitsuId}:${sNum}:${eNum}` });
          }
          metaCandidates.push({ type: t, metaId: `kitsu:${kitsuId}` });
        }
        if (anilistId && (allowsPrefix('anilist:') || allowsPrefix('anilist'))) {
          idLookups.push({
            type: t,
            mediaId: isEpisodic ? `anilist:${anilistId}:${eNum}` : `anilist:${anilistId}`,
          });
          metaCandidates.push({ type: t, metaId: `anilist:${anilistId}` });
        }
      }

      const dedupedLookups = idLookups.filter(
        (pair, i, arr) =>
          arr.findIndex((x) => x.type === pair.type && x.mediaId === pair.mediaId) === i
      );

      const recordResult = (r: EndpointQueryResult) => {
        collected.push(...r.streams);
        if (r.sawP2pOnly) sawP2pOnly = true;
        httpBlockedCount += r.httpBlockedCount;
        if (r.corsOrNetworkError) corsOrNetworkError = true;
        if (r.httpStatus) {
          // Prioritize 401/403 auth diagnostics over generic 404
          if (r.httpStatus === 401 || r.httpStatus === 403 || (lastHttpStatus !== 401 && lastHttpStatus !== 403)) {
            lastHttpStatus = r.httpStatus;
          }
        }
      };

      if (dedupedLookups.length > 0 && collected.length === 0) {
        const directRes = await Promise.all(
          dedupedLookups.slice(0, 10).map((lk) => querySingleStremioEndpoint(addon, lk.type, lk.mediaId))
        );
        for (const r of directRes) recordResult(r);
      }

      // 2) Fallback: Query /meta/{type}/{id}.json to resolve episode videos[] IDs, embedded streams, or missing imdbId
      if (collected.length === 0 && metaCandidates.length > 0 && addon.hasMetaResource !== false) {
        const dedupedMeta = metaCandidates.filter(
          (pair, i, arr) =>
            arr.findIndex((x) => x.type === pair.type && x.metaId === pair.metaId) === i
        );
        for (const mc of dedupedMeta.slice(0, 4)) {
          const metaRes = await queryStremioMetaVideosFallback(
            addon,
            mc.type,
            mc.metaId,
            sNum,
            eNum,
            targetTypes,
            true
          );
          recordResult(metaRes);
          if (collected.length === 0 && metaRes.discoveredImdbId && metaRes.discoveredImdbId !== imdbId) {
            const bridgedId =
              item.category === 'Série' || item.category === 'Anime'
                ? `${metaRes.discoveredImdbId}:${sNum}:${eNum}`
                : metaRes.discoveredImdbId;
            const bridgedRes = await querySingleStremioEndpoint(addon, targetTypes[0] || mc.type, bridgedId);
            recordResult(bridgedRes);
          }
          if (collected.length > 0) break;
        }
      }

      // 3) Fallback: Search addon catalog (or scan matching catalog if search unsupported)
      if (collected.length === 0 && addon.catalogs.length > 0) {
        const searchableCatalog =
          addon.catalogs.find((c) => c.supportsSearch && targetTypes.includes(c.type.toLowerCase())) ||
          addon.catalogs.find((c) => c.supportsSearch);
        const matchingCatalog =
          searchableCatalog ||
          addon.catalogs.find((c) => targetTypes.includes(c.type.toLowerCase())) ||
          addon.catalogs[0];

        if (matchingCatalog) {
          const searchTerm = item.originalTitle || item.title;
          const catEndpoint = searchableCatalog
            ? `/catalog/${encodeStremioSegment(searchableCatalog.type)}/${encodeStremioSegment(searchableCatalog.id)}/search=${encodeURIComponent(searchTerm)}.json`
            : `/catalog/${encodeStremioSegment(matchingCatalog.type)}/${encodeStremioSegment(matchingCatalog.id)}.json`;
          const catUrl = buildStremioEndpointUrl(addon.manifestUrl, catEndpoint);
          if (catUrl) {
            try {
              const catRes = await fetch(catUrl, { signal: AbortSignal.timeout(6000) });
              if (catRes.ok) {
                const catJson = (await catRes.json()) as {
                  metas?: Array<{ id?: string; name?: string; type?: string }>;
                };
                const metas = (catJson.metas ?? []).slice(0, 100);
                const targetNorm = normalizeTextForMatch(item.title);
                const origNorm = item.originalTitle ? normalizeTextForMatch(item.originalTitle) : '';
                const hit =
                  metas.find((m) => {
                    const nm = normalizeTextForMatch(String(m.name || ''));
                    return nm === targetNorm || (origNorm && nm === origNorm);
                  }) ||
                  (searchableCatalog ? metas[0] : undefined);

                if (hit?.id) {
                  const hitType = hit.type || matchingCatalog.type;
                  const isEpisodicHit =
                    hitType.toLowerCase() === 'series' ||
                    hitType.toLowerCase() === 'anime' ||
                    item.category === 'Série' ||
                    item.category === 'Anime';
                  const hitId = isEpisodicHit ? `${hit.id}:${sNum}:${eNum}` : hit.id;
                  const found = await querySingleStremioEndpoint(addon, hitType, hitId);
                  recordResult(found);

                  if (collected.length === 0 && hitId !== hit.id) {
                    const bareFound = await querySingleStremioEndpoint(addon, hitType, hit.id);
                    recordResult(bareFound);
                  }
                  if (collected.length === 0 && addon.hasMetaResource !== false) {
                    const hitMeta = await queryStremioMetaVideosFallback(
                      addon,
                      hitType,
                      hit.id,
                      sNum,
                      eNum,
                      targetTypes,
                      true
                    );
                    recordResult(hitMeta);
                  }
                }
              }
            } catch {
              corsOrNetworkError = true;
            }
          }
        }
      }

      return {
        streams: collected,
        sawP2pOnly,
        httpBlockedCount,
        corsOrNetworkError,
        httpStatus: lastHttpStatus,
      };
    })
  );

  const streams: LocalAddonStream[] = [];
  const seenKeys = new Set<string>();
  let sawAnyP2p = false;
  let totalHttpBlocked = 0;
  let corsErrors = 0;
  const httpStatuses: number[] = [];

  for (const r of perAddonResults) {
    if (r.status === 'fulfilled') {
      for (const s of r.value.streams) {
        const key = `${s.addonId}::${s.url || s.ytId || s.externalUrl || s.id}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        streams.push(s);
      }
      if (r.value.sawP2pOnly) sawAnyP2p = true;
      totalHttpBlocked += r.value.httpBlockedCount;
      if (r.value.corsOrNetworkError) corsErrors += 1;
      if (r.value.httpStatus) httpStatuses.push(r.value.httpStatus);
    }
  }

  // Prioritize Dublado PT-BR and playable streams first
  streams.sort((a, b) => {
    const aPlayable = Number(a.playbackMode !== 'external');
    const bPlayable = Number(b.playbackMode !== 'external');
    if (bPlayable !== aPlayable) return bPlayable - aPlayable;
    return Number(Boolean(b.isDubbedPtBr)) - Number(Boolean(a.isDubbedPtBr));
  });

  let diagnosticMessagePtBr: string | undefined;
  if (streams.length === 0 && !sawAnyP2p) {
    const authStatus = httpStatuses.find((st) => st === 401 || st === 403);
    if (authStatus || sawConfigRequired) {
      diagnosticMessagePtBr =
        'Este addon exige autenticação/chave configurada (HTTP 401/403). Configure sua conta/Debrid na página /configure do próprio addon e cole o novo link manifest.json gerado.';
    } else if (hasOnlyCatalogAddons) {
      diagnosticMessagePtBr =
        'Os addons instalados fornecem apenas catálogo (capas/sinopses) e não possuem recurso de stream. Adicione também um addon de reprodução HTTPS.';
    } else if (totalHttpBlocked > 0) {
      diagnosticMessagePtBr =
        'Este addon retornou links apenas em http:// inseguro (o player SYNQ exige streams https:// válidos por segurança).';
    } else if (corsErrors > 0 && httpStatuses.length === 0) {
      diagnosticMessagePtBr =
        'O servidor deste addon bloqueou a consulta direta pelo navegador (CORS) ou está offline no momento.';
    } else if (httpStatuses.includes(404)) {
      diagnosticMessagePtBr =
        'Este título/episódio não foi encontrado neste addon (HTTP 404) ou não há fonte HTTPS compatível disponível.';
    } else if (httpStatuses.length > 0) {
      diagnosticMessagePtBr = `O addon respondeu com HTTP ${httpStatuses[0]} ao consultar este título/episódio.`;
    } else {
      diagnosticMessagePtBr =
        'Este addon não retornou nenhuma fonte HTTPS reproduzível para este título/episódio.';
    }
  }

  return {
    streams,
    hasP2pOnlyStreams: sawAnyP2p && streams.length === 0,
    diagnosticMessagePtBr,
  };
}

export async function fetchUserAddonsCatalogPreview(
  addons: LocalAddonEntry[]
): Promise<CinemaCandidate[]> {
  if (addons.length === 0) return [];
  const items: CinemaCandidate[] = [];
  const seenIds = new Set<string>();

  await Promise.allSettled(
    addons.slice(0, 8).map(async (addon) => {
      const addonIsPtBr =
        Boolean(addon.tags?.includes('Dublado PT-BR')) ||
        detectPtBrCue(`${addon.name} ${addon.description || ''} ${addon.manifestUrl}`);

      if (addon.kind === 'm3u' || addon.kind === 'json') {
        const entries = await loadOrFetchPlaylistEntries(addon);
        for (const entry of entries.slice(0, 120)) {
          const itemId = `addon-${addon.id}-${entry.id}`;
          if (seenIds.has(itemId)) continue;
          seenIds.add(itemId);
          const groupLower = (entry.group || '').toLowerCase();
          const cat: CinemaCategory =
            /anime|otaku/.test(groupLower)
              ? 'Anime'
              : /filme|movie/.test(groupLower)
                ? 'Filme'
                : /s[eé]rie|series/.test(groupLower)
                  ? 'Série'
                  : 'Ao Vivo';
          const isDub = addonIsPtBr || detectPtBrCue(`${entry.title} ${entry.group || ''}`);

          items.push({
            id: itemId,
            sourceAddonId: addon.id,
            sourceAddonName: addon.name,
            title: entry.title,
            category: cat,
            releaseYear: 2026,
            genre: entry.group || addon.name,
            synopsisPtBr: `Fonte configurada localmente via ${addon.name}.`,
            trailerYoutubeId: '',
            directVideoUrl: entry.url,
            isFullStream: true,
            isLiveChannel: false,
            coverImageUrl: entry.logo,
            backdropUrl: entry.logo,
            dubbedPtBr: isDub,
            languageLabel: isDub ? `Dublado PT-BR · ${addon.name}` : addon.name,
            aiScore: 90,
            aiVerdictPtBr: 'Addon local configurado neste dispositivo.',
            posterSpec: {
              primaryColor: '#0F172A',
              secondaryColor: '#050507',
              accentColor: '#00D18F',
              motif: cat === 'Anime' ? 'mecha' : 'cyber',
              taglinePtBr: addon.name,
              badgeLabelPtBr: isDub ? 'Dublado PT-BR' : 'Addon Local',
            },
            voterIds: [],
            votesCount: 0,
          });
        }
        return;
      }

      // Fetch up to 6 catalogs per Stremio addon (Filmes, Séries, Animes, Ação, Dublados, etc.)
      const targetCatalogs = addon.catalogs.slice(0, 6);
      await Promise.allSettled(
        targetCatalogs.map(async (cat) => {
          const catUrl = buildStremioEndpointUrl(
            addon.manifestUrl,
            `/catalog/${encodeStremioSegment(cat.type)}/${encodeStremioSegment(cat.id)}.json`
          );
          if (!catUrl) return;
          try {
            const res = await fetch(catUrl, { signal: AbortSignal.timeout(6000) });
            if (!res.ok) return;
            const json = (await res.json()) as {
              metas?: Array<{
                id?: string;
                type?: string;
                imdb_id?: string;
                moviedb_id?: string | number;
                name?: string;
                poster?: string;
                background?: string;
                description?: string;
                genres?: string[];
                releaseInfo?: string;
                language?: string;
                streams?: Array<Record<string, unknown>>;
              }>;
            };
            const catHintBlob = `${cat.name || ''} ${cat.id} ${cat.type}`;
            for (const m of (json.metas ?? []).slice(0, 32)) {
              const title = sanitizeSingleLineInput(m.name || '', 90);
              const rawId = typeof m.id === 'string' ? m.id.trim() : '';
              if (!title || !rawId) continue;
              const effectiveCatType = (typeof m.type === 'string' && m.type.trim()) ? m.type.trim() : cat.type;
              const itemId = `strem-${addon.id}-${effectiveCatType}::${rawId}`;
              if (seenIds.has(itemId)) continue;
              seenIds.add(itemId);

              const validImdb =
                typeof m.imdb_id === 'string' && /^tt\d{5,12}$/i.test(m.imdb_id)
                  ? m.imdb_id
                  : /^tt\d{5,12}$/i.test(rawId)
                    ? rawId
                    : undefined;
              const validTmdb =
                m.moviedb_id && /^\d{1,12}$/.test(String(m.moviedb_id))
                  ? String(m.moviedb_id)
                  : /^tmdb:(\d{1,12})$/i.test(rawId)
                    ? rawId.slice(5)
                    : undefined;
              const poster = sanitizeStrictHttpsStreamUrl(m.poster) || undefined;
              const backdrop = sanitizeStrictHttpsStreamUrl(m.background) || poster;
              const catTypeLower = effectiveCatType.toLowerCase();
              const genreStrings = Array.isArray(m.genres)
                ? m.genres.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
                : [];
              const mappedCategory: CinemaCategory =
                catTypeLower === 'anime' || /anime/i.test(`${catHintBlob} ${genreStrings.join(' ')}`)
                  ? 'Anime'
                  : catTypeLower === 'series'
                    ? 'Série'
                    : catTypeLower === 'tv' || catTypeLower === 'channel'
                      ? 'Ao Vivo'
                      : 'Filme';
              const yr = String(m.releaseInfo || '').match(/\d{4}/)?.[0];
              const isDub =
                addonIsPtBr ||
                detectPtBrCue(
                  `${title} ${m.description || ''} ${m.language || ''} ${catHintBlob} ${genreStrings.join(' ')}`
                );
              const combinedGenre =
                [
                  ...genreStrings.slice(0, 3),
                  ...(cat.name ? [sanitizeSingleLineInput(cat.name, 28)] : []),
                ]
                  .filter((g, i, arr) => g && arr.indexOf(g) === i)
                  .join(' · ') || mappedCategory;

              // Extract optional embedded stream directly on catalog meta if provided
              const embeddedCatalogStreams = Array.isArray(m.streams)
                ? parseStremioStreamsResponse(addon, { streams: m.streams }).streams
                : [];
              const embeddedDirectUrl = embeddedCatalogStreams.find((s) => Boolean(s.url))?.url;
              const embeddedYtId = embeddedCatalogStreams.find((s) => Boolean(s.ytId))?.ytId || '';

              items.push({
                id: itemId,
                sourceAddonId: addon.id,
                sourceAddonName: addon.name,
                sourceCatalogType: effectiveCatType,
                sourceRawId: rawId,
                title,
                imdbId: validImdb,
                tmdbId: validTmdb,
                category: mappedCategory,
                releaseYear: Number(yr) || 2025,
                genre: combinedGenre,
                synopsisPtBr: sanitizeSingleLineInput(
                  m.description || `Catálogo ${cat.name || mappedCategory} do addon ${addon.name}.`,
                  240
                ),
                trailerYoutubeId: embeddedYtId,
                directVideoUrl: embeddedDirectUrl,
                isFullStream: true,
                coverImageUrl: poster,
                backdropUrl: backdrop,
                dubbedPtBr: isDub,
                languageLabel: isDub ? `Dublado PT-BR · ${addon.name}` : addon.name,
                aiScore: 88,
                aiVerdictPtBr: `Disponível via ${addon.name}.`,
                posterSpec: {
                  primaryColor: '#0F172A',
                  secondaryColor: '#050507',
                  accentColor: '#00D18F',
                  motif: mappedCategory === 'Anime' ? 'mecha' : mappedCategory === 'Série' ? 'noir' : 'cyber',
                  taglinePtBr: addon.name,
                  badgeLabelPtBr: isDub ? 'Dublado PT-BR' : 'Addon Local',
                },
                voterIds: [],
                votesCount: 0,
              });
            }
          } catch {
            // ignore failing catalog
          }
        })
      );
    })
  );

  return items;
}
