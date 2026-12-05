export interface SpotifyTokenBundle {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
}

export interface SpotifyLiveResult {
  connectedUser: {
    id: string;
    displayName: string;
    profileUrl?: string;
  };
  track: {
    title: string;
    artist: string;
    album: string;
    cover: string;
    elapsedSec: number;
    durationSec: number;
    previewUrl?: string;
    externalUrl?: string;
    active: boolean;
  } | null;
}

const TOKEN_STORAGE_KEY = 'synq_spotify_oauth_token';
const VERIFIER_STORAGE_KEY = 'synq_spotify_pkce_verifier';
const STATE_STORAGE_KEY = 'synq_spotify_oauth_state';

export function getSpotifyClientId(): string {
  return String(import.meta.env.VITE_SPOTIFY_CLIENT_ID || '').trim();
}

export function isSpotifyConfigured(): boolean {
  return getSpotifyClientId().length > 0;
}

export function getSpotifyRedirectUri(): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}/api/oauth/spotify/callback`;
}

export function getStoredSpotifyToken(): SpotifyTokenBundle | null {
  try {
    const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpotifyTokenBundle;
    if (!parsed?.accessToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function disconnectSpotifySession(): void {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(VERIFIER_STORAGE_KEY);
    sessionStorage.removeItem(STATE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function saveSpotifyToken(bundle: SpotifyTokenBundle): void {
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(bundle));
  } catch {
    // ignore
  }
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomCodeVerifier(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes).slice(0, length);
}

async function sha256Challenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

async function exchangeSpotifyCode(code: string, verifier: string): Promise<SpotifyTokenBundle> {
  const clientId = getSpotifyClientId();
  const redirectUri = getSpotifyRedirectUri();
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Falha na autenticação com o Spotify.');
  }

  const bundle: SpotifyTokenBundle = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  saveSpotifyToken(bundle);
  return bundle;
}

async function refreshSpotifyToken(current: SpotifyTokenBundle): Promise<SpotifyTokenBundle | null> {
  const clientId = getSpotifyClientId();
  if (!clientId || !current.refreshToken) return null;

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: current.refreshToken,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) return null;

  const next: SpotifyTokenBundle = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || current.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };
  saveSpotifyToken(next);
  return next;
}

async function getValidAccessToken(): Promise<string | null> {
  const current = getStoredSpotifyToken();
  if (!current) return null;
  if (Date.now() < current.expiresAt - 60_000) {
    return current.accessToken;
  }
  const refreshed = await refreshSpotifyToken(current);
  if (!refreshed) {
    disconnectSpotifySession();
    return null;
  }
  return refreshed.accessToken;
}

export async function connectSpotifyOAuth(): Promise<SpotifyLiveResult> {
  const clientId = getSpotifyClientId();
  if (!clientId) {
    throw new Error('VITE_SPOTIFY_CLIENT_ID não configurado no ambiente.');
  }

  const verifier = randomCodeVerifier(64);
  const challenge = await sha256Challenge(verifier);
  const state = randomCodeVerifier(24);

  sessionStorage.setItem(VERIFIER_STORAGE_KEY, verifier);
  sessionStorage.setItem(STATE_STORAGE_KEY, state);

  const authParams = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getSpotifyRedirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: 'user-read-currently-playing user-read-playback-state user-read-private',
    show_dialog: 'true',
  });

  const authUrl = `https://accounts.spotify.com/authorize?${authParams.toString()}`;
  if (!authUrl.startsWith('https://accounts.spotify.com/')) {
    throw new Error('URL de autorização do Spotify inválida.');
  }
  const popup = window.open(
    authUrl,
    'synq_spotify_oauth',
    'width=480,height=720,menubar=no,toolbar=no,location=yes,status=no'
  );

  if (!popup) {
    throw new Error('Permita popups no navegador para conectar sua conta Spotify.');
  }

  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(closeTimer);
      window.clearTimeout(timeoutTimer);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as {
        type?: string;
        code?: string;
        state?: string;
        error?: string;
      };
      if (!payload || payload.type !== 'SPOTIFY_OAUTH_CALLBACK') return;
      settled = true;
      cleanup();
      if (payload.error) {
        reject(new Error(`Spotify recusou a autorização: ${payload.error}`));
        return;
      }
      const expectedState = sessionStorage.getItem(STATE_STORAGE_KEY);
      if (!payload.code || !expectedState || payload.state !== expectedState) {
        reject(new Error('Falha de validação de segurança (state) no OAuth do Spotify.'));
        return;
      }
      resolve(payload.code);
    };

    window.addEventListener('message', onMessage);

    const closeTimer = window.setInterval(() => {
      if (popup.closed && !settled) {
        settled = true;
        cleanup();
        reject(new Error('Janela de autorização do Spotify fechada antes de concluir.'));
      }
    }, 500);

    const timeoutTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        try {
          popup.close();
        } catch {
          // ignore
        }
        reject(new Error('Tempo esgotado ao conectar com o Spotify.'));
      }
    }, 120_000);
  });

  const storedVerifier = sessionStorage.getItem(VERIFIER_STORAGE_KEY) || verifier;
  await exchangeSpotifyCode(code, storedVerifier);
  const live = await fetchSpotifyProfileAndPlaying();
  if (!live) {
    throw new Error('Não foi possível obter os dados do seu perfil Spotify.');
  }
  return live;
}

export async function fetchSpotifyProfileAndPlaying(): Promise<SpotifyLiveResult | null> {
  const token = await getValidAccessToken();
  if (!token) return null;

  const headers = { Authorization: `Bearer ${token}` };
  const [meRes, playerRes] = await Promise.all([
    fetch('https://api.spotify.com/v1/me', { headers }),
    fetch('https://api.spotify.com/v1/me/player/currently-playing', { headers }),
  ]);

  if (meRes.status === 401) {
    disconnectSpotifySession();
    return null;
  }
  if (!meRes.ok) return null;

  const meData = (await meRes.json()) as {
    id?: string;
    display_name?: string;
    external_urls?: { spotify?: string };
  };

  let track: SpotifyLiveResult['track'] = null;
  if (playerRes.status === 200) {
    const playerData = (await playerRes.json().catch(() => null)) as {
      is_playing?: boolean;
      progress_ms?: number;
      item?: {
        name?: string;
        duration_ms?: number;
        preview_url?: string | null;
        external_urls?: { spotify?: string };
        artists?: Array<{ name?: string }>;
        album?: {
          name?: string;
          images?: Array<{ url?: string }>;
        };
      };
    } | null;

    if (playerData?.item?.name) {
      const durationSec = Math.max(1, Math.round((playerData.item.duration_ms || 0) / 1000));
      const elapsedSec = Math.min(
        durationSec,
        Math.max(0, Math.round((playerData.progress_ms || 0) / 1000))
      );
      track = {
        title: playerData.item.name,
        artist: (playerData.item.artists || [])
          .map((a) => a.name)
          .filter(Boolean)
          .join(', '),
        album: playerData.item.album?.name || '',
        cover: playerData.item.album?.images?.[0]?.url || '',
        elapsedSec,
        durationSec,
        previewUrl: playerData.item.preview_url || undefined,
        externalUrl: playerData.item.external_urls?.spotify,
        active: Boolean(playerData.is_playing),
      };
    }
  }

  return {
    connectedUser: {
      id: meData.id || '',
      displayName: meData.display_name || meData.id || 'Spotify',
      profileUrl: meData.external_urls?.spotify,
    },
    track,
  };
}
