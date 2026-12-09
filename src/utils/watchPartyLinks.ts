const CONTROL_OR_BIDI_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\uFEFF]/g;

const FORBIDDEN_URL_TOKENS_RE =
  /(?:^|\s)(?:javascript|vbscript|data|file|about)\s*:|[<>`]|<\s*script\b/i;

const PRIVATE_OR_LOCAL_HOST_RE =
  /^(?:localhost|.*\.localhost|0\.0\.0\.0|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|\[::1\]|::1|\[::\]|::|\[::ffff:[^\]]*\]|\[fe80:[^\]]*\]|\[f[cd][0-9a-f:]*\]|.*\.local|.*\.internal)$/i;

const REGISTERED_LOCAL_BLOBS = new Set<string>();

export function registerLocalWatchPartyBlob(blobUrl: string): void {
  if (blobUrl.startsWith('blob:')) {
    REGISTERED_LOCAL_BLOBS.add(blobUrl);
  }
}

export type WatchPartyMediaKind = 'youtube' | 'hls' | 'video' | 'embed';

export interface ResolvedWatchPartyMedia {
  ok: true;
  originalUrl: string;
  playbackUrl: string;
  externalUrl: string;
  kind: WatchPartyMediaKind;
  providerLabel: string;
  youtubeId?: string;
  isLocalBlob?: boolean;
  mixedContentHttp?: boolean;
}

export interface RejectedWatchPartyMedia {
  ok: false;
  reason: string;
}

export type WatchPartyMediaResolution = ResolvedWatchPartyMedia | RejectedWatchPartyMedia;

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    let candidate: string | null = null;

    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      candidate = parsed.pathname.replace(/^\/+/, '').split('/')[0] || null;
    } else if (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com')
    ) {
      if (parsed.pathname.startsWith('/shorts/')) {
        candidate = parsed.pathname.split('/')[2] || null;
      } else if (parsed.pathname.startsWith('/live/')) {
        candidate = parsed.pathname.split('/')[2] || null;
      } else if (parsed.pathname.startsWith('/embed/')) {
        candidate = parsed.pathname.split('/')[2] || null;
      } else {
        candidate = parsed.searchParams.get('v');
      }
    }

    return candidate && YOUTUBE_ID_RE.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function tryPlatformEmbedTransform(
  parsed: URL
): { playbackUrl: string; kind: WatchPartyMediaKind; providerLabel: string } | null {
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname;

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = path.match(/\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,12})(?:$|\/|\?)/);
    if (m?.[1]) {
      return {
        playbackUrl: `https://player.vimeo.com/video/${m[1]}`,
        kind: 'embed',
        providerLabel: 'Vimeo',
      };
    }
  }

  // Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const idMatch =
      host === 'dai.ly'
        ? path.match(/^\/([a-zA-Z0-9]+)(?:$|\/)/)
        : path.match(/\/(?:embed\/)?video\/([a-zA-Z0-9]+)/);
    if (idMatch?.[1]) {
      return {
        playbackUrl: `https://www.dailymotion.com/embed/video/${encodeURIComponent(idMatch[1])}`,
        kind: 'embed',
        providerLabel: 'Dailymotion',
      };
    }
  }

  // Google Drive (/file/d/{id}/view, /open?id={id}, /uc?id={id})
  if (host === 'drive.google.com' || host === 'docs.google.com') {
    const fileMatch = path.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    const queryId = parsed.searchParams.get('id');
    const fileId = fileMatch?.[1] || (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId) ? queryId : null);
    if (fileId) {
      return {
        playbackUrl: `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`,
        kind: 'embed',
        providerLabel: 'Google Drive',
      };
    }
  }

  // Dropbox direct raw stream
  if (host === 'dropbox.com' || host.endsWith('.dropbox.com')) {
    const rawUrl = new URL(parsed.toString());
    rawUrl.searchParams.delete('dl');
    rawUrl.searchParams.set('raw', '1');
    return {
      playbackUrl: rawUrl.toString(),
      kind: 'video',
      providerLabel: 'Dropbox',
    };
  }

  // Twitch
  if (host === 'twitch.tv' || host === 'm.twitch.tv' || host === 'clips.twitch.tv') {
    const parent =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : '';
    if (parent && !PRIVATE_OR_LOCAL_HOST_RE.test(parent)) {
      if (host === 'clips.twitch.tv') {
        const slug = path.replace(/^\/+/, '').split('/')[0];
        if (slug && /^[A-Za-z0-9_-]+$/.test(slug)) {
          return {
            playbackUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(slug)}&parent=${encodeURIComponent(parent)}`,
            kind: 'embed',
            providerLabel: 'Twitch Clip',
          };
        }
      }
      const vodMatch = path.match(/^\/videos\/(\d+)/);
      if (vodMatch?.[1]) {
        return {
          playbackUrl: `https://player.twitch.tv/?video=${encodeURIComponent(vodMatch[1])}&parent=${encodeURIComponent(parent)}`,
          kind: 'embed',
          providerLabel: 'Twitch VOD',
        };
      }
      const chan = path.replace(/^\/+/, '').split('/')[0];
      if (chan && /^[A-Za-z0-9_]{2,32}$/.test(chan) && chan !== 'directory') {
        return {
          playbackUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(chan)}&parent=${encodeURIComponent(parent)}`,
          kind: 'embed',
          providerLabel: 'Twitch Live',
        };
      }
    }
  }

  // Kick
  if (host === 'kick.com') {
    const chan = path.replace(/^\/+/, '').split('/')[0];
    if (chan && /^[A-Za-z0-9_-]{2,40}$/.test(chan)) {
      return {
        playbackUrl: `https://player.kick.com/${encodeURIComponent(chan)}`,
        kind: 'embed',
        providerLabel: 'Kick',
      };
    }
  }

  // Streamable
  if (host === 'streamable.com') {
    const code = path.replace(/^\/(?:e\/)?/, '').split('/')[0];
    if (code && /^[A-Za-z0-9_-]{3,20}$/.test(code)) {
      return {
        playbackUrl: `https://streamable.com/e/${encodeURIComponent(code)}`,
        kind: 'embed',
        providerLabel: 'Streamable',
      };
    }
  }

  // OK.ru
  if (host === 'ok.ru') {
    const m = path.match(/\/video(?:embed)?\/(\d{5,})/);
    if (m?.[1]) {
      return {
        playbackUrl: `https://ok.ru/videoembed/${m[1]}`,
        kind: 'embed',
        providerLabel: 'OK.ru',
      };
    }
  }

  // TikTok
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const m = path.match(/\/video\/(\d{8,})/);
    if (m?.[1]) {
      return {
        playbackUrl: `https://www.tiktok.com/embed/v2/${m[1]}`,
        kind: 'embed',
        providerLabel: 'TikTok',
      };
    }
  }

  // Bilibili
  if (host === 'bilibili.com') {
    const m = path.match(/\/video\/(BV[A-Za-z0-9]+)/);
    if (m?.[1]) {
      return {
        playbackUrl: `https://player.bilibili.com/player.html?bvid=${encodeURIComponent(m[1])}&high_quality=1`,
        kind: 'embed',
        providerLabel: 'Bilibili',
      };
    }
  }

  return null;
}

export function resolveWatchPartyMediaUrl(rawInput: string): WatchPartyMediaResolution {
  const cleaned = String(rawInput || '').replace(CONTROL_OR_BIDI_RE, '').trim();
  if (!cleaned) {
    return { ok: false, reason: 'Cole um link de vídeo ou site para carregar.' };
  }
  if (cleaned.length > 8192) {
    return { ok: false, reason: 'O link excede o tamanho máximo permitido.' };
  }

  // Allow ONLY locally created object blobs from the user's own file input
  if (cleaned.startsWith('blob:')) {
    if (!REGISTERED_LOCAL_BLOBS.has(cleaned)) {
      return {
        ok: false,
        reason: 'Links blob: externos não são permitidos por segurança.',
      };
    }
    return {
      ok: true,
      originalUrl: cleaned,
      playbackUrl: cleaned,
      externalUrl: cleaned,
      kind: 'video',
      providerLabel: 'Arquivo Local',
      isLocalBlob: true,
    };
  }

  if (/[\r\n\t]/.test(cleaned) || FORBIDDEN_URL_TOKENS_RE.test(cleaned)) {
    return {
      ok: false,
      reason: 'Link bloqueado pela proteção anti-script (esquema ou código inseguro).',
    };
  }

  // Normalize missing scheme or stremio-like copy-paste
  let candidate = cleaned;
  if (/^\/\//.test(candidate)) {
    candidate = `https:${candidate}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  if (/\s/.test(candidate)) {
    candidate = candidate.replace(/ /g, '%20');
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: 'URL inválida. Verifique o endereço e tente novamente.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      reason: 'Apenas links web seguros (HTTPS/HTTP) são permitidos.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: 'Links com credenciais embutidas (usuário/senha) são bloqueados por segurança.',
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || !hostname.includes('.') || PRIVATE_OR_LOCAL_HOST_RE.test(hostname)) {
    return {
      ok: false,
      reason: 'Links locais ou de rede interna são bloqueados por segurança.',
    };
  }

  if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
    return {
      ok: false,
      reason: 'Não é permitido embutir o próprio aplicativo dentro da sala.',
    };
  }

  const decodedPath = (() => {
    try {
      return decodeURIComponent(parsed.href);
    } catch {
      return parsed.href;
    }
  })();
  if (FORBIDDEN_URL_TOKENS_RE.test(decodedPath)) {
    return {
      ok: false,
      reason: 'Link bloqueado pela proteção anti-script.',
    };
  }

  const mixedContentHttp =
    parsed.protocol === 'http:' &&
    typeof window !== 'undefined' &&
    window.location?.protocol === 'https:';

  const normalizedHref = parsed.toString();

  // 1. YouTube
  const ytId = extractYouTubeVideoId(normalizedHref);
  if (ytId) {
    return {
      ok: true,
      originalUrl: normalizedHref,
      playbackUrl: normalizedHref,
      externalUrl: normalizedHref,
      kind: 'youtube',
      providerLabel: 'YouTube',
      youtubeId: ytId,
      mixedContentHttp: false,
    };
  }

  // 2. Known video & cloud platforms
  const platformMatch = tryPlatformEmbedTransform(parsed);
  if (platformMatch) {
    return {
      ok: true,
      originalUrl: normalizedHref,
      playbackUrl: platformMatch.playbackUrl,
      externalUrl: normalizedHref,
      kind: platformMatch.kind,
      providerLabel: platformMatch.providerLabel,
      mixedContentHttp,
    };
  }

  // 3. HLS Streams (.m3u8)
  if (
    /\.m3u8(?:$|\?)|[/?&]format=m3u8\b|\/hls(?:\/|\?|$)/i.test(normalizedHref)
  ) {
    return {
      ok: true,
      originalUrl: normalizedHref,
      playbackUrl: normalizedHref,
      externalUrl: normalizedHref,
      kind: 'hls',
      providerLabel: 'Stream HLS',
      mixedContentHttp,
    };
  }

  // 4. Direct video formats
  if (
    /\.(?:mp4|webm|mov|m4v|ogv|ogg|mkv)(?:$|\?)/i.test(parsed.pathname) ||
    /(?:videoplayback|mime=video)/i.test(parsed.search)
  ) {
    return {
      ok: true,
      originalUrl: normalizedHref,
      playbackUrl: normalizedHref,
      externalUrl: normalizedHref,
      kind: 'video',
      providerLabel: 'Vídeo Direto',
      mixedContentHttp,
    };
  }

  // 5. Generic URL heuristic: try <video> first for obvious CDN/storage/media endpoints,
  //    or sandboxed <iframe> embed for general web player/watch links (both support 1-click fallback/toggle)
  const looksLikeCdnStream =
    /(?:^|\.)(?:cdn|stream|media|video|vod|r2\.dev|cloudfront\.net|b-cdn\.net|storage\.googleapis\.com)\b/i.test(
      hostname
    ) || /\/(?:stream|storage\/v1\/object|download|raw|files)\//i.test(parsed.pathname);

  return {
    ok: true,
    originalUrl: normalizedHref,
    playbackUrl: normalizedHref,
    externalUrl: normalizedHref,
    kind: looksLikeCdnStream ? 'video' : 'embed',
    providerLabel: looksLikeCdnStream ? 'Stream Externo' : 'Link Web (Sandbox)',
    mixedContentHttp,
  };
}
