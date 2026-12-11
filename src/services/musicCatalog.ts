import type { MusicTrack } from '@/store';
import type {
  CatalogTrack,
  MusicDiscoveryResponse,
  MusicPlaylist,
  MusicSearchResponse,
  MusicSection,
  MusicVersionTag,
} from '@/types/music';

const AUDIUS_API = 'https://discoveryprovider.audius.co/v1';
const ITUNES_API = 'https://itunes.apple.com';

const PLAYLISTS_STORAGE_KEY = 'synq_v4_music_playlists';
const RECENT_TRACKS_STORAGE_KEY = 'synq_v4_music_recent';

export const MUSIC_COUNTRIES: Array<{ code: string; label: string }> = [
  { code: 'GLOBAL', label: 'Mundo' },
  { code: 'BR', label: 'Brasil' },
  { code: 'US', label: 'EUA' },
  { code: 'GB', label: 'Reino Unido' },
  { code: 'JP', label: 'Japão' },
  { code: 'KR', label: 'Coreia' },
  { code: 'MX', label: 'México' },
  { code: 'ES', label: 'Espanha' },
  { code: 'FR', label: 'França' },
  { code: 'DE', label: 'Alemanha' },
  { code: 'NG', label: 'Nigéria' },
];

export const MUSIC_GENRES: string[] = [
  'Todos',
  'Pop',
  'Hip-Hop/Rap',
  'Funk',
  'Eletrônica',
  'Phonk',
  'Rock',
  'R&B',
  'Reggaeton',
  'K-Pop',
  'Lo-Fi',
  'Sertanejo',
  'MPB',
];

function detectVersionTag(title: string, releaseDate?: string): MusicVersionTag {
  const lower = title.toLowerCase();
  if (/(sped\s*up|nightcore|speed\s*up)/i.test(lower)) return 'Sped Up';
  if (/(slowed|reverb|chopped)/i.test(lower)) return 'Slowed';
  if (/(remix|bootleg|mashup|vip\s*mix|dj\s+edit|flip\b|edit\b)/i.test(lower)) return 'Remix';
  if (/(cover|tribute|karaoke|instrumental|acoustic|vers[aã]o|c[oó]pia)/i.test(lower)) {
    return 'Cover / Versão';
  }
  if (/(\blive\b|ao\s*vivo|unplugged)/i.test(lower)) return 'Ao Vivo';
  if (releaseDate) {
    const ts = Date.parse(releaseDate);
    if (Number.isFinite(ts) && Date.now() - ts < 180 * 24 * 60 * 60 * 1000) {
      return 'Lançamento';
    }
  }
  return 'Original';
}

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export { formatDuration };

export function toBioMusicTrack(track: CatalogTrack | MusicTrack): MusicTrack {
  const audio = ('audioUrl' in track && track.audioUrl) || track.previewUrl || '';
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    cover: track.cover,
    explicit: track.explicit,
    previewUrl: audio,
    startSec: track.startSec ?? 0,
    durationSec: Math.min(30, Math.max(15, track.durationSec || 30)),
  };
}

export function fromSavedTrack(track: MusicTrack): CatalogTrack {
  const audio = track.previewUrl || '';
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    cover: track.cover,
    audioUrl: audio,
    previewUrl: audio,
    durationSec: track.durationSec || 30,
    startSec: track.startSec ?? 0,
    isFullStream: audio.includes('audius'),
    source: audio.includes('audius') ? 'audius' : audio.includes('dzcdn') ? 'deezer' : 'itunes',
    versionTag: detectVersionTag(track.title),
    explicit: track.explicit,
  };
}

async function directFallbackSearch(
  query: string,
  country = 'BR',
  category = 'all'
): Promise<CatalogTrack[]> {
  const cc = country === 'GLOBAL' ? 'US' : country;
  const effectiveQ =
    category === 'remixes' && !/remix|sped|slowed/i.test(query)
      ? `${query} remix`
      : category === 'covers' && !/cover|acoustic|tribute/i.test(query)
        ? `${query} cover`
        : query;

  const [itRes, audRes] = await Promise.all([
    fetch(
      `${ITUNES_API}/search?term=${encodeURIComponent(effectiveQ)}&entity=song&media=music&country=${cc}&limit=24`
    ).catch(() => null),
    fetch(
      `${AUDIUS_API}/tracks/search?query=${encodeURIComponent(effectiveQ)}&app_name=SYNQ&limit=16`
    ).catch(() => null),
  ]);

  const tracks: CatalogTrack[] = [];
  if (audRes?.ok) {
    const json = (await audRes.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        genre?: string;
        release_date?: string;
        permalink?: string;
        is_streamable?: boolean;
        user?: { name?: string };
        artwork?: { '480x480'?: string; '150x150'?: string };
      }>;
    };
    for (const r of json.data ?? []) {
      if (!r.id || !r.title || r.is_streamable === false) continue;
      const url = `${AUDIUS_API}/tracks/${encodeURIComponent(r.id)}/stream?app_name=SYNQ`;
      tracks.push({
        id: `aud-${r.id}`,
        title: r.title,
        artist: r.user?.name || 'Artista Independente',
        cover: r.artwork?.['480x480'] || r.artwork?.['150x150'] || '',
        audioUrl: url,
        previewUrl: url,
        durationSec: Number(r.duration) || 180,
        startSec: 0,
        isFullStream: true,
        source: 'audius',
        versionTag: detectVersionTag(r.title, r.release_date),
        genre: r.genre,
        releaseDate: r.release_date,
        country: cc,
        externalUrl: r.permalink ? `https://audius.co${r.permalink}` : undefined,
      });
    }
  }

  if (itRes?.ok) {
    const json = (await itRes.json().catch(() => ({}))) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
        releaseDate?: string;
        primaryGenreName?: string;
        trackExplicitness?: string;
        trackViewUrl?: string;
      }>;
    };
    for (const r of json.results ?? []) {
      if (!r.previewUrl || !r.trackName) continue;
      tracks.push({
        id: `it-${r.trackId}`,
        title: r.trackName,
        artist: r.artistName || 'Artista',
        album: r.collectionName,
        cover: r.artworkUrl100 ? r.artworkUrl100.replace('100x100bb', '600x600bb') : '',
        audioUrl: r.previewUrl,
        previewUrl: r.previewUrl,
        durationSec: 30,
        startSec: 0,
        isFullStream: false,
        source: 'itunes',
        versionTag: detectVersionTag(r.trackName, r.releaseDate),
        genre: r.primaryGenreName,
        releaseDate: r.releaseDate,
        country: cc,
        explicit: r.trackExplicitness === 'explicit',
        externalUrl: r.trackViewUrl,
      });
    }
  }
  return tracks;
}

export async function fetchMusicDiscovery(params: {
  section: MusicSection;
  country?: string;
  genre?: string;
}): Promise<MusicDiscoveryResponse> {
  const country = params.country || 'GLOBAL';
  const genre = params.genre || 'Todos';

  try {
    const qs = new URLSearchParams({
      section: params.section,
      country,
      genre,
    });
    const res = await fetch(`/api/music/discover?${qs.toString()}`);
    const text = await res.text();
    const trimmed = text.trim();
    const isHtml = /^<!doctype\s+html|^<html[\s>]/i.test(trimmed);
    if (res.ok && trimmed && !isHtml) {
      const parsed = JSON.parse(trimmed) as MusicDiscoveryResponse;
      if (Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
        return parsed;
      }
    }
  } catch {
    // fallback directly to browser CORS endpoints
  }

  const fallbackQuery =
    genre !== 'Todos'
      ? genre
      : params.section === 'remixes'
        ? 'remix sped up slowed'
        : params.section === 'covers'
          ? 'acoustic cover version'
          : params.section === 'releases'
            ? `new hits ${new Date().getFullYear()}`
            : params.section === 'brazil'
              ? 'top brasil funk sertanejo'
              : 'top hits global';

  const fallbackTracks = await directFallbackSearch(
    fallbackQuery,
    params.section === 'brazil' ? 'BR' : country,
    params.section === 'remixes' ? 'remixes' : params.section === 'covers' ? 'covers' : 'all'
  );

  return {
    tracks: fallbackTracks,
    section: params.section,
    country,
    genre,
    sources: Array.from(new Set(fallbackTracks.map((t) => t.source))),
    updatedAt: Date.now(),
  };
}

export async function searchMusicCatalog(params: {
  query: string;
  category?: string;
  country?: string;
}): Promise<MusicSearchResponse> {
  const q = params.query.trim();
  const category = params.category || 'all';
  const country = params.country || 'BR';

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

  try {
    const qs = new URLSearchParams({ q, category, country, limit: '45' });
    const res = await fetch(`/api/music/search?${qs.toString()}`);
    const text = await res.text();
    const trimmed = text.trim();
    const isHtml = /^<!doctype\s+html|^<html[\s>]/i.test(trimmed);
    if (res.ok && trimmed && !isHtml) {
      const parsed = JSON.parse(trimmed) as MusicSearchResponse;
      if (Array.isArray(parsed.tracks)) {
        return parsed;
      }
    }
  } catch {
    // fallback below
  }

  const fallbackTracks = await directFallbackSearch(q, country, category);
  return {
    tracks: fallbackTracks,
    query: q,
    category,
    country,
    sources: Array.from(new Set(fallbackTracks.map((t) => t.source))),
    updatedAt: Date.now(),
  };
}

export function getMusicPlaylists(): MusicPlaylist[] {
  try {
    const raw = localStorage.getItem(PLAYLISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMusicPlaylists(list: MusicPlaylist[]): void {
  try {
    localStorage.setItem(PLAYLISTS_STORAGE_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // ignore quota errors
  }
}

export function createMusicPlaylist(name: string, firstTrack?: CatalogTrack): MusicPlaylist[] {
  const clean = name.trim().slice(0, 60);
  if (!clean) return getMusicPlaylists();
  const now = Date.now();
  const next: MusicPlaylist = {
    id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    tracks: firstTrack ? [firstTrack] : [],
    createdAt: now,
    updatedAt: now,
  };
  const updated = [next, ...getMusicPlaylists()];
  saveMusicPlaylists(updated);
  return updated;
}

export function deleteMusicPlaylist(playlistId: string): MusicPlaylist[] {
  const updated = getMusicPlaylists().filter((p) => p.id !== playlistId);
  saveMusicPlaylists(updated);
  return updated;
}

export function toggleTrackInPlaylist(playlistId: string, track: CatalogTrack): MusicPlaylist[] {
  const updated = getMusicPlaylists().map((p) => {
    if (p.id !== playlistId) return p;
    const exists = p.tracks.some((t) => t.id === track.id);
    return {
      ...p,
      tracks: exists ? p.tracks.filter((t) => t.id !== track.id) : [track, ...p.tracks],
      updatedAt: Date.now(),
    };
  });
  saveMusicPlaylists(updated);
  return updated;
}

export function getRecentPlayedTracks(): CatalogTrack[] {
  try {
    const raw = localStorage.getItem(RECENT_TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentPlayedTrack(track: CatalogTrack): CatalogTrack[] {
  const prev = getRecentPlayedTracks().filter((t) => t.id !== track.id);
  const next = [track, ...prev].slice(0, 24);
  try {
    localStorage.setItem(RECENT_TRACKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
