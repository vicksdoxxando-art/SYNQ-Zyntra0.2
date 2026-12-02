import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fetchLiveMarkets, runCryptoGeminiAnalysis } from './_cryptoEngine';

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

function sendJson(res: ServerlessRes, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function sendHtml(res: ServerlessRes, statusCode: number, html: string): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}

async function readJsonBody(req: ServerlessReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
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
  const isGhost = Boolean(sbUser.is_anonymous && !cleanEmail);
  const metaHandle = String(profileRow?.username || sbUser.user_metadata?.username || '').trim();
  const handle = metaHandle
    ? normalizeHandle(metaHandle)
    : isGhost
      ? `@ghost_${sbUser.id.slice(0, 6)}`
      : normalizeHandle(cleanEmail.split('@')[0] || 'user');
  const name =
    String(profileRow?.display_name || sbUser.user_metadata?.display_name || '').trim() ||
    (founder ? 'Fundador SYNQ' : isGhost ? `Fantasma ${sbUser.id.slice(0, 6).toUpperCase()}` : handle.slice(1));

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
        emoji: isGhost ? '👻' : '🌑',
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
    isGhost,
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

function formatCompactUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '$0';
  if (n >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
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

async function fetchSupabaseProfile(userId: string, accessToken?: string) {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?select=*&id=eq.${encodeURIComponent(userId)}&limit=1`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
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
  const urlObj = new URL(req.url || '/', 'https://vercel.local');
  const pathname = urlObj.pathname.replace(/\/+$/, '') || '/';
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
        window.opener.postMessage(${payloadJson}, '*');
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

  if (pathname === '/api/crypto/ai-analyze' && method === 'POST') {
    const body = await readJsonBody(req);
    const result = await runCryptoGeminiAnalysis(body as {
      action?: string;
      category?: string;
      asset?: never;
      assets?: never;
    });
    if (result.error) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, 200, result.data);
    return;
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
    const profileRow = await fetchSupabaseProfile(sbUser.id, accessToken);
    const user = buildUserFromSupabase(sbUser, profileRow);
    sendJson(res, 200, { user, token: accessToken });
    return;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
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
    try {
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      if (sbRes.ok) {
        const sbData = (await sbRes.json()) as {
          access_token?: string;
          refresh_token?: string;
          user?: { id: string; is_anonymous?: boolean };
        };
        if (sbData.user && sbData.access_token) {
          sendJson(res, 200, {
            user: buildUserFromSupabase({ ...sbData.user, is_anonymous: true }),
            token: sbData.access_token,
            refreshToken: sbData.refresh_token || '',
          });
          return;
        }
      }
    } catch {
      // Fallback below
    }

    const code = crypto.randomBytes(3).toString('hex');
    const id = `ghost-${crypto.randomUUID().slice(0, 10)}`;
    sendJson(res, 200, {
      user: buildUserFromSupabase({
        id,
        is_anonymous: true,
        user_metadata: { username: `@ghost_${code}`, display_name: `Fantasma ${code.toUpperCase()}` },
      }),
      token: '',
    });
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
          .filter((row) => row.is_founder || (!row.suspended && !row.banned))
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
    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      sendJson(res, 401, { error: 'Sessão inválida.' });
      return;
    }
    const sbUser = await fetchSupabaseUser(token);
    if (!sbUser || (sbUser.email || '').trim().toLowerCase() !== FOUNDER_EMAIL) {
      sendJson(res, 403, { error: 'Acesso restrito ao Fundador.' });
      return;
    }

    const body = await readJsonBody(req);
    const action = String(body.action || '');
    const payload = (body.payload && typeof body.payload === 'object'
      ? body.payload
      : {}) as Record<string, unknown>;
    const serviceKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      '';
    const targetId = payload.targetUserId ? String(payload.targetUserId) : '';
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetId);

    if (serviceKey && isUuid) {
      let patchBody: Record<string, unknown> | null = null;
      if (action === 'set_badge') {
        const rawTier = String(payload.tier || 'none');
        const safeTier =
          rawTier === 'blue' || rawTier === 'monochrome' || rawTier === 'gold'
            ? rawTier
            : rawTier === 'platinum'
              ? 'gold'
              : 'none';
        patchBody = { badge_tier: safeTier, is_verified: safeTier !== 'none' };
      } else if (action === 'set_role') {
        patchBody = { role: payload.role === 'moderator' ? 'moderator' : 'user' };
      } else if (action === 'suspend_user') {
        const suspended = Boolean(payload.suspended);
        patchBody = {
          suspended,
          banned: false,
          suspended_reason: suspended
            ? String(payload.reason || 'Conta suspensa pela administração.')
            : null,
        };
      } else if (action === 'ban_user') {
        patchBody = {
          suspended: true,
          banned: true,
          suspended_reason: String(payload.reason || 'Conta banida permanentemente pelo Fundador.'),
        };
      } else if (action === 'warn_user') {
        patchBody = {
          warning_message: String(payload.reason || 'Aviso oficial da administração SYNQ.'),
          warning_at: new Date().toISOString(),
        };
      }

      if (patchBody) {
        try {
          const patchRes = await fetch(
            `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(targetId)}&is_founder=eq.false`,
            {
              method: 'PATCH',
              headers: {
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
                'Content-Type': 'application/json',
                Prefer: 'return=representation',
              },
              body: JSON.stringify(patchBody),
            }
          );
          if (patchRes.ok) {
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
}
