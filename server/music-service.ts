import type {
  CatalogTrack,
  MusicDiscoveryResponse,
  MusicSearchResponse,
  MusicSection,
  MusicVersionTag,
} from '../src/types/music.ts';

const AUDIUS_HOST = 'https://discoveryprovider.audius.co/v1';
const DEEZER_HOST = 'https://api.deezer.com';
const ITUNES_HOST = 'https://itunes.apple.com';

const ALLOWED_SECTIONS = new Set<MusicSection>([
  'for_you',
  'top_global',
  'releases',
  'remixes',
  'covers',
  'brazil',
  'world',
]);
const ALLOWED_CATEGORIES = new Set(['all', 'remixes', 'covers', 'releases']);

function safeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function sanitizeMusicQuery(raw: unknown, maxLen = 100): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeMusicCountry(raw: unknown, fallback: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase();
  if (cleaned === 'GLOBAL' || /^[A-Z]{2}$/.test(cleaned)) {
    return cleaned;
  }
  return fallback;
}

const COUNTRY_CHARTS_DEEZER: Record<string, number> = {
  GLOBAL: 0,
  BR: 16,
  US: 1313621735,
  GB: 1111142221,
  FR: 1109890291,
  DE: 1111143121,
  ES: 1116190041,
  MX: 1111142361,
  JP: 1362508955,
  KR: 1362510315,
};

const discoveryCache = new Map<string, { updatedAt: number; data: MusicDiscoveryResponse }>();
const musicSearchCache = new Map<string, { updatedAt: number; data: MusicSearchResponse }>();

export function detectMusicVersionTag(
  title: string,
  versionHint = '',
  releaseDate?: string
): MusicVersionTag {
  const full = `${title} ${versionHint}`.toLowerCase();
  if (/(sped\s*up|nightcore|speed\s*up)/i.test(full)) return 'Sped Up';
  if (/(slowed|reverb|chopped|screwed)/i.test(full)) return 'Slowed';
  if (/(remix|bootleg|mashup|vip\s*mix|club\s*mix|dj\s+edit|flip\b|edit\b)/i.test(full)) {
    return 'Remix';
  }
  if (/(cover|tribute|karaoke|instrumental|acoustic|vers[aã]o|piseiro\s*version|c[oó]pia)/i.test(full)) {
    return 'Cover / Versão';
  }
  if (/(\blive\b|ao\s*vivo|ac[uú]stico\s*ao\s*vivo|unplugged)/i.test(full)) {
    return 'Ao Vivo';
  }
  if (releaseDate) {
    const ts = Date.parse(releaseDate);
    if (Number.isFinite(ts) && Date.now() - ts < 180 * 24 * 60 * 60 * 1000) {
      return 'Lançamento';
    }
  }
  return 'Original';
}

function normalizeTitleKey(title: string, artist: string): string {
  const cleanTitle = title
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim();
  const cleanArtist = artist
    .toLowerCase()
    .split(',')[0]
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .trim();
  return `${cleanTitle}::${cleanArtist}`;
}

function dedupeCatalogTracks(tracks: CatalogTrack[]): CatalogTrack[] {
  const seenIds = new Set<string>();
  const seenKeys = new Map<string, number>();
  const out: CatalogTrack[] = [];

  for (const track of tracks) {
    if (!track.audioUrl || !track.title) continue;
    if (seenIds.has(track.id)) continue;

    const key = normalizeTitleKey(track.title, track.artist);
    const existingIdx = seenKeys.get(key);
    if (existingIdx !== undefined) {
      // Prefer full Audius stream over 30s preview when exact same song/artist appears
      if (track.isFullStream && !out[existingIdx].isFullStream) {
        seenIds.add(track.id);
        out[existingIdx] = track;
      }
      continue;
    }

    seenIds.add(track.id);
    seenKeys.set(key, out.length);
    out.push(track);
  }
  return out;
}

interface DeezerTrackRaw {
  id: number | string;
  title?: string;
  title_short?: string;
  title_version?: string;
  link?: string;
  duration?: number;
  explicit_lyrics?: boolean;
  preview?: string;
  release_date?: string;
  artist?: { name?: string };
  album?: {
    title?: string;
    cover_xl?: string;
    cover_big?: string;
    cover_medium?: string;
    release_date?: string;
  };
}

function mapDeezerTrack(raw: DeezerTrackRaw, country = 'GLOBAL', forceTag?: MusicVersionTag): CatalogTrack | null {
  const audioUrl = safeHttpUrl(raw.preview);
  const title = String(raw.title || raw.title_short || '').trim();
  if (!audioUrl || !title) return null;
  const artist = String(raw.artist?.name || 'Artista').trim();
  const releaseDate = raw.release_date || raw.album?.release_date;
  const cover =
    safeHttpUrl(raw.album?.cover_xl) ||
    safeHttpUrl(raw.album?.cover_big) ||
    safeHttpUrl(raw.album?.cover_medium) ||
    '';

  return {
    id: `dz-${raw.id}`,
    title,
    artist,
    album: raw.album?.title || undefined,
    cover,
    audioUrl,
    previewUrl: audioUrl,
    durationSec: 30,
    startSec: 0,
    isFullStream: false,
    source: 'deezer',
    versionTag: forceTag ?? detectMusicVersionTag(title, raw.title_version || '', releaseDate),
    releaseDate,
    country,
    explicit: Boolean(raw.explicit_lyrics),
    externalUrl: safeHttpUrl(raw.link),
  };
}

async function fetchDeezerChart(chartId: number, country = 'GLOBAL', limit = 24): Promise<CatalogTrack[]> {
  try {
    const res = await fetch(`${DEEZER_HOST}/chart/${chartId}/tracks?limit=${limit}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: DeezerTrackRaw[] };
    const rows = Array.isArray(data.data) ? data.data : [];
    return rows
      .map((r) => mapDeezerTrack(r, country))
      .filter((t): t is CatalogTrack => Boolean(t));
  } catch {
    return [];
  }
}

async function fetchDeezerTopReleases(limit = 10): Promise<CatalogTrack[]> {
  try {
    const albumsRes = await fetch(`${DEEZER_HOST}/chart/0/albums?limit=${limit}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (!albumsRes.ok) return [];
    const albumsJson = (await albumsRes.json()) as {
      data?: Array<{
        id: number;
        title?: string;
        cover_xl?: string;
        cover_big?: string;
        artist?: { name?: string };
      }>;
    };
    const albums = Array.isArray(albumsJson.data) ? albumsJson.data.slice(0, 8) : [];
    const albumTracks = await Promise.all(
      albums.map(async (alb) => {
        try {
          const r = await fetch(`${DEEZER_HOST}/album/${alb.id}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(5000),
          });
          if (!r.ok) return [] as CatalogTrack[];
          const detail = (await r.json()) as {
            release_date?: string;
            cover_xl?: string;
            cover_big?: string;
            genres?: { data?: Array<{ name?: string }> };
            tracks?: { data?: DeezerTrackRaw[] };
          };
          const firstTracks = Array.isArray(detail.tracks?.data) ? detail.tracks.data.slice(0, 2) : [];
          const genre = detail.genres?.data?.[0]?.name;
          return firstTracks
            .map((tr) =>
              mapDeezerTrack(
                {
                  ...tr,
                  release_date: detail.release_date,
                  album: {
                    title: alb.title,
                    cover_xl: detail.cover_xl || alb.cover_xl,
                    cover_big: detail.cover_big || alb.cover_big,
                    release_date: detail.release_date,
                  },
                },
                'GLOBAL',
                'Lançamento'
              )
            )
            .filter((t): t is CatalogTrack => Boolean(t))
            .map((t) => ({ ...t, genre: genre || t.genre }));
        } catch {
          return [] as CatalogTrack[];
        }
      })
    );
    return albumTracks.flat();
  } catch {
    return [];
  }
}

async function searchDeezer(query: string, limit = 20, country = 'GLOBAL'): Promise<CatalogTrack[]> {
  try {
    const res = await fetch(
      `${DEEZER_HOST}/search?q=${encodeURIComponent(query)}&limit=${limit}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: DeezerTrackRaw[] };
    const rows = Array.isArray(data.data) ? data.data : [];
    return rows
      .map((r) => mapDeezerTrack(r, country))
      .filter((t): t is CatalogTrack => Boolean(t));
  } catch {
    return [];
  }
}

interface AudiusTrackRaw {
  id?: string;
  title?: string;
  duration?: number;
  genre?: string;
  release_date?: string;
  permalink?: string;
  tags?: string;
  is_streamable?: boolean;
  user?: { name?: string; handle?: string };
  artwork?: {
    '1000x1000'?: string;
    '480x480'?: string;
    '150x150'?: string;
  };
}

function mapAudiusTrack(raw: AudiusTrackRaw, country = 'GLOBAL'): CatalogTrack | null {
  const id = String(raw.id || '').trim();
  const title = String(raw.title || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !title || raw.is_streamable === false) return null;
  const artist = String(raw.user?.name || raw.user?.handle || 'Artista Independente').trim();
  const cover =
    safeHttpUrl(raw.artwork?.['480x480']) ||
    safeHttpUrl(raw.artwork?.['1000x1000']) ||
    safeHttpUrl(raw.artwork?.['150x150']) ||
    '';
  const audioUrl = `${AUDIUS_HOST}/tracks/${encodeURIComponent(id)}/stream?app_name=SYNQ`;
  const permalinkPath = typeof raw.permalink === 'string' && raw.permalink.startsWith('/') ? raw.permalink : '';
  return {
    id: `aud-${id}`,
    title,
    artist,
    cover,
    audioUrl,
    previewUrl: audioUrl,
    durationSec: Math.max(15, Number(raw.duration) || 180),
    startSec: 0,
    isFullStream: true,
    source: 'audius',
    versionTag: detectMusicVersionTag(title, raw.tags || '', raw.release_date),
    genre: raw.genre || undefined,
    releaseDate: raw.release_date,
    country,
    externalUrl: permalinkPath ? safeHttpUrl(`https://audius.co${permalinkPath}`) : undefined,
  };
}

async function fetchAudiusTrending(genre = '', limit = 20): Promise<CatalogTrack[]> {
  try {
    const genreParam = genre && genre !== 'Todos' ? `&genre=${encodeURIComponent(genre)}` : '';
    const res = await fetch(
      `${AUDIUS_HOST}/tracks/trending?app_name=SYNQ&limit=${limit}${genreParam}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: AudiusTrackRaw[] };
    const rows = Array.isArray(data.data) ? data.data : [];
    return rows
      .map((r) => mapAudiusTrack(r))
      .filter((t): t is CatalogTrack => Boolean(t));
  } catch {
    return [];
  }
}

async function searchAudius(query: string, limit = 20): Promise<CatalogTrack[]> {
  try {
    const res = await fetch(
      `${AUDIUS_HOST}/tracks/search?query=${encodeURIComponent(query)}&app_name=SYNQ&limit=${limit}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: AudiusTrackRaw[] };
    const rows = Array.isArray(data.data) ? data.data : [];
    return rows
      .map((r) => mapAudiusTrack(r))
      .filter((t): t is CatalogTrack => Boolean(t));
  } catch {
    return [];
  }
}

interface ItunesTrackRaw {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  primaryGenreName?: string;
  trackExplicitness?: string;
  trackViewUrl?: string;
}

function mapItunesTrack(raw: ItunesTrackRaw, country = 'US', forceTag?: MusicVersionTag): CatalogTrack | null {
  const audioUrl = safeHttpUrl(raw.previewUrl);
  const title = String(raw.trackName || '').trim();
  if (!audioUrl || !title) return null;
  const cover =
    safeHttpUrl(raw.artworkUrl100 ? raw.artworkUrl100.replace('100x100bb', '600x600bb') : '') || '';
  return {
    id: `it-${raw.trackId || `${title}-${raw.artistName}`}`,
    title,
    artist: String(raw.artistName || 'Artista').trim(),
    album: raw.collectionName || undefined,
    cover,
    audioUrl,
    previewUrl: audioUrl,
    durationSec: 30,
    startSec: 0,
    isFullStream: false,
    source: 'itunes',
    versionTag: forceTag ?? detectMusicVersionTag(title, '', raw.releaseDate),
    genre: raw.primaryGenreName || undefined,
    releaseDate: raw.releaseDate,
    country,
    explicit: raw.trackExplicitness === 'explicit',
    externalUrl: safeHttpUrl(raw.trackViewUrl),
  };
}

async function fetchItunesTopSongs(country = 'US', limit = 20): Promise<CatalogTrack[]> {
  try {
    const cc = /^[A-Z]{2}$/.test(country) ? country.toLowerCase() : 'us';
    const rssRes = await fetch(`${ITUNES_HOST}/${cc}/rss/topsongs/limit=${limit}/json`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5500),
    });
    if (!rssRes.ok) return [];
    const rssJson = (await rssRes.json()) as {
      feed?: {
        entry?: Array<{
          id?: { attributes?: { 'im:id'?: string } };
        }>;
      };
    };
    const ids = (rssJson.feed?.entry ?? [])
      .map((e) => e.id?.attributes?.['im:id'])
      .filter((id): id is string => Boolean(id))
      .slice(0, limit);
    if (ids.length === 0) return [];

    const lookupRes = await fetch(
      `${ITUNES_HOST}/lookup?id=${encodeURIComponent(ids.join(','))}&country=${cc}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!lookupRes.ok) return [];
    const lookupJson = (await lookupRes.json()) as { results?: ItunesTrackRaw[] };
    return (lookupJson.results ?? [])
      .map((r) => mapItunesTrack(r, cc.toUpperCase()))
      .filter((t): t is CatalogTrack => Boolean(t));
  } catch {
    return [];
  }
}

async function searchItunes(query: string, country = 'BR', limit = 20): Promise<CatalogTrack[]> {
  try {
    const cc = /^[A-Z]{2}$/.test(country) ? country : 'BR';
    const res = await fetch(
      `${ITUNES_HOST}/search?term=${encodeURIComponent(query)}&entity=song&media=music&country=${cc}&limit=${limit}`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: ItunesTrackRaw[] };
    return (data.results ?? [])
      .map((r) => mapItunesTrack(r, cc))
      .filter((t): t is CatalogTrack => Boolean(t));
  } catch {
    return [];
  }
}

function interleaveLists(lists: CatalogTrack[][], limit = 60): CatalogTrack[] {
  const merged: CatalogTrack[] = [];
  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const list of lists) {
      if (i < list.length) merged.push(list[i]);
    }
  }
  return dedupeCatalogTracks(merged).slice(0, limit);
}

export async function fetchGlobalMusicDiscovery(params: {
  section?: string;
  country?: string;
  genre?: string;
}): Promise<MusicDiscoveryResponse> {
  const rawSection = String(params.section || 'for_you').trim().toLowerCase() as MusicSection;
  const section: MusicSection = ALLOWED_SECTIONS.has(rawSection) ? rawSection : 'for_you';
  const country = sanitizeMusicCountry(params.country, 'GLOBAL');
  const genre = sanitizeMusicQuery(params.genre, 40) || 'Todos';

  const cacheKey = `${section}:${country}:${genre.toLowerCase()}`;
  const cached = discoveryCache.get(cacheKey);
  if (cached && Date.now() - cached.updatedAt < 90_000) {
    return cached.data;
  }

  let lists: CatalogTrack[][] = [];

  if (genre && genre !== 'Todos') {
    const [dz, aud, it] = await Promise.all([
      searchDeezer(`${genre} ${country !== 'GLOBAL' ? country : ''}`.trim(), 18, country),
      searchAudius(genre, 16),
      searchItunes(genre, country === 'GLOBAL' ? 'BR' : country, 18),
    ]);
    lists = [aud, dz, it];
  } else if (section === 'releases') {
    const year = new Date().getFullYear();
    const [dzReleases, itBr, itUs, audNew] = await Promise.all([
      fetchDeezerTopReleases(10),
      searchItunes(`lançamentos ${year}`, 'BR', 16),
      searchItunes(`new music ${year}`, 'US', 16),
      fetchAudiusTrending('', 14),
    ]);
    const markedReleases = [...dzReleases, ...itBr, ...itUs].map((t) => ({
      ...t,
      versionTag: t.versionTag === 'Original' ? ('Lançamento' as const) : t.versionTag,
    }));
    lists = [markedReleases, audNew];
  } else if (section === 'remixes') {
    const [audRemix, audSped, dzRemix, itRemix, dzSlowed] = await Promise.all([
      searchAudius('remix', 16),
      searchAudius('sped up', 14),
      searchDeezer('remix', 16),
      searchItunes('remix', 'BR', 14),
      searchDeezer('slowed reverb', 12),
    ]);
    lists = [audRemix, dzRemix, audSped, itRemix, dzSlowed];
  } else if (section === 'covers') {
    const [dzCover, itCover, audCover, dzAcoustic] = await Promise.all([
      searchDeezer('cover version', 16),
      searchItunes('acoustic cover', 'US', 16),
      searchAudius('cover', 16),
      searchDeezer('instrumental tribute', 14),
    ]);
    const marked = [...dzCover, ...itCover, ...audCover, ...dzAcoustic].map((t) => ({
      ...t,
      versionTag: t.versionTag === 'Original' ? ('Cover / Versão' as const) : t.versionTag,
    }));
    lists = [marked];
  } else if (section === 'brazil') {
    const [dzBr, itBr, audFunk, dzSertanejo] = await Promise.all([
      fetchDeezerChart(COUNTRY_CHARTS_DEEZER.BR, 'BR', 24),
      fetchItunesTopSongs('BR', 20),
      searchAudius('brazilian funk', 14),
      searchDeezer('funk sertanejo trap br', 14, 'BR'),
    ]);
    lists = [dzBr, itBr, audFunk, dzSertanejo];
  } else if (section === 'world') {
    const targetCc = country === 'GLOBAL' ? 'US' : country;
    const dzChartId = COUNTRY_CHARTS_DEEZER[targetCc] ?? 0;
    const [dzWorld, itWorld, audWorld] = await Promise.all([
      fetchDeezerChart(dzChartId, targetCc, 24),
      fetchItunesTopSongs(targetCc, 22),
      fetchAudiusTrending('', 14),
    ]);
    lists = [itWorld, dzWorld, audWorld];
  } else if (section === 'top_global') {
    const [dzGlobal, itUs, itBr, audTrending] = await Promise.all([
      fetchDeezerChart(0, 'GLOBAL', 25),
      fetchItunesTopSongs('US', 18),
      fetchItunesTopSongs('BR', 16),
      fetchAudiusTrending('', 18),
    ]);
    lists = [dzGlobal, audTrending, itUs, itBr];
  } else {
    // 'for_you' — global blend: worldwide hits + BR + full-length Audius + remixes + releases
    const [dzGlobal, dzBr, audTrending, releases, itUs] = await Promise.all([
      fetchDeezerChart(0, 'GLOBAL', 16),
      fetchDeezerChart(COUNTRY_CHARTS_DEEZER.BR, 'BR', 14),
      fetchAudiusTrending('', 16),
      fetchDeezerTopReleases(6),
      fetchItunesTopSongs('US', 12),
    ]);
    lists = [audTrending, dzGlobal, dzBr, releases, itUs];
  }

  const tracks = interleaveLists(lists, 60);
  const sources = Array.from(new Set(tracks.map((t) => t.source)));
  const payload: MusicDiscoveryResponse = {
    tracks,
    section,
    country,
    genre,
    sources,
    updatedAt: Date.now(),
  };

  if (tracks.length > 0) {
    if (discoveryCache.size > 50) {
      const oldest = discoveryCache.keys().next().value;
      if (oldest) discoveryCache.delete(oldest);
    }
    discoveryCache.set(cacheKey, { updatedAt: payload.updatedAt, data: payload });
  }

  return payload;
}

export async function searchGlobalMusic(params: {
  q: string;
  category?: string;
  country?: string;
  limit?: number;
}): Promise<MusicSearchResponse> {
  const q = sanitizeMusicQuery(params.q, 100);
  const rawCategory = String(params.category || 'all').trim().toLowerCase();
  const category = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : 'all';
  const country = sanitizeMusicCountry(params.country, 'BR');
  const limit = Math.max(10, Math.min(60, Number(params.limit) || 40));

  if (!q) {
    return {
      tracks: [],
      query: '',
      category,
      country,
      sources: [],
      updatedAt: Date.now(),
    };
  }

  const cacheKey = `${q.toLowerCase()}::${category}::${country}`;
  const cached = musicSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.updatedAt < 60_000) {
    return cached.data;
  }

  const effectiveQuery =
    category === 'remixes' && !/remix|sped|slowed/i.test(q)
      ? `${q} remix`
      : category === 'covers' && !/cover|acoustic|instrumental|tribute/i.test(q)
        ? `${q} cover`
        : category === 'releases'
          ? `${q} ${new Date().getFullYear()}`
          : q;

  const [audTracks, dzTracks, itTracks] = await Promise.all([
    searchAudius(effectiveQuery, 20),
    searchDeezer(effectiveQuery, 22, country),
    searchItunes(effectiveQuery, country === 'GLOBAL' ? 'US' : country, 22),
  ]);

  let combined = interleaveLists([dzTracks, audTracks, itTracks], limit);
  if (category === 'remixes') {
    const remixesOnly = combined.filter(
      (t) =>
        t.versionTag === 'Remix' ||
        t.versionTag === 'Sped Up' ||
        t.versionTag === 'Slowed' ||
        /remix|sped|slowed|edit|flip|bootleg/i.test(t.title)
    );
    if (remixesOnly.length >= 4) combined = remixesOnly;
  } else if (category === 'covers') {
    const coversOnly = combined.filter(
      (t) =>
        t.versionTag === 'Cover / Versão' ||
        /cover|acoustic|instrumental|tribute|vers[aã]o/i.test(t.title)
    );
    if (coversOnly.length >= 4) combined = coversOnly;
  }

  const sources = Array.from(new Set(combined.map((t) => t.source)));
  const payload: MusicSearchResponse = {
    tracks: combined,
    query: q,
    category,
    country,
    sources,
    updatedAt: Date.now(),
  };

  if (musicSearchCache.size > 60) {
    const oldest = musicSearchCache.keys().next().value;
    if (oldest) musicSearchCache.delete(oldest);
  }
  musicSearchCache.set(cacheKey, { updatedAt: payload.updatedAt, data: payload });

  return payload;
}
