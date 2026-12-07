import { cloudLoadUserAddons, cloudSyncUserAddons } from '@/services/cloudSync';
import { sanitizeSingleLineInput, sanitizeStrictHttpsAddonUrl, sanitizeStrictHttpsStreamUrl } from '@/utils/sanitize';
import type { CinemaCandidate, CinemaCategory } from '@/components/CinemaView';

export type LocalAddonKind = 'stremio' | 'm3u' | 'json';

export interface LocalAddonCatalogSpec {
  type: string;
  id: string;
  name?: string;
  supportsSearch?: boolean;
  genres?: string[];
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

export type AddonPlaybackMode = 'hls' | 'video' | 'iframe' | 'youtube' | 'p2p' | 'external';

export interface LocalAddonStream {
  id: string;
  addonId: string;
  addonName: string;
  title: string;
  url?: string;
  ytId?: string;
  externalUrl?: string;
  infoHash?: string;
  magnetUri?: string;
  fileIdx?: number;
  trackers?: string[];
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
  void cloudSyncUserAddons(list);
}

export async function hydrateLocalAddonsFromCloud(): Promise<LocalAddonEntry[]> {
  const local = readLocalAddons();
  try {
    const remote = await cloudLoadUserAddons();
    if (!Array.isArray(remote) || remote.length === 0) return local;
    const seen = new Set(local.map((a) => a.manifestUrl));
    const merged = [...local];
    for (const raw of remote) {
      if (!raw || typeof raw !== 'object') continue;
      const obj = raw as Partial<LocalAddonEntry>;
      if (typeof obj.id !== 'string' || typeof obj.manifestUrl !== 'string') continue;
      const safeUrl = sanitizeStrictHttpsAddonUrl(obj.manifestUrl);
      if (!safeUrl || seen.has(safeUrl)) continue;
      seen.add(safeUrl);
      merged.push({
        id: obj.id,
        kind: obj.kind === 'm3u' || obj.kind === 'json' ? obj.kind : 'stremio',
        name: sanitizeSingleLineInput(obj.name || 'Addon Local', 60) || 'Addon Local',
        manifestUrl: safeUrl,
        description: obj.description ? sanitizeSingleLineInput(obj.description, 160) : undefined,
        types: Array.isArray(obj.types) ? obj.types : ['movie', 'series'],
        streamTypes: Array.isArray(obj.streamTypes) ? obj.streamTypes : undefined,
        idPrefixes: Array.isArray(obj.idPrefixes) ? obj.idPrefixes : [],
        catalogs: Array.isArray(obj.catalogs) ? obj.catalogs : [],
        hasStreamResource: obj.hasStreamResource !== false,
        hasMetaResource: typeof obj.hasMetaResource === 'boolean' ? obj.hasMetaResource : undefined,
        configurationRequired: Boolean(obj.configurationRequired),
        tags: Array.isArray(obj.tags) ? obj.tags : undefined,
        itemsCount: typeof obj.itemsCount === 'number' ? obj.itemsCount : undefined,
        addedAt: typeof obj.addedAt === 'number' ? obj.addedAt : Date.now(),
      });
    }
    if (merged.length !== local.length) {
      try {
        localStorage.setItem(LOCAL_ADDONS_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // ignore
      }
    }
    return merged;
  } catch {
    return local;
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

export function getAddonConfigureUrl(manifestUrl: string): string | null {
  const safe = sanitizeStrictHttpsAddonUrl(manifestUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const cleanPath = parsed.pathname
      .replace(/\/manifest\.json$/i, '')
      .replace(/\/configure$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}/configure${parsed.search}`;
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
                genres?: unknown[];
                extra?: Array<{ name?: unknown; options?: unknown[] }>;
                extraSupported?: unknown[];
              };
              if (typeof cObj.type !== 'string' || typeof cObj.id !== 'string') continue;
              const supportsSearch =
                (Array.isArray(cObj.extra) && cObj.extra.some((e) => e?.name === 'search')) ||
                (Array.isArray(cObj.extraSupported) && cObj.extraSupported.includes('search'));
              const genreExtra = Array.isArray(cObj.extra)
                ? cObj.extra.find((e) => e?.name === 'genre' && Array.isArray(e.options))
                : undefined;
              const rawGenres = [
                ...(Array.isArray(cObj.genres) ? cObj.genres : []),
                ...(Array.isArray(genreExtra?.options) ? genreExtra.options : []),
              ]
                .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
                .map((g) => sanitizeSingleLineInput(g, 36))
                .filter(Boolean);
              const uniqueGenres = Array.from(new Set(rawGenres)).slice(0, 40);
              catalogs.push({
                type: sanitizeSingleLineInput(cObj.type, 30),
                id: sanitizeSingleLineInput(cObj.id, 60),
                name: cObj.name ? sanitizeSingleLineInput(cObj.name, 50) : undefined,
                supportsSearch,
                genres: uniqueGenres.length > 0 ? uniqueGenres : undefined,
              });
              if (catalogs.length >= 24) break;
            }
          }

          const configurationRequired = Boolean(m.behaviorHints?.configurationRequired);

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
        if (!imdbId) {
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
                const norm = normalizeTextForMatch(q);
                const hit = (json.metas ?? []).find((m) => {
                  const rawName = String(m.name || '').trim();
                  const candNorm = normalizeTextForMatch(rawName);
                  const candNoYear = normalizeTextForMatch(rawName.replace(/\(\d{4}\)$/, ''));
                  return Boolean(norm && (candNorm === norm || candNoYear === norm));
                });
                const candImdb = String(hit?.imdb_id || hit?.id || '').trim();
                const candTmdb = hit?.moviedb_id ? String(hit.moviedb_id).trim() : '';
                if (!imdbId && /^tt\d{5,12}$/i.test(candImdb)) imdbId = candImdb;
                if (!tmdbId && /^\d{1,12}$/.test(candTmdb)) tmdbId = candTmdb;
                if (imdbId) break;
              } catch {
                // continue
              }
            }
            if (imdbId) break;
          }
        }

        // Cinemeta catalog search omits moviedb_id; fetch /meta/{type}/{imdbId}.json when tmdbId is still missing
        if (imdbId && !tmdbId) {
          for (const type of typesToTry) {
            try {
              const metaRes = await fetch(
                `https://v3-cinemeta.strem.io/meta/${type}/${encodeURIComponent(imdbId)}.json`,
                { signal: AbortSignal.timeout(3500) }
              );
              if (!metaRes.ok) continue;
              const metaJson = (await metaRes.json()) as { meta?: { moviedb_id?: string | number } };
              const candTmdb = metaJson.meta?.moviedb_id ? String(metaJson.meta.moviedb_id).trim() : '';
              if (/^\d{1,12}$/.test(candTmdb)) {
                tmdbId = candTmdb;
                break;
              }
            } catch {
              // continue
            }
          }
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

const DEFAULT_WEBRTC_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.files.fm:7073/announce',
];

function parseP2pSource(
  s: Record<string, unknown>,
  label: string
): { infoHash: string; magnetUri: string; fileIdx?: number; trackers: string[] } | null {
  const rawHash = typeof s.infoHash === 'string' ? s.infoHash.trim() : '';
  const magnetCandidates = [s.magnet, s.magnetUri, s.url, s.externalUrl, s.link];
  const rawMagnet =
    magnetCandidates.find((c): c is string => typeof c === 'string' && c.trim().toLowerCase().startsWith('magnet:?'))?.trim() || '';
  let infoHash = /^[a-f0-9]{40}$/i.test(rawHash)
    ? rawHash.toLowerCase()
    : /^[a-z2-7]{32}$/i.test(rawHash)
      ? rawHash.toUpperCase()
      : '';

  const trackersSet = new Set<string>();
  if (Array.isArray(s.sources)) {
    for (const src of s.sources) {
      if (typeof src !== 'string') continue;
      if (src.startsWith('tracker:wss://')) {
        trackersSet.add(src.slice('tracker:'.length).trim());
      } else if (src.startsWith('wss://')) {
        trackersSet.add(src.trim());
      }
    }
  }

  if (rawMagnet.startsWith('magnet:?')) {
    const btihMatch = rawMagnet.match(/[?&]xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})/i);
    if (!infoHash && btihMatch?.[1]) {
      infoHash = btihMatch[1];
    }
    const trMatches = rawMagnet.matchAll(/[?&]tr=([^&]+)/gi);
    for (const m of trMatches) {
      try {
        const decoded = decodeURIComponent(m[1]).trim();
        if (decoded.startsWith('wss://')) {
          trackersSet.add(decoded);
        }
      } catch {
        // ignore invalid tracker URI encoding
      }
    }
  }

  if (!infoHash) return null;

  for (const fallbackTracker of DEFAULT_WEBRTC_TRACKERS) {
    trackersSet.add(fallbackTracker);
  }
  const trackers = Array.from(trackersSet).slice(0, 12);
  const trackerParams = trackers.map((t) => `tr=${encodeURIComponent(t)}`).join('&');
  const rawIdx = typeof s.fileIdx === 'number' ? s.fileIdx : typeof s.fileIdx === 'string' && /^\d+$/.test(s.fileIdx.trim()) ? Number(s.fileIdx.trim()) : undefined;
  const fileIdx =
    typeof rawIdx === 'number' && Number.isInteger(rawIdx) && rawIdx >= 0
      ? rawIdx
      : undefined;
  const magnetUri = `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(label || 'SYNQ Stream')}${trackerParams ? `&${trackerParams}` : ''}`;

  return { infoHash, magnetUri, fileIdx, trackers };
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

    const rawText = [s.name, s.title, s.description]
      .filter((p): p is string => Boolean(p && typeof p === 'string'))
      .join(' · ');
    const cleanLabel = sanitizeSingleLineInput(rawText || addon.name, 95) || addon.name;

    const p2pSource = !validUrl && !validExt && !validYt ? parseP2pSource(s, cleanLabel) : null;

    if (!validUrl && !validExt && !validYt && !p2pSource) {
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

    const playbackMode: LocalAddonStream['playbackMode'] = validUrl
      ? classifyUrlPlaybackMode(validUrl, behaviorHints)
      : p2pSource
        ? 'p2p'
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
      infoHash: p2pSource?.infoHash,
      magnetUri: p2pSource?.magnetUri,
      fileIdx: p2pSource?.fileIdx,
      trackers: p2pSource?.trackers,
      subtitles: subtitles.length > 0 ? subtitles : undefined,
      playbackMode,
      isDubbedPtBr,
    });

    if (streams.length >= 30) break;
  }

  return { streams, sawP2pOnly, httpBlockedCount };
}

interface EndpointQueryResult {
  addonId?: string;
  addonName?: string;
  manifestUrl?: string;
  configurationRequired?: boolean;
  catalogOnly?: boolean;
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

export interface AddonQueryReport {
  id: string;
  name: string;
  manifestUrl: string;
  configureUrl: string | null;
  outcome:
    | 'ok'
    | 'auth'
    | 'not_found'
    | 'cors'
    | 'http_blocked'
    | 'p2p_invalid'
    | 'catalog_only'
    | 'no_id'
    | 'empty';
  streamsCount: number;
  httpStatus?: number;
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
  authFailedAddons?: Array<{
    id: string;
    name: string;
    manifestUrl: string;
    configureUrl: string | null;
    status?: number;
  }>;
  addonReports?: AddonQueryReport[];
}> {
  const { addons, item, season, episode, resolvedIds } = params;
  if (addons.length === 0) return { streams: [], hasP2pOnlyStreams: false, addonReports: [] };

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
          addonId: addon.id,
          addonName: addon.name,
          manifestUrl: addon.manifestUrl,
          streams: mappedStreams,
          sawP2pOnly: false,
          httpBlockedCount: 0,
          corsOrNetworkError: false,
        };
      }

      // Never hammer /stream/ on catalog-only addons (which would throw HTTP 404)
      if (!addon.hasStreamResource) {
        if (ownDirectSafeUrl) {
          return {
            addonId: addon.id,
            addonName: addon.name,
            manifestUrl: addon.manifestUrl,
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
        return {
          addonId: addon.id,
          addonName: addon.name,
          manifestUrl: addon.manifestUrl,
          catalogOnly: true,
          streams: [],
          sawP2pOnly: false,
          httpBlockedCount: 0,
          corsOrNetworkError: false,
        };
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
        prefixes.some(
          (p) =>
            p === prefix ||
            p.startsWith(prefix) ||
            (prefix === 'tt' && (p === 'imdb' || p.startsWith('imdb')))
        );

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
                const hit = metas.find((m) => {
                  const rawName = String(m.name || '').trim();
                  const nm = normalizeTextForMatch(rawName);
                  const nmNoYear = normalizeTextForMatch(rawName.replace(/\(\d{4}\)$/, ''));
                  return Boolean(
                    (targetNorm && (nm === targetNorm || nmNoYear === targetNorm)) ||
                      (origNorm && (nm === origNorm || nmNoYear === origNorm))
                  );
                });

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
        addonId: addon.id,
        addonName: addon.name,
        manifestUrl: addon.manifestUrl,
        configurationRequired: Boolean(addon.configurationRequired),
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
  const authFailedAddons: Array<{
    id: string;
    name: string;
    manifestUrl: string;
    configureUrl: string | null;
    status?: number;
  }> = [];
  const addonReports: AddonQueryReport[] = [];

  for (const r of perAddonResults) {
    if (r.status === 'fulfilled') {
      const val = r.value as EndpointQueryResult & {
        addonId?: string;
        addonName?: string;
        manifestUrl?: string;
        configurationRequired?: boolean;
        catalogOnly?: boolean;
      };
      for (const s of val.streams) {
        const key = `${s.addonId}::${s.url || s.magnetUri || s.infoHash || s.ytId || s.externalUrl || s.id}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        streams.push(s);
      }
      if (val.sawP2pOnly) sawAnyP2p = true;
      totalHttpBlocked += val.httpBlockedCount;
      if (val.corsOrNetworkError) corsErrors += 1;
      if (val.httpStatus) httpStatuses.push(val.httpStatus);
      const isAuthFail =
        val.streams.length === 0 &&
        (val.httpStatus === 401 || val.httpStatus === 403 || Boolean(val.configurationRequired));
      if (isAuthFail && val.addonId && val.addonName && val.manifestUrl) {
        authFailedAddons.push({
          id: val.addonId,
          name: val.addonName,
          manifestUrl: val.manifestUrl,
          configureUrl: getAddonConfigureUrl(val.manifestUrl),
          status: val.httpStatus,
        });
      }

      if (val.addonId && val.addonName && val.manifestUrl) {
        const outcome: AddonQueryReport['outcome'] =
          val.streams.length > 0
            ? 'ok'
            : val.catalogOnly
              ? 'catalog_only'
              : isAuthFail
                ? 'auth'
                : val.httpBlockedCount > 0
                  ? 'http_blocked'
                  : val.sawP2pOnly
                    ? 'p2p_invalid'
                    : val.corsOrNetworkError && !val.httpStatus
                      ? 'cors'
                      : val.httpStatus === 404
                        ? 'not_found'
                        : !imdbId && !tmdbId && !kitsuId && !anilistId
                          ? 'no_id'
                          : 'empty';
        addonReports.push({
          id: val.addonId,
          name: val.addonName,
          manifestUrl: val.manifestUrl,
          configureUrl: getAddonConfigureUrl(val.manifestUrl),
          outcome,
          streamsCount: val.streams.length,
          httpStatus: val.httpStatus,
        });
      }
    }
  }

  // Prioritize HTTPS direct > P2P WebTorrent > YouTube > external, preferring Dublado PT-BR within playable tiers
  streams.sort((a, b) => {
    const rank = (m: AddonPlaybackMode) =>
      m === 'hls' || m === 'video' ? 3 : m === 'p2p' ? 2 : m === 'youtube' ? 1 : 0;
    const diff = rank(b.playbackMode) - rank(a.playbackMode);
    if (diff !== 0) return diff;
    return Number(Boolean(b.isDubbedPtBr)) - Number(Boolean(a.isDubbedPtBr));
  });

  let diagnosticMessagePtBr: string | undefined;
  if (streams.length === 0 && !sawAnyP2p) {
    if (authFailedAddons.length > 0 && addonReports.length === authFailedAddons.length) {
      const names = authFailedAddons.map((a) => a.name).join(', ');
      diagnosticMessagePtBr =
        `O addon (${names}) exige conta/chave configurada (HTTP 401/403). Gere o manifesto com seu token no /configure desse addon ou remova-o se não tiver conta.`;
    } else if (hasOnlyCatalogAddons) {
      diagnosticMessagePtBr =
        'Os addons instalados fornecem apenas catálogo (capas/sinopses) e não possuem recurso de stream. Adicione também um addon de reprodução HTTPS ou WebTorrent.';
    } else if (authFailedAddons.length > 0) {
      const names = authFailedAddons.map((a) => a.name).join(', ');
      diagnosticMessagePtBr =
        `Nenhum dos ${addonReports.length} addons retornou fontes para este título (${names} pediu conta/chave 401/403). Veja abaixo o status de cada addon:`;
    } else if (totalHttpBlocked > 0) {
      diagnosticMessagePtBr =
        'Este addon retornou links apenas em http:// inseguro (o player SYNQ exige streams https:// válidos por segurança).';
    } else if (corsErrors > 0 && httpStatuses.length === 0) {
      diagnosticMessagePtBr =
        'O servidor deste addon bloqueou a consulta direta pelo navegador (CORS) ou está offline no momento.';
    } else if (httpStatuses.includes(404)) {
      diagnosticMessagePtBr =
        'Este título/episódio não foi encontrado nos seus addons (HTTP 404) ou ainda não possui fontes disponíveis.';
    } else if (!imdbId && !tmdbId && !kitsuId && !anilistId && item.category !== 'Ao Vivo') {
      diagnosticMessagePtBr =
        'Não foi possível identificar o código IMDb/TMDB deste título para consultar os addons. Tente outro título ou pesquise pelo nome em inglês.';
    } else if (httpStatuses.length > 0) {
      diagnosticMessagePtBr = `O addon respondeu com HTTP ${httpStatuses[0]} ao consultar este título/episódio.`;
    } else {
      diagnosticMessagePtBr =
        'Nenhum dos seus addons retornou fontes para este título/episódio (títulos de 2026 ainda não lançados costumam ter streams vazios).';
    }
  }

  return {
    streams,
    hasP2pOnlyStreams: sawAnyP2p && streams.length === 0,
    diagnosticMessagePtBr,
    authFailedAddons,
    addonReports,
  };
}

export interface StremioCatalogSection {
  id: string;
  addonId: string;
  addonName: string;
  catalogId: string;
  catalogType: string;
  title: string;
  category: CinemaCategory;
  genres: string[];
  supportsSearch: boolean;
  items: CinemaCandidate[];
}

export interface StremioMetaEpisode {
  id: string;
  season: number;
  episode: number;
  title: string;
  overview?: string;
  thumbnail?: string;
}

export interface StremioItemMetaDetails {
  imdbId?: string;
  tmdbId?: string;
  description?: string;
  backdropUrl?: string;
  coverImageUrl?: string;
  trailerYoutubeId?: string;
  genres?: string[];
  cast?: string[];
  runtime?: string;
  imdbRating?: string;
  episodes: StremioMetaEpisode[];
}

interface RawStremioMetaItem {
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
  year?: string | number;
  language?: string;
  streams?: Array<Record<string, unknown>>;
}

function mapRawStremioMetaToCandidate(
  addon: LocalAddonEntry,
  cat: LocalAddonCatalogSpec,
  m: RawStremioMetaItem,
  addonIsPtBr: boolean
): CinemaCandidate | null {
  const title = sanitizeSingleLineInput(m.name || '', 90);
  const rawId = typeof m.id === 'string' ? m.id.trim() : '';
  if (!title || !rawId) return null;

  const effectiveCatType = typeof m.type === 'string' && m.type.trim() ? m.type.trim() : cat.type;
  const itemId = `strem-${addon.id}-${effectiveCatType}::${rawId}`;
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
  const catHintBlob = `${cat.name || ''} ${cat.id} ${effectiveCatType}`;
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
  const yr = String(m.releaseInfo || m.year || '').match(/\d{4}/)?.[0];
  const isDub =
    addonIsPtBr ||
    detectPtBrCue(
      `${title} ${m.description || ''} ${m.language || ''} ${catHintBlob} ${genreStrings.join(' ')}`
    );
  const combinedGenre =
    genreStrings.slice(0, 3).join(' · ') ||
    (cat.name ? sanitizeSingleLineInput(cat.name, 28) : mappedCategory);

  const embeddedCatalogStreams = Array.isArray(m.streams)
    ? parseStremioStreamsResponse(addon, { streams: m.streams }).streams
    : [];
  const embeddedDirectUrl = embeddedCatalogStreams.find((s) => Boolean(s.url))?.url;
  const embeddedYtId = embeddedCatalogStreams.find((s) => Boolean(s.ytId))?.ytId || '';

  return {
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
      m.description || `${cat.name || mappedCategory} · ${addon.name}`,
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
      badgeLabelPtBr: isDub ? 'Dublado PT-BR' : mappedCategory,
    },
    voterIds: [],
    votesCount: 0,
  };
}

function mapCatalogTypeToCinemaCategory(catType: string, hint = ''): CinemaCategory {
  const low = catType.toLowerCase();
  if (low === 'anime' || /\banime\b/i.test(hint)) return 'Anime';
  if (low === 'series') return 'Série';
  if (low === 'tv' || low === 'channel') return 'Ao Vivo';
  return 'Filme';
}

export async function fetchStremioBoardCatalogs(
  addons: LocalAddonEntry[]
): Promise<{
  sections: StremioCatalogSection[];
  allItems: CinemaCandidate[];
  genres: string[];
}> {
  if (addons.length === 0) {
    return { sections: [], allItems: [], genres: [] };
  }

  const sections: StremioCatalogSection[] = [];
  const allItems: CinemaCandidate[] = [];
  const seenGlobalIds = new Set<string>();
  const genreSet = new Set<string>();

  await Promise.allSettled(
    addons.slice(0, 12).map(async (addon) => {
      const addonIsPtBr =
        Boolean(addon.tags?.includes('Dublado PT-BR')) ||
        detectPtBrCue(`${addon.name} ${addon.description || ''} ${addon.manifestUrl}`);

      if (addon.kind === 'm3u' || addon.kind === 'json') {
        const entries = await loadOrFetchPlaylistEntries(addon);
        const byGroup = new Map<string, CinemaCandidate[]>();
        for (const entry of entries.slice(0, 240)) {
          const itemId = `addon-${addon.id}-${entry.id}`;
          const groupName = sanitizeSingleLineInput(entry.group || addon.name, 42) || addon.name;
          const groupLower = groupName.toLowerCase();
          const cat: CinemaCategory =
            /anime|otaku/.test(groupLower)
              ? 'Anime'
              : /filme|movie/.test(groupLower)
                ? 'Filme'
                : /s[eé]rie|series/.test(groupLower)
                  ? 'Série'
                  : 'Ao Vivo';
          const isDub = addonIsPtBr || detectPtBrCue(`${entry.title} ${groupName}`);
          if (entry.group) genreSet.add(groupName);

          const cand: CinemaCandidate = {
            id: itemId,
            sourceAddonId: addon.id,
            sourceAddonName: addon.name,
            title: entry.title,
            category: cat,
            releaseYear: 2026,
            genre: groupName,
            synopsisPtBr: `Stream via ${addon.name}`,
            trailerYoutubeId: '',
            directVideoUrl: entry.url,
            isFullStream: true,
            isLiveChannel: cat === 'Ao Vivo',
            coverImageUrl: entry.logo,
            backdropUrl: entry.logo,
            dubbedPtBr: isDub,
            languageLabel: isDub ? `Dublado PT-BR · ${addon.name}` : addon.name,
            aiScore: 90,
            aiVerdictPtBr: addon.name,
            posterSpec: {
              primaryColor: '#0F172A',
              secondaryColor: '#050507',
              accentColor: '#00D18F',
              motif: cat === 'Anime' ? 'mecha' : 'cyber',
              taglinePtBr: addon.name,
              badgeLabelPtBr: isDub ? 'Dublado PT-BR' : cat,
            },
            voterIds: [],
            votesCount: 0,
          };

          const arr = byGroup.get(groupName) || [];
          arr.push(cand);
          byGroup.set(groupName, arr);

          if (!seenGlobalIds.has(itemId)) {
            seenGlobalIds.add(itemId);
            allItems.push(cand);
          }
        }

        let secIdx = 0;
        for (const [groupName, groupItems] of byGroup.entries()) {
          if (secIdx >= 8) break;
          secIdx += 1;
          sections.push({
            id: `sec-${addon.id}-${secIdx}`,
            addonId: addon.id,
            addonName: addon.name,
            catalogId: groupName,
            catalogType: groupItems[0]?.category || 'Ao Vivo',
            title: groupName === addon.name ? addon.name : `${groupName} · ${addon.name}`,
            category: groupItems[0]?.category || 'Ao Vivo',
            genres: [groupName],
            supportsSearch: true,
            items: groupItems.slice(0, 30),
          });
        }
        return;
      }

      const targetCatalogs = addon.catalogs.slice(0, 10);
      for (const cat of targetCatalogs) {
        for (const g of cat.genres || []) {
          genreSet.add(g);
        }
      }

      await Promise.allSettled(
        targetCatalogs.map(async (cat) => {
          const catUrl = buildStremioEndpointUrl(
            addon.manifestUrl,
            `/catalog/${encodeStremioSegment(cat.type)}/${encodeStremioSegment(cat.id)}.json`
          );
          if (!catUrl) return;
          try {
            const res = await fetch(catUrl, { signal: AbortSignal.timeout(6500) });
            if (!res.ok) return;
            const json = (await res.json()) as { metas?: RawStremioMetaItem[] };
            const secItems: CinemaCandidate[] = [];
            const secSeen = new Set<string>();
            for (const m of (json.metas ?? []).slice(0, 36)) {
              const cand = mapRawStremioMetaToCandidate(addon, cat, m, addonIsPtBr);
              if (!cand || secSeen.has(cand.id)) continue;
              secSeen.add(cand.id);
              secItems.push(cand);
              if (!seenGlobalIds.has(cand.id)) {
                seenGlobalIds.add(cand.id);
                allItems.push(cand);
              }
              if (Array.isArray(m.genres)) {
                for (const g of m.genres) {
                  if (typeof g === 'string' && g.trim()) {
                    genreSet.add(sanitizeSingleLineInput(g, 36));
                  }
                }
              }
            }

            if (secItems.length > 0) {
              const catLabel = cat.name
                ? sanitizeSingleLineInput(cat.name, 45)
                : cat.type === 'series'
                  ? 'Séries'
                  : cat.type === 'anime'
                    ? 'Animes'
                    : cat.type === 'tv' || cat.type === 'channel'
                      ? 'Canais ao Vivo'
                      : 'Filmes';
              sections.push({
                id: `sec-${addon.id}-${cat.type}-${cat.id}`,
                addonId: addon.id,
                addonName: addon.name,
                catalogId: cat.id,
                catalogType: cat.type,
                title: `${catLabel} · ${addon.name}`,
                category: mapCatalogTypeToCinemaCategory(cat.type, `${cat.name || ''} ${cat.id}`),
                genres: cat.genres || [],
                supportsSearch: Boolean(cat.supportsSearch),
                items: secItems,
              });
            }
          } catch {
            // ignore failing catalog
          }
        })
      );
    })
  );

  return {
    sections,
    allItems,
    genres: Array.from(genreSet)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .slice(0, 48),
  };
}

export async function fetchAddonCatalogGenreOrSearch(
  addons: LocalAddonEntry[],
  params: {
    query?: string;
    genre?: string;
    category?: 'all' | CinemaCategory;
  }
): Promise<CinemaCandidate[]> {
  const q = (params.query || '').trim();
  const genre = params.genre && params.genre !== 'Todos' ? params.genre.trim() : '';
  if (!q && !genre) return [];

  const results: CinemaCandidate[] = [];
  const seen = new Set<string>();

  await Promise.allSettled(
    addons.slice(0, 12).map(async (addon) => {
      if (addon.kind !== 'stremio') return;
      const addonIsPtBr =
        Boolean(addon.tags?.includes('Dublado PT-BR')) ||
        detectPtBrCue(`${addon.name} ${addon.description || ''} ${addon.manifestUrl}`);

      const candidateCatalogs = addon.catalogs.filter((c) => {
        if (params.category && params.category !== 'all') {
          const mapped = mapCatalogTypeToCinemaCategory(c.type, `${c.name || ''} ${c.id}`);
          if (mapped !== params.category) return false;
        }
        if (q) return Boolean(c.supportsSearch);
        if (genre) {
          return Array.isArray(c.genres) && c.genres.some((g) => g.toLowerCase() === genre.toLowerCase());
        }
        return false;
      });

      await Promise.allSettled(
        candidateCatalogs.slice(0, 4).map(async (cat) => {
          const extraSegment = q
            ? `search=${encodeURIComponent(q)}`
            : `genre=${encodeURIComponent(genre)}`;
          const url = buildStremioEndpointUrl(
            addon.manifestUrl,
            `/catalog/${encodeStremioSegment(cat.type)}/${encodeStremioSegment(cat.id)}/${extraSegment}.json`
          );
          if (!url) return;
          try {
            const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
            if (!res.ok) return;
            const json = (await res.json()) as { metas?: RawStremioMetaItem[] };
            for (const m of (json.metas ?? []).slice(0, 30)) {
              const cand = mapRawStremioMetaToCandidate(addon, cat, m, addonIsPtBr);
              if (!cand || seen.has(cand.id)) continue;
              seen.add(cand.id);
              results.push(cand);
            }
          } catch {
            // ignore search/genre error
          }
        })
      );
    })
  );

  return results;
}

export async function fetchStremioItemMeta(
  addons: LocalAddonEntry[],
  item: CinemaCandidate
): Promise<StremioItemMetaDetails | null> {
  if (item.category === 'Ao Vivo') return null;
  const ownerAddon = item.sourceAddonId
    ? addons.find((a) => a.id === item.sourceAddonId && a.kind === 'stremio' && a.hasMetaResource !== false)
    : undefined;
  const metaType =
    item.sourceCatalogType ||
    (item.category === 'Filme' ? 'movie' : item.category === 'Anime' ? 'series' : 'series');
  const rawId = item.sourceRawId || item.imdbId || (item.tmdbId ? `tmdb:${item.tmdbId}` : '');

  const endpoints: string[] = [];
  if (ownerAddon && rawId) {
    const u = buildStremioEndpointUrl(
      ownerAddon.manifestUrl,
      `/meta/${encodeStremioSegment(metaType)}/${encodeStremioSegment(rawId)}.json`
    );
    if (u) endpoints.push(u);
  }
  if (item.imdbId && /^tt\d{5,12}$/i.test(item.imdbId)) {
    const cmType = item.category === 'Filme' ? 'movie' : 'series';
    endpoints.push(`https://v3-cinemeta.strem.io/meta/${cmType}/${encodeURIComponent(item.imdbId)}.json`);
  }

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        meta?: {
          imdb_id?: string;
          moviedb_id?: string | number;
          description?: string;
          background?: string;
          poster?: string;
          genres?: string[];
          cast?: string[];
          runtime?: string;
          imdbRating?: string;
          trailers?: Array<{ source?: string; type?: string }>;
          videos?: Array<{
            id?: string;
            title?: string;
            name?: string;
            season?: number | string;
            episode?: number | string;
            number?: number | string;
            overview?: string;
            thumbnail?: string;
          }>;
        };
      };
      const meta = json.meta;
      if (!meta) continue;

      const episodes: StremioMetaEpisode[] = [];
      if (Array.isArray(meta.videos)) {
        for (const v of meta.videos) {
          const epNum = Number(v.episode ?? v.number);
          const sNum = Number(v.season ?? 1);
          if (!Number.isFinite(epNum) || epNum <= 0) continue;
          episodes.push({
            id: String(v.id || `${sNum}:${epNum}`),
            season: Number.isFinite(sNum) && sNum >= 0 ? sNum : 1,
            episode: epNum,
            title: sanitizeSingleLineInput(v.title || v.name || `Episódio ${epNum}`, 90),
            overview: v.overview ? sanitizeSingleLineInput(v.overview, 200) : undefined,
            thumbnail: sanitizeStrictHttpsStreamUrl(v.thumbnail) || undefined,
          });
        }
      }

      const firstYt = Array.isArray(meta.trailers)
        ? meta.trailers.find((t) => t?.source && /^[A-Za-z0-9_-]{6,20}$/.test(t.source))?.source
        : undefined;

      return {
        imdbId:
          meta.imdb_id && /^tt\d{5,12}$/i.test(meta.imdb_id)
            ? meta.imdb_id
            : undefined,
        tmdbId:
          meta.moviedb_id && /^\d{1,12}$/.test(String(meta.moviedb_id))
            ? String(meta.moviedb_id)
            : undefined,
        description: meta.description ? sanitizeSingleLineInput(meta.description, 420) : undefined,
        backdropUrl: sanitizeStrictHttpsStreamUrl(meta.background) || undefined,
        coverImageUrl: sanitizeStrictHttpsStreamUrl(meta.poster) || undefined,
        trailerYoutubeId: firstYt,
        genres: Array.isArray(meta.genres)
          ? meta.genres.filter((g): g is string => typeof g === 'string').slice(0, 6)
          : undefined,
        cast: Array.isArray(meta.cast)
          ? meta.cast.filter((c): c is string => typeof c === 'string').slice(0, 6)
          : undefined,
        runtime: meta.runtime ? sanitizeSingleLineInput(meta.runtime, 30) : undefined,
        imdbRating: meta.imdbRating ? sanitizeSingleLineInput(meta.imdbRating, 10) : undefined,
        episodes,
      };
    } catch {
      // try next endpoint
    }
  }

  return null;
}

export async function fetchUserAddonsCatalogPreview(
  addons: LocalAddonEntry[]
): Promise<CinemaCandidate[]> {
  const board = await fetchStremioBoardCatalogs(addons);
  return board.allItems;
}
