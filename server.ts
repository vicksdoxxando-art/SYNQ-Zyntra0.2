import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { fetchLiveMarkets, runCryptoGeminiAnalysis } from './server/api-handler.ts';
import {
  advanceCinemaRoundInState,
  applyVoteToCinemaState,
  buildEmptyCinemaState,
  buildWatchPartySyncFromScreening,
  fetchCinemaCatalog,
  healCinemaStateIfNeeded,
  nominateCandidateToCinemaState,
  resolveCinemaTrailerLive,
  runAutonomousCinemaCuration,
  tickCinemaStateSync,
  type CinemaCandidate,
  type CinemaCategory,
  type CinemaState,
} from './server/cinema-engine.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const FOUNDER_EMAIL = 'vandalizmu@gmail.com';
const OFFICIAL_CHANNEL_ID = 'synq-official';
const OFFICIAL_HANDLE = '@synq.official';
const APP_LOGO = '/assets/aistudio/Logotipo_SYNQ_Orbital_em_Preto_e_Branco_4c90b386.png';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'synq-cloud.json');
const SESSION_COOKIE_NAME = 'synq_sid';
const SUPABASE_URL = (
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://unmcugkjizjqehoyikgp.supabase.co'
)
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const SUPABASE_PUBLISHABLE_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'sb_publishable_EvVibfavrLvP5b8ND8o6Iw_G3d4E4ki';

interface ServerAccountRecord {
  id: string;
  name: string;
  handle: string;
  email: string;
  passwordHash?: string;
  avatar?: string;
  banner?: string;
  bio: string;
  statusBubble: { emoji: string; text: string; music?: unknown };
  link: string;
  bioSong?: unknown;
  spotifyActivity: unknown;
  connections: unknown[];
  badges: unknown[];
  followersList: string[];
  followingList: string[];
  role: 'owner' | 'moderator' | 'user';
  badgeTier: 'none' | 'blue' | 'monochrome' | 'gold' | 'platinum';
  verified?: boolean;
  isFounder?: boolean;
  isOfficial?: boolean;
  authorizedUserIds?: string[];
  isGhost?: boolean;
  suspended?: boolean;
  banned?: boolean;
  suspendedReason?: string;
  warningMessage?: string;
  warningAt?: number;
  lastSessionIp?: string;
  settings?: Record<string, unknown>;
  createdAt: number;
}

interface CloudDbState {
  brandName: string;
  accounts: ServerAccountRecord[];
  posts: Array<Record<string, unknown>>;
  stories: Array<Record<string, unknown>>;
  highlights: Array<Record<string, unknown>>;
  chats: Array<Record<string, unknown>>;
  chatNotes: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  requests: Array<Record<string, unknown>>;
  officialAnnouncements: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  sentinelaAlerts: Array<Record<string, unknown>>;
  watchParties: Record<string, Record<string, unknown>>;
  cinemaState?: CinemaState;
  sessions: Record<string, { userId: string; expiresAt: number }>;
}

const OFFICIAL_PRESETS = [
  {
    id: OFFICIAL_CHANNEL_ID,
    name: 'SYNQ Official',
    handle: OFFICIAL_HANDLE,
    bio: 'Canal oficial principal e anúncios da plataforma SYNQ.',
  },
  {
    id: 'synq-cinema',
    name: 'SYNQ Cinema',
    handle: '@synq.cinema',
    bio: 'Estreias Watch Party, trailers e transmissões ao vivo SYNQ.',
  },
  {
    id: 'synq-suporte',
    name: 'SYNQ Suporte',
    handle: '@synq.suporte',
    bio: 'Atendimento oficial, verificação e segurança SYNQ.',
  },
];

const DEFAULT_CONNECTIONS = [
  { platform: 'spotify', connected: false, username: '', showOnProfile: true },
  { platform: 'steam', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'playstation', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'xbox', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'riot', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
  { platform: 'roblox', connected: false, username: '', showOnProfile: true, currentGame: '', playingNow: false },
];

const OWNER_BADGE_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#1A1A20" stroke="#00D18F" stroke-width="1.8"/><path d="M8.5 12.2l2.3 2.3 4.8-5.1" stroke="#00D18F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
)}`;

function isFounderEmail(email: string | undefined | null): boolean {
  return (email || '').trim().toLowerCase() === FOUNDER_EMAIL;
}

function isOfficialId(id: string | undefined | null): boolean {
  if (!id) return false;
  return OFFICIAL_PRESETS.some((p) => p.id === id) || id.startsWith('synq-official-');
}

function normalizeHandle(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9._]/g, '');
  return `@${cleaned || 'user'}`;
}

const EMPTY_SPOTIFY_ACTIVITY = {
  title: '',
  artist: '',
  album: '',
  cover: '',
  elapsedSec: 0,
  durationSec: 0,
  active: false,
};

function enforceAccountInvariant(acc: ServerAccountRecord): ServerAccountRecord {
  const founder = isFounderEmail(acc.email);
  const official = Boolean(acc.isOfficial && isOfficialId(acc.id));
  let badgeTier = acc.badgeTier || 'none';
  if (founder || official) {
    badgeTier = 'platinum';
  } else if (badgeTier === 'platinum') {
    badgeTier = 'gold';
  }
  const rawSpot = acc.spotifyActivity as Record<string, unknown> | undefined;
  const isLegacyStarboy =
    rawSpot &&
    rawSpot.title === 'Starboy' &&
    rawSpot.active === false &&
    String(rawSpot.cover || '').includes('album_starboy');
  const cleanBanner =
    acc.banner && acc.banner.includes('profile_banner_1795971282719') ? '' : acc.banner;
  return {
    ...acc,
    email: founder ? FOUNDER_EMAIL : (acc.email || '').trim().toLowerCase(),
    avatar: official && (!acc.avatar || acc.avatar.includes('album_starboy')) ? APP_LOGO : acc.avatar,
    banner: cleanBanner,
    spotifyActivity: !rawSpot || isLegacyStarboy ? EMPTY_SPOTIFY_ACTIVITY : rawSpot,
    role: founder || official ? 'owner' : acc.role === 'moderator' ? 'moderator' : 'user',
    badgeTier,
    verified: founder || official ? true : badgeTier !== 'none',
    isFounder: founder,
    isOfficial: official,
    isGhost: false,
    suspended: founder || official ? false : Boolean(acc.suspended),
    banned: founder || official ? false : Boolean(acc.banned),
    suspendedReason: founder || official ? undefined : acc.suspendedReason,
    warningMessage: founder || official ? undefined : acc.warningMessage,
    warningAt: founder || official ? undefined : acc.warningAt,
    followersList: Array.isArray(acc.followersList) ? acc.followersList : [],
    followingList: Array.isArray(acc.followingList) ? acc.followingList : [],
    connections: Array.isArray(acc.connections) ? acc.connections : DEFAULT_CONNECTIONS,
    badges: Array.isArray(acc.badges) ? acc.badges : [],
    authorizedUserIds: official ? (Array.isArray(acc.authorizedUserIds) ? acc.authorizedUserIds : []) : undefined,
  };
}

function buildOfficialAccount(preset: { id: string; name: string; handle: string; bio: string }): ServerAccountRecord {
  return enforceAccountInvariant({
    id: preset.id,
    name: preset.name,
    handle: preset.handle,
    email: '',
    avatar: APP_LOGO,
    banner: '',
    bio: preset.bio,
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
  });
}

function createInitialDb(): CloudDbState {
  const officials = OFFICIAL_PRESETS.map(buildOfficialAccount);
  return {
    brandName: 'SYNQ',
    accounts: officials,
    posts: [],
    stories: [],
    highlights: [],
    chats: [
      {
        id: 'thread-official',
        isOfficial: true,
        isGroup: true,
        ownerId: OFFICIAL_CHANNEL_ID,
        participantIds: [OFFICIAL_CHANNEL_ID],
        peerId: OFFICIAL_CHANNEL_ID,
        peerName: 'SYNQ Official',
        peerHandle: OFFICIAL_HANDLE,
        peerAvatar: APP_LOGO,
        statusText: 'Canal Oficial Fixado',
        unread: 0,
        messages: [],
      },
    ],
    chatNotes: [],
    reports: [],
    requests: [],
    officialAnnouncements: [],
    notifications: [],
    sentinelaAlerts: [],
    watchParties: {},
    sessions: {},
  };
}

function loadDb(): CloudDbState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const fresh = createInitialDb();
      fs.writeFileSync(DB_FILE, JSON.stringify(fresh, null, 2), 'utf8');
      return fresh;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CloudDbState>;
    const base = createInitialDb();
    const rawAccounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    const isGhostServerAccount = (acc: Partial<ServerAccountRecord>): boolean => {
      if (!acc || acc.isOfficial || isOfficialId(acc.id || '') || isFounderEmail(acc.email)) return false;
      const cleanEmail = String(acc.email || '').trim().toLowerCase();
      const cleanHandle = String(acc.handle || '').trim().toLowerCase();
      const cleanName = String(acc.name || '').trim();
      if (acc.isGhost) return true;
      if (typeof acc.id === 'string' && acc.id.startsWith('ghost-')) return true;
      if (cleanHandle.startsWith('@ghost_')) return true;
      if (!cleanEmail.includes('@') && /^fantasma\s/i.test(cleanName)) return true;
      return false;
    };
    const ghostIds = new Set(rawAccounts.filter(isGhostServerAccount).map((a) => String(a.id)));
    const accounts = rawAccounts.filter((a) => !ghostIds.has(String(a.id)));
    for (const preset of OFFICIAL_PRESETS) {
      if (!accounts.some((a) => a.id === preset.id)) {
        accounts.push(buildOfficialAccount(preset));
      }
    }
    const cleanSessions: Record<string, { userId: string; expiresAt: number }> = {};
    for (const [tok, sess] of Object.entries(parsed.sessions || {})) {
      if (sess && typeof sess === 'object' && !ghostIds.has(String(sess.userId || ''))) {
        cleanSessions[tok] = {
          userId: String(sess.userId),
          expiresAt: Number(sess.expiresAt || Date.now() + 7 * 24 * 60 * 60 * 1000),
        };
      }
    }
    const scrubbed: CloudDbState = {
      ...base,
      ...parsed,
      accounts: accounts.map((a) => ({
        ...enforceAccountInvariant(a),
        followersList: Array.isArray(a.followersList)
          ? a.followersList.filter((id) => !ghostIds.has(id))
          : [],
        followingList: Array.isArray(a.followingList)
          ? a.followingList.filter((id) => !ghostIds.has(id))
          : [],
      })),
      posts: Array.isArray(parsed.posts)
        ? parsed.posts
            .filter((p) => !ghostIds.has(String(p.authorId || '')))
            .map((p) => ({
              ...p,
              comments: Array.isArray(p.comments)
                ? (p.comments as Array<Record<string, unknown>>).filter(
                    (c) => !ghostIds.has(String(c.authorId || ''))
                  )
                : [],
            }))
        : [],
      stories: Array.isArray(parsed.stories)
        ? parsed.stories.filter((s) => !ghostIds.has(String(s.authorId || '')))
        : [],
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.filter((h) => !ghostIds.has(String(h.ownerId || '')))
        : [],
      chats: Array.isArray(parsed.chats)
        ? parsed.chats.filter((c) => {
            const chat = c as Record<string, unknown>;
            if (chat.isOfficial) return true;
            const peerId = String(chat.peerId || '');
            const participants = Array.isArray(chat.participantIds) ? (chat.participantIds as string[]) : [];
            if (!chat.isGroup && (ghostIds.has(peerId) || participants.some((id) => ghostIds.has(id)))) {
              return false;
            }
            return true;
          })
        : base.chats,
      chatNotes: Array.isArray(parsed.chatNotes)
        ? parsed.chatNotes.filter((n) => !ghostIds.has(String(n.userId || '')))
        : [],
      notifications: Array.isArray(parsed.notifications)
        ? parsed.notifications.filter(
            (n) =>
              !ghostIds.has(String(n.actorId || '')) &&
              !ghostIds.has(String(n.recipientId || ''))
          )
        : [],
      sessions: cleanSessions,
      watchParties: parsed.watchParties || {},
    };
    if (ghostIds.size > 0) {
      try {
        const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
        fs.writeFileSync(tmpFile, JSON.stringify(scrubbed, null, 2), 'utf8');
        fs.renameSync(tmpFile, DB_FILE);
      } catch {
        // ignore write failure on read-only mount
      }
    }
    return scrubbed;
  } catch {
    return createInitialDb();
  }
}

let db: CloudDbState = loadDb();

function persistDb(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, hexKey] = storedHash.split(':');
  if (!salt || !hexKey) return false;
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  const storedBuf = Buffer.from(hexKey, 'hex');
  if (storedBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(storedBuf, derived);
}

function sanitizeAccountForClient(
  acc: ServerAccountRecord,
  options?: { includePrivate?: boolean }
) {
  const safe = enforceAccountInvariant(acc);
  const { passwordHash, lastSessionIp, settings, email, ...publicFields } = safe;
  if (options?.includePrivate) {
    return {
      ...publicFields,
      email,
      settings,
      lastSessionIp: lastSessionIp ? 'Sessão Atual' : undefined,
      hasPassword: Boolean(passwordHash),
    };
  }
  return {
    ...publicFields,
    email: '',
    settings: {
      privateAccount: Boolean((settings as Record<string, unknown> | undefined)?.privateAccount),
    },
    hasPassword: Boolean(passwordHash),
  };
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const map: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  // Prune expired sessions
  for (const [k, s] of Object.entries(db.sessions)) {
    if (s.expiresAt < now) delete db.sessions[k];
  }
  db.sessions[token] = {
    userId,
    expiresAt: now + 30 * 24 * 60 * 60 * 1000,
  };
  persistDb();
  return token;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    String(req.headers.origin || '').startsWith('https://');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    String(req.headers.origin || '').startsWith('https://');
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function getRequestAuth(req: Request): { user: ServerAccountRecord | null; token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const sess = db.sessions[token];
    if (sess && sess.expiresAt > Date.now()) {
      const user = db.accounts.find((a) => a.id === sess.userId) ?? null;
      return { user, token, viaCookie: false };
    }
  }
  const cookies = parseCookies(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const sess = db.sessions[cookieToken];
    if (sess && sess.expiresAt > Date.now()) {
      const user = db.accounts.find((a) => a.id === sess.userId) ?? null;
      return { user, token: cookieToken, viaCookie: true };
    }
  }
  return { user: null, token: null, viaCookie: false };
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const { user, viaCookie } = getRequestAuth(req);
  if (!user) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }
  if (viaCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin || '';
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const originMatches = origin && host && origin.includes(String(host));
    if (requestedWith !== 'SYNQ-App' && !originMatches) {
      res.status(403).json({ error: 'Origem não autorizada.' });
      return;
    }
  }
  (req as Request & { authUser?: ServerAccountRecord }).authUser = user;
  next();
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function isFounderOrOfficialCaller(caller: ServerAccountRecord, accounts: ServerAccountRecord[]): boolean {
  if (isFounderEmail(caller.email)) return true;
  if (caller.isOfficial) {
    return accounts.some((a) => isFounderEmail(a.email));
  }
  return false;
}

function isModeratorOrFounderCaller(caller: ServerAccountRecord, accounts: ServerAccountRecord[]): boolean {
  if (isFounderOrOfficialCaller(caller, accounts)) return true;
  return caller.role === 'moderator' && !caller.suspended && !caller.banned;
}

const wss = new WebSocketServer({ noServer: true });

function broadcastWs(payload: Record<string, unknown>) {
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      brand: db.brandName,
      profiles: db.accounts.length,
      runtime: 'express',
      realtimeWs: true,
    });
  });

  // Spotify PKCE OAuth Popup Callback
  const handleSpotifyOAuthCallback = (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const error = typeof req.query.error === 'string' ? req.query.error : '';
    const payloadJson = JSON.stringify({
      type: 'SPOTIFY_OAUTH_CALLBACK',
      code,
      state,
      error,
    }).replace(/</g, '\\u003c');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html>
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
</html>`);
  };
  app.get('/api/oauth/spotify/callback', handleSpotifyOAuthCallback);
  app.get('/api/oauth/spotify/callback/', handleSpotifyOAuthCallback);

  // Live Crypto Markets (CoinGecko + CoinCap + DexScreener memecoins & real-time search)
  app.get('/api/crypto/markets', async (req, res) => {
    const mode = typeof req.query.mode === 'string' ? req.query.mode : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    try {
      const payload = await fetchLiveMarkets({ mode, q });
      res.json(payload);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Serviço de cotações indisponível no momento.';
      res.status(503).json({ error: msg, assets: [] });
    }
  });

  // Server-side Gemini AI Crypto Filter & Probabilities
  app.post('/api/crypto/ai-analyze', async (req, res) => {
    const result = await runCryptoGeminiAnalysis((req.body || {}) as {
      action?: string;
      category?: string;
      asset?: never;
      assets?: never;
    });
    if (result.error) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json(result.data);
  });

  // Autonomous FREE Gemini AI Cinema (Posters, Live Trailers, Timed Voting & Auto-Screening)
  const syncCinemaScreeningToWatchParty = (state: CinemaState) => {
    const wpSync = buildWatchPartySyncFromScreening(state.nowScreening);
    if (!wpSync) return;
    const prevRoom = db.watchParties[wpSync.roomId] || {};
    const nextRoom = {
      ...prevRoom,
      roomId: wpSync.roomId,
      title: wpSync.title,
      videoUrl: wpSync.videoUrl,
      playing: true,
      currentTime: 0,
      roomShutdown: false,
      updatedAt: Date.now(),
    };
    db.watchParties[wpSync.roomId] = nextRoom;
    broadcastWs({ type: 'watch_party_update', roomId: wpSync.roomId, state: nextRoom });
  };

  app.get('/api/cinema/state', async (_req, res) => {
    let state = db.cinemaState || buildEmptyCinemaState();
    const ticked = tickCinemaStateSync(state);
    state = ticked.state;
    if (ticked.advanced) {
      db.cinemaState = state;
      syncCinemaScreeningToWatchParty(state);
      persistDb();
      broadcastWs({ type: 'cinema_update', cinema: state });
    }
    if (state.candidates.length === 0) {
      const curated = await runAutonomousCinemaCuration(state, false);
      if (curated.state) {
        db.cinemaState = curated.state;
        syncCinemaScreeningToWatchParty(curated.state);
        persistDb();
        broadcastWs({ type: 'cinema_update', cinema: curated.state });
        res.json({ state: curated.state });
        return;
      }
      res.status(curated.status || 503).json({
        error: curated.error || 'Não foi possível iniciar a programação Cinema IA.',
        state,
      });
      return;
    }
    const healed = await healCinemaStateIfNeeded(state);
    state = healed.state;
    if (healed.changed) {
      db.cinemaState = state;
      syncCinemaScreeningToWatchParty(state);
      persistDb();
      broadcastWs({ type: 'cinema_update', cinema: state });
    }
    db.cinemaState = state;
    res.json({ state });
  });

  app.post('/api/cinema/curate', async (_req, res) => {
    const baseState = db.cinemaState || buildEmptyCinemaState();
    const curated = await runAutonomousCinemaCuration(baseState, true);
    if (curated.error || !curated.state) {
      res.status(curated.status || 503).json({
        error: curated.error || 'Falha ao buscar novos lançamentos com a IA.',
      });
      return;
    }
    db.cinemaState = curated.state;
    syncCinemaScreeningToWatchParty(curated.state);
    persistDb();
    broadcastWs({ type: 'cinema_update', cinema: curated.state });
    res.json({ state: curated.state });
  });

  app.post('/api/cinema/vote', (req, res) => {
    const { user: caller } = getRequestAuth(req);
    const body = (req.body || {}) as { candidateId?: string; userId?: string };
    const candidateId = String(body.candidateId || '').trim();
    const voterId = caller?.id || String(body.userId || '').trim();
    if (!candidateId || !voterId) {
      res.status(400).json({ error: 'Faça login para registrar seu voto.' });
      return;
    }
    const baseState = db.cinemaState || buildEmptyCinemaState();
    const ticked = tickCinemaStateSync(baseState);
    const nextState = applyVoteToCinemaState(ticked.state, candidateId, voterId);
    db.cinemaState = nextState;
    if (ticked.advanced) syncCinemaScreeningToWatchParty(nextState);
    persistDb();
    broadcastWs({ type: 'cinema_update', cinema: nextState });
    res.json({ state: nextState });
  });

  app.post('/api/cinema/advance', (_req, res) => {
    const baseState = db.cinemaState || buildEmptyCinemaState();
    const { nextState, changedScreening } = advanceCinemaRoundInState(baseState);
    db.cinemaState = nextState;
    if (changedScreening) syncCinemaScreeningToWatchParty(nextState);
    persistDb();
    broadcastWs({ type: 'cinema_update', cinema: nextState });
    res.json({ state: nextState });
  });

  app.get('/api/cinema/catalog', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const rawCat = typeof req.query.category === 'string' ? req.query.category : 'all';
    const category: 'all' | 'Grátis' | CinemaCategory =
      rawCat === 'Filme' || rawCat === 'Série' || rawCat === 'Anime' || rawCat === 'Grátis'
        ? rawCat
        : 'all';
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const page = Number(req.query.page || 1) || 1;
    const dubbedOnly = req.query.dubbed === 'strict';
    const catalog = await fetchCinemaCatalog({ query, category, cursor, page, dubbedOnly });
    res.json(catalog);
  });

  app.post('/api/cinema/resolve-trailer', async (req, res) => {
    const body = (req.body || {}) as {
      title?: string;
      category?: CinemaCategory;
      existingYoutubeId?: string;
      preferDubbed?: boolean;
      mode?: 'trailer' | 'full';
      forceReplace?: boolean;
    };
    const title = String(body.title || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Título obrigatório para buscar trailer.' });
      return;
    }
    const resolved = await resolveCinemaTrailerLive({
      title,
      category: body.category,
      existingYoutubeId: body.existingYoutubeId,
      preferDubbed: body.preferDubbed !== false,
      mode: body.mode === 'full' ? 'full' : 'trailer',
      forceReplace: Boolean(body.forceReplace),
    });
    res.json(resolved);
  });

  app.post('/api/cinema/nominate', async (req, res) => {
    const { user: caller } = getRequestAuth(req);
    const body = (req.body || {}) as {
      candidate?: Partial<CinemaCandidate>;
      userId?: string;
      autoScreen?: boolean;
    };
    const voterId = caller?.id || String(body.userId || '').trim();
    if (!body.candidate?.title) {
      res.status(400).json({ error: 'Título inválido para indicação.' });
      return;
    }
    const baseState = db.cinemaState || buildEmptyCinemaState();
    const { nextState, candidate, changedScreening } = await nominateCandidateToCinemaState(
      baseState,
      body.candidate,
      voterId,
      Boolean(body.autoScreen)
    );
    db.cinemaState = nextState;
    if (changedScreening) syncCinemaScreeningToWatchParty(nextState);
    persistDb();
    broadcastWs({ type: 'cinema_update', cinema: nextState });
    res.json({ state: nextState, candidate });
  });

  // Bootstrap full synced state
  app.get('/api/bootstrap', (req, res) => {
    const { user: caller } = getRequestAuth(req);
    const canSeeModeration = Boolean(caller && isFounderOrOfficialCaller(caller, db.accounts));
    const accountsRaw = db.accounts.map((a) =>
      sanitizeAccountForClient(a, { includePrivate: Boolean(caller && caller.id === a.id) })
    );
    const followerSets = new Map<string, Set<string>>();
    for (const a of accountsRaw) {
      followerSets.set(a.id, new Set(Array.isArray(a.followersList) ? a.followersList : []));
    }
    for (const a of accountsRaw) {
      for (const tid of Array.isArray(a.followingList) ? a.followingList : []) {
        followerSets.get(tid)?.add(a.id);
      }
    }
    const accounts = accountsRaw.map((a) => ({
      ...a,
      followingList: Array.from(new Set(Array.isArray(a.followingList) ? a.followingList : [])),
      followersList: Array.from(followerSets.get(a.id) ?? []),
    }));
    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const posts = db.posts.map((p) => {
      const pAuthor = accMap.get(String(p.authorId));
      const comments = Array.isArray(p.comments)
        ? (p.comments as Array<Record<string, unknown>>).map((c) => {
            const cAuthor = accMap.get(String(c.authorId));
            return {
              ...c,
              author: cAuthor?.name || c.author,
              handle: cAuthor?.handle || c.handle,
              authorAvatar: cAuthor?.avatar ?? c.authorAvatar,
              authorVerified: cAuthor ? Boolean(cAuthor.verified || cAuthor.isOfficial) : c.authorVerified,
              authorBadgeTier: cAuthor ? cAuthor.badgeTier : c.authorBadgeTier,
              isOfficial: cAuthor ? Boolean(cAuthor.isOfficial) : Boolean(c.isOfficial),
              likedByIds: Array.isArray(c.likedByIds) ? c.likedByIds : [],
            };
          })
        : [];
      return {
        ...p,
        ...(pAuthor
          ? {
              authorName: pAuthor.name,
              authorHandle: pAuthor.handle,
              authorAvatar: pAuthor.avatar,
              authorVerified: Boolean(pAuthor.verified || pAuthor.isOfficial),
              authorBadgeTier: pAuthor.badgeTier,
              isOfficial: Boolean(pAuthor.isOfficial),
            }
          : {}),
        comments,
      };
    });

    res.json({
      brandName: db.brandName,
      accounts,
      posts,
      stories: db.stories,
      highlights: db.highlights,
      chats: db.chats,
      chatNotes: db.chatNotes,
      reports: canSeeModeration ? db.reports : [],
      requests: db.requests,
      officialAnnouncements: db.officialAnnouncements,
      notifications: caller ? db.notifications : [],
      sentinelaAlerts: canSeeModeration ? db.sentinelaAlerts : [],
    });
  });

  // Auth: current session
  app.get('/api/auth/me', (req, res) => {
    const { user, token } = getRequestAuth(req);
    if (!user) {
      res.status(401).json({ user: null });
      return;
    }
    res.json({ user: sanitizeAccountForClient(user, { includePrivate: true }), token });
  });

  // Auth: Register or Login with Email + Password (with Founder lock for vandalizmu@gmail.com)
  app.post('/api/auth/register', async (req, res) => {
    const { name, handle, email, password } = req.body as {
      name?: string;
      handle?: string;
      email?: string;
      password?: string;
    };

    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPass = (password || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }
    if (cleanPass.length < 6) {
      res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });
      return;
    }

    const normHandle = normalizeHandle(handle || cleanEmail.split('@')[0]);
    if (normHandle === OFFICIAL_HANDLE || normHandle.startsWith('@synq.')) {
      res.status(403).json({ error: 'Este @handle é reservado para contas oficiais SYNQ.' });
      return;
    }

    // Check if account already exists by email
    const existingByEmail = db.accounts.find((a) => !a.isOfficial && a.email.toLowerCase() === cleanEmail);
    if (existingByEmail) {
      if (existingByEmail.passwordHash) {
        const ok = await verifyPassword(cleanPass, existingByEmail.passwordHash);
        if (!ok) {
          res.status(401).json({
            error: 'Este e-mail já está cadastrado. Use Entrar ou clique em "Esqueceu a senha?".',
            code: 'EMAIL_EXISTS',
          });
          return;
        }
      } else {
        existingByEmail.passwordHash = await hashPassword(cleanPass);
      }
      existingByEmail.lastSessionIp = getClientIp(req);
      const updated = enforceAccountInvariant(existingByEmail);
      db.accounts = db.accounts.map((a) => (a.id === updated.id ? updated : a));
      persistDb();
      const token = createSession(updated.id);
      setSessionCookie(req, res, token);
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ user: sanitizeAccountForClient(updated, { includePrivate: true }), token });
      return;
    }

    // Check handle collision
    const handleTaken = db.accounts.some((a) => a.handle.toLowerCase() === normHandle);
    if (handleTaken) {
      res.status(409).json({ error: `O usuário ${normHandle} já está em uso.` });
      return;
    }

    const founder = isFounderEmail(cleanEmail);
    const passwordHash = await hashPassword(cleanPass);
    const created = enforceAccountInvariant({
      id: `usr-${crypto.randomUUID().slice(0, 12)}`,
      name: (name || '').trim() || (founder ? 'Fundador SYNQ' : cleanEmail.split('@')[0]),
      handle: normHandle,
      email: cleanEmail,
      passwordHash,
      banner: '',
      bio: '',
      statusBubble: { emoji: '🌑', text: '' },
      link: '',
      spotifyActivity: EMPTY_SPOTIFY_ACTIVITY,
      connections: DEFAULT_CONNECTIONS,
      badges: founder ? [{ id: 'badge-founder', label: 'Fundador', dataUrl: OWNER_BADGE_SVG }] : [],
      followersList: [],
      followingList: [],
      role: founder ? 'owner' : 'user',
      badgeTier: founder ? 'platinum' : 'none',
      verified: founder,
      isFounder: founder,
      isOfficial: false,
      lastSessionIp: getClientIp(req),
      settings: {},
      createdAt: Date.now(),
    });

    db.accounts.push(created);
    persistDb();
    const token = createSession(created.id);
    setSessionCookie(req, res, token);
    broadcastWs({ type: 'sync_state', scope: 'profiles' });
    res.json({ user: sanitizeAccountForClient(created, { includePrivate: true }), token });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    const rawId = (identifier || '').trim().toLowerCase();
    const cleanPass = (password || '').trim();
    if (!rawId || !cleanPass) {
      res.status(400).json({ error: 'Informe seu e-mail (ou @usuário) e senha.' });
      return;
    }

    const normHandle = rawId.startsWith('@') ? rawId : `@${rawId}`;
    const target = db.accounts.find(
      (a) =>
        !a.isOfficial &&
        (a.email.toLowerCase() === rawId || a.handle.toLowerCase() === normHandle)
    );

    if (!target) {
      res.status(401).json({
        error: 'Conta não encontrada. Se for seu primeiro acesso neste servidor, clique em "Criar Conta".',
        code: 'ACCOUNT_NOT_FOUND',
      });
      return;
    }

    if (target.passwordHash) {
      const ok = await verifyPassword(cleanPass, target.passwordHash);
      if (!ok) {
        res.status(401).json({ error: 'Senha incorreta.', code: 'INVALID_PASSWORD' });
        return;
      }
    } else {
      target.passwordHash = await hashPassword(cleanPass);
    }

    target.lastSessionIp = getClientIp(req);
    const updated = enforceAccountInvariant(target);
    db.accounts = db.accounts.map((a) => (a.id === updated.id ? updated : a));
    persistDb();
    const token = createSession(updated.id);
    setSessionCookie(req, res, token);
    broadcastWs({ type: 'sync_state', scope: 'profiles' });
    res.json({ user: sanitizeAccountForClient(updated, { includePrivate: true }), token });
  });

  // Bridge verified Supabase Auth session to Express cloud session
  app.post('/api/auth/supabase-bridge', async (req, res) => {
    const { accessToken, password, name, handle } = req.body as {
      accessToken?: string;
      password?: string;
      name?: string;
      handle?: string;
    };
    const tokenInput = String(accessToken || '').trim();
    if (!tokenInput || !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
      res.status(400).json({ error: 'Token Supabase inválido.' });
      return;
    }

    try {
      const sbRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${tokenInput}`,
        },
      });
      if (!sbRes.ok) {
        res.status(401).json({ error: 'Sessão Supabase inválida ou expirada.' });
        return;
      }
      const sbUser = (await sbRes.json()) as {
        id: string;
        email?: string;
        is_anonymous?: boolean;
        user_metadata?: Record<string, unknown>;
      };
      if (!sbUser?.id) {
        res.status(401).json({ error: 'Usuário Supabase não identificado.' });
        return;
      }

      const cleanEmail = (sbUser.email || '').trim().toLowerCase();
      if (sbUser.is_anonymous && !cleanEmail) {
        res.status(410).json({ error: 'Modo ID Fantasma foi desativado permanentemente.' });
        return;
      }
      const founder = isFounderEmail(cleanEmail);
      const rawHandle =
        handle ||
        String(sbUser.user_metadata?.username || '') ||
        cleanEmail.split('@')[0] ||
        'user';
      let normHandle = normalizeHandle(rawHandle);
      if (normHandle === OFFICIAL_HANDLE || normHandle.startsWith('@synq.')) {
        normHandle = `@u_${sbUser.id.slice(0, 6)}`;
      }
      const displayName =
        (name || '').trim() ||
        String(sbUser.user_metadata?.display_name || '').trim() ||
        (founder ? 'Fundador SYNQ' : normHandle.slice(1));

      let existing = db.accounts.find(
        (a) =>
          !a.isOfficial &&
          (a.id === sbUser.id || (cleanEmail && a.email.toLowerCase() === cleanEmail))
      );

      const passwordHash =
        typeof password === 'string' && password.trim().length >= 6
          ? await hashPassword(password.trim())
          : undefined;

      if (existing) {
        const oldId = existing.id;
        if (oldId !== sbUser.id) {
          db.accounts = db.accounts.map((a) => ({
            ...a,
            followersList: a.followersList.map((id) => (id === oldId ? sbUser.id : id)),
            followingList: a.followingList.map((id) => (id === oldId ? sbUser.id : id)),
            authorizedUserIds: a.authorizedUserIds?.map((id) => (id === oldId ? sbUser.id : id)),
          }));
          db.posts = db.posts.map((p) => ({
            ...p,
            authorId: p.authorId === oldId ? sbUser.id : p.authorId,
            likedByIds: Array.isArray(p.likedByIds)
              ? (p.likedByIds as string[]).map((id) => (id === oldId ? sbUser.id : id))
              : [],
            savedByIds: Array.isArray(p.savedByIds)
              ? (p.savedByIds as string[]).map((id) => (id === oldId ? sbUser.id : id))
              : [],
            comments: Array.isArray(p.comments)
              ? (p.comments as Array<Record<string, unknown>>).map((c) => ({
                  ...c,
                  authorId: c.authorId === oldId ? sbUser.id : c.authorId,
                }))
              : [],
          }));
          db.stories = db.stories.map((s) => ({
            ...s,
            authorId: s.authorId === oldId ? sbUser.id : s.authorId,
          }));
          db.chatNotes = db.chatNotes.map((n) => ({
            ...n,
            userId: n.userId === oldId ? sbUser.id : n.userId,
          }));
        }
        existing = enforceAccountInvariant({
          ...existing,
          id: sbUser.id,
          email: cleanEmail || existing.email,
          name: existing.name || displayName,
          passwordHash: passwordHash ?? existing.passwordHash,
          lastSessionIp: getClientIp(req),
        });
        db.accounts = db.accounts.map((a) => (a.id === oldId || a.id === sbUser.id ? existing! : a));
      } else {
        const handleTaken = db.accounts.some((a) => a.handle.toLowerCase() === normHandle);
        const safeHandle = handleTaken ? `${normHandle}_${sbUser.id.slice(0, 4)}` : normHandle;
        existing = enforceAccountInvariant({
          id: sbUser.id,
          name: displayName,
          handle: safeHandle,
          email: cleanEmail,
          passwordHash,
          banner: '',
          bio: '',
          statusBubble: { emoji: '🌑', text: '' },
          link: '',
          spotifyActivity: EMPTY_SPOTIFY_ACTIVITY,
          connections: DEFAULT_CONNECTIONS,
          badges: founder ? [{ id: 'badge-founder', label: 'Fundador', dataUrl: OWNER_BADGE_SVG }] : [],
          followersList: [],
          followingList: [],
          role: founder ? 'owner' : 'user',
          badgeTier: founder ? 'platinum' : 'none',
          verified: founder,
          isFounder: founder,
          isOfficial: false,
          isGhost: false,
          lastSessionIp: getClientIp(req),
          settings: {},
          createdAt: Date.now(),
        });
        db.accounts.push(existing);
      }

      persistDb();
      const sessionToken = createSession(existing.id);
      setSessionCookie(req, res, sessionToken);
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ user: sanitizeAccountForClient(existing, { includePrivate: true }), token: sessionToken });
    } catch {
      res.status(502).json({ error: 'Falha ao validar sessão com a nuvem.' });
    }
  });

  app.post('/api/auth/update-password', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const newPassword = String((req.body as { password?: string })?.password || '').trim();
    if (newPassword.length < 6) {
      res.status(400).json({ error: 'A nova senha precisa ter pelo menos 6 caracteres.' });
      return;
    }
    const nextHash = await hashPassword(newPassword);
    db.accounts = db.accounts.map((a) =>
      a.id === authUser.id ? { ...a, passwordHash: nextHash } : a
    );
    persistDb();
    res.json({ ok: true });
  });

  const handleGhostAuth = (_req: Request, res: Response) => {
    res.status(410).json({ error: 'Modo ID Fantasma foi desativado permanentemente.' });
  };
  app.post('/api/auth/ghost', handleGhostAuth);
  app.post('/api/auth/ghost/', handleGhostAuth);

  app.post('/api/auth/logout', (req, res) => {
    const { token } = getRequestAuth(req);
    if (token && db.sessions[token]) {
      delete db.sessions[token];
      persistDb();
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Live Explore profile search
  app.get('/api/profiles/search', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const list = db.accounts
      .filter((a) => !a.suspended && !a.banned)
      .filter((a) => {
        if (!q) return true;
        return (
          a.name.toLowerCase().includes(q) ||
          a.handle.toLowerCase().includes(q) ||
          (a.bio || '').toLowerCase().includes(q)
        );
      })
      .map((a) => sanitizeAccountForClient(a, { includePrivate: false }));
    res.json({ profiles: list });
  });

  // Acknowledge active moderation warning on own account
  app.post('/api/profiles/ack-warning', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    db.accounts = db.accounts.map((a) =>
      a.id === authUser.id ? { ...a, warningMessage: undefined, warningAt: undefined } : a
    );
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'profiles' });
    res.json({ ok: true });
  });

  // Update profile (owner/self only; Founder invariant enforced)
  app.put('/api/profiles/:id', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const targetId = String(req.params.id);
    const isFounder = isFounderEmail(authUser.email);
    if (authUser.id !== targetId && !isFounder && !authUser.isOfficial) {
      res.status(403).json({ error: 'Sem permissão para editar este perfil.' });
      return;
    }

    const patch = (req.body || {}) as Partial<ServerAccountRecord>;
    let updated: ServerAccountRecord | null = null;
    db.accounts = db.accounts.map((a) => {
      if (a.id !== targetId) return a;
      const candidateHandle = patch.handle ? normalizeHandle(patch.handle) : a.handle;
      const safeHandle = !a.isOfficial && candidateHandle.startsWith('@synq.') ? a.handle : candidateHandle;
      const nextEmail = isFounderEmail(a.email)
        ? FOUNDER_EMAIL
        : patch.email !== undefined && isFounderEmail(patch.email)
          ? a.email
          : (patch.email ?? a.email);
      const merged = enforceAccountInvariant({
        ...a,
        ...patch,
        id: a.id,
        passwordHash: a.passwordHash,
        handle: a.isOfficial ? a.handle : safeHandle,
        email: nextEmail,
        role: a.role,
        badgeTier: a.badgeTier,
        verified: a.verified,
      });
      updated = merged;
      return merged;
    });

    if (!updated) {
      res.status(404).json({ error: 'Perfil não encontrado.' });
      return;
    }

    const u = updated as ServerAccountRecord;
    db.posts = db.posts.map((p) => ({
      ...(p.authorId === u.id
        ? {
            ...p,
            authorName: u.name,
            authorHandle: u.handle,
            authorAvatar: u.avatar,
            authorVerified: u.verified,
            authorBadgeTier: u.badgeTier,
            isOfficial: Boolean(u.isOfficial),
          }
        : p),
      comments: Array.isArray(p.comments)
        ? (p.comments as Array<Record<string, unknown>>).map((c) =>
            c.authorId === u.id
              ? {
                  ...c,
                  author: u.name,
                  handle: u.handle,
                  authorAvatar: u.avatar,
                  authorVerified: u.verified,
                  authorBadgeTier: u.badgeTier,
                  isOfficial: Boolean(u.isOfficial),
                }
              : c
          )
        : [],
    }));
    db.stories = db.stories.map((s) =>
      s.authorId === u.id
        ? {
            ...s,
            authorName: u.name,
            authorHandle: u.handle,
            authorAvatar: u.avatar,
            authorVerified: u.verified,
            authorBadgeTier: u.badgeTier,
          }
        : s
    );
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'profiles' });
    res.json({ user: sanitizeAccountForClient(u, { includePrivate: authUser.id === u.id }) });
  });

  // Follow / Unfollow
  app.post('/api/profiles/:id/follow', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const targetId = String(req.params.id);
    const followerId =
      isFounderEmail(authUser.email) && typeof req.body?.actorId === 'string'
        ? req.body.actorId
        : authUser.id;
    if (followerId === targetId) {
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a, { includePrivate: a.id === authUser.id })) });
      return;
    }
    const actor = db.accounts.find((a) => a.id === followerId);
    if (!actor) {
      res.status(404).json({ error: 'Conta não encontrada.' });
      return;
    }
    const already = actor.followingList.includes(targetId);
    db.accounts = db.accounts.map((a) => {
      if (a.id === followerId) {
        const base = Array.from(new Set(a.followingList));
        return {
          ...a,
          followingList: already
            ? base.filter((id) => id !== targetId)
            : Array.from(new Set([...base, targetId])),
        };
      }
      if (a.id === targetId) {
        const base = Array.from(new Set(a.followersList));
        return {
          ...a,
          followersList: already
            ? base.filter((id) => id !== followerId)
            : Array.from(new Set([...base, followerId])),
        };
      }
      return a;
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'profiles' });
    res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a, { includePrivate: a.id === authUser.id })) });
  });

  // Posts, Likes, Saves, Comments
  app.post('/api/posts', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const body = req.body as Record<string, unknown>;
    const post = {
      ...body,
      id: typeof body.id === 'string' ? body.id : `post-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      authorId: authUser.id,
      authorName: authUser.name,
      authorHandle: authUser.handle,
      authorAvatar: authUser.avatar,
      authorVerified: Boolean(authUser.verified || authUser.isOfficial),
      authorBadgeTier: authUser.badgeTier,
      isOfficial: Boolean(authUser.isOfficial),
      likes: 0,
      likedByIds: [],
      savedByIds: [],
      comments: [],
      createdAt: Date.now(),
    };
    db.posts = [post, ...db.posts];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ post, posts: db.posts });
  });

  app.post('/api/posts/:id/like', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const postId = String(req.params.id);
    db.posts = db.posts.map((p) => {
      if (p.id !== postId) return p;
      const list = Array.isArray(p.likedByIds) ? (p.likedByIds as string[]) : [];
      const liked = list.includes(authUser.id);
      const nextList = liked ? list.filter((id) => id !== authUser.id) : [...list, authUser.id];
      return { ...p, likedByIds: nextList, likes: nextList.length };
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ posts: db.posts });
  });

  app.post('/api/posts/:id/save', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const postId = String(req.params.id);
    db.posts = db.posts.map((p) => {
      if (p.id !== postId) return p;
      const list = Array.isArray(p.savedByIds) ? (p.savedByIds as string[]) : [];
      const saved = list.includes(authUser.id);
      const nextList = saved ? list.filter((id) => id !== authUser.id) : [...list, authUser.id];
      return { ...p, savedByIds: nextList };
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ posts: db.posts });
  });

  app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const postId = String(req.params.id);
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Comentário vazio.' });
      return;
    }
    const comment = {
      id:
        typeof req.body?.id === 'string' && req.body.id.trim()
          ? req.body.id.trim()
          : `c-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      authorId: authUser.id,
      author: authUser.name,
      handle: authUser.handle,
      authorAvatar: authUser.avatar,
      authorVerified: Boolean(authUser.verified || authUser.isOfficial),
      authorBadgeTier: authUser.badgeTier,
      isOfficial: Boolean(authUser.isOfficial),
      text,
      createdAt: Date.now(),
      likes: 0,
      likedByIds: [] as string[],
    };
    db.posts = db.posts.map((p) => {
      if (p.id !== postId) return p;
      const comments = Array.isArray(p.comments) ? p.comments : [];
      if (comments.some((c) => (c as { id?: string }).id === comment.id)) return p;
      return { ...p, comments: [...comments, comment] };
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ posts: db.posts });
  });

  app.post('/api/posts/:id/comments/:commentId/like', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const postId = String(req.params.id);
    const commentId = String(req.params.commentId);
    db.posts = db.posts.map((p) => {
      if (p.id !== postId) return p;
      const comments = Array.isArray(p.comments) ? (p.comments as Array<Record<string, unknown>>) : [];
      const nextComments = comments.map((c) => {
        if (String(c.id) !== commentId) return c;
        const list = Array.isArray(c.likedByIds) ? (c.likedByIds as string[]) : [];
        const liked = list.includes(authUser.id);
        const nextList = liked
          ? list.filter((id) => id !== authUser.id)
          : Array.from(new Set([...list, authUser.id]));
        return { ...c, likedByIds: nextList, likes: nextList.length };
      });
      return { ...p, comments: nextComments };
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ posts: db.posts });
  });

  app.delete('/api/posts/:id/comments/:commentId', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const postId = String(req.params.id);
    const commentId = String(req.params.commentId);
    const canMod =
      isFounderEmail(authUser.email) || authUser.role === 'moderator' || Boolean(authUser.isOfficial);

    let unauthorized = false;
    db.posts = db.posts.map((p) => {
      if (p.id !== postId) return p;
      const comments = Array.isArray(p.comments) ? (p.comments as Array<Record<string, unknown>>) : [];
      const target = comments.find((c) => String(c.id) === commentId);
      if (!target) return p;
      if (String(target.authorId) !== authUser.id && !canMod) {
        unauthorized = true;
        return p;
      }
      return {
        ...p,
        comments: comments.filter((c) => String(c.id) !== commentId),
      };
    });

    if (unauthorized) {
      res.status(403).json({ error: 'Sem permissão para excluir este comentário.' });
      return;
    }
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ posts: db.posts });
  });

  app.delete('/api/posts/:id', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const postId = String(req.params.id);
    const target = db.posts.find((p) => p.id === postId);
    if (!target) {
      res.json({ posts: db.posts });
      return;
    }
    if (target.authorId !== authUser.id && !isFounderEmail(authUser.email) && authUser.role !== 'moderator' && !authUser.isOfficial) {
      res.status(403).json({ error: 'Sem permissão para excluir este post.' });
      return;
    }
    db.posts = db.posts.filter((p) => p.id !== postId);
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'posts' });
    res.json({ posts: db.posts });
  });

  // Stories & Highlights
  app.post('/api/stories', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const body = req.body as Record<string, unknown>;
    const story = {
      ...body,
      id: typeof body.id === 'string' ? body.id : `story-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      authorId: authUser.id,
      authorName: authUser.name,
      authorHandle: authUser.handle,
      authorAvatar: authUser.avatar,
      authorVerified: Boolean(authUser.verified || authUser.isOfficial),
      authorBadgeTier: authUser.badgeTier,
      createdAt: Date.now(),
      viewedByIds: [],
    };
    db.stories = [story, ...db.stories];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'stories' });
    res.json({ story, stories: db.stories });
  });

  app.post('/api/stories/:id/view', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const storyId = String(req.params.id);
    db.stories = db.stories.map((s) => {
      if (s.id !== storyId) return s;
      const viewed = Array.isArray(s.viewedByIds) ? (s.viewedByIds as string[]) : [];
      if (viewed.includes(authUser.id)) return s;
      return { ...s, viewedByIds: [...viewed, authUser.id] };
    });
    persistDb();
    res.json({ stories: db.stories });
  });

  app.delete('/api/stories/:id', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const storyId = String(req.params.id);
    const target = db.stories.find((s) => s.id === storyId);
    if (target && target.authorId !== authUser.id && !isFounderEmail(authUser.email) && authUser.role !== 'moderator' && !authUser.isOfficial) {
      res.status(403).json({ error: 'Sem permissão.' });
      return;
    }
    db.stories = db.stories.filter((s) => s.id !== storyId);
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'stories' });
    res.json({ stories: db.stories });
  });

  app.post('/api/highlights', requireAuth, (req, res) => {
    const body = req.body as Record<string, unknown>;
    db.highlights = [body, ...db.highlights];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'highlights' });
    res.json({ highlights: db.highlights });
  });

  app.delete('/api/highlights/:id', requireAuth, (req, res) => {
    const id = String(req.params.id);
    db.highlights = db.highlights.filter((h) => h.id !== id);
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'highlights' });
    res.json({ highlights: db.highlights });
  });

  // Chats, Messages & Notes (Realtime via WS)
  app.post('/api/chats/dm', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const peerId = String(req.body?.peerId || '');
    const requestedChatId = typeof req.body?.chatId === 'string' && req.body.chatId.trim() ? req.body.chatId.trim() : '';
    const peer = db.accounts.find((a) => a.id === peerId);
    if (!peer) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const existing = db.chats.find(
      (c) =>
        (requestedChatId && c.id === requestedChatId) ||
        (!c.isGroup &&
          Array.isArray(c.participantIds) &&
          c.participantIds.includes(authUser.id) &&
          c.participantIds.includes(peerId))
    );
    if (existing) {
      res.json({ thread: existing, chats: db.chats });
      return;
    }
    const sorted = [authUser.id, peer.id].sort();
    const created = {
      id: requestedChatId || `dm-${sorted[0]}-${sorted[1]}`,
      isGroup: false,
      ownerId: authUser.id,
      participantIds: sorted,
      peerId: peer.id,
      peerName: peer.name,
      peerHandle: peer.handle,
      peerAvatar: peer.avatar,
      statusText: 'Mensagem Direta',
      unread: 0,
      messages: [],
    };
    db.chats = [...db.chats, created];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'chats' });
    res.json({ thread: created, chats: db.chats });
  });

  app.post('/api/chats/group', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const title = String(req.body?.title || '').trim() || 'Grupo Watch Party';
    const memberIds = Array.isArray(req.body?.memberIds) ? (req.body.memberIds as string[]) : [];
    const groupId =
      typeof req.body?.id === 'string' && req.body.id.trim()
        ? req.body.id.trim()
        : `grp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const participants = Array.from(new Set([authUser.id, ...memberIds]));
    const created = {
      id: groupId,
      isGroup: true,
      ownerId: authUser.id,
      participantIds: participants,
      peerId: groupId,
      peerName: title,
      peerHandle: `${participants.length} membros`,
      statusText: 'Sala em Grupo',
      unread: 0,
      messages: [],
    };
    db.chats = [...db.chats, created];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'chats' });
    res.json({ thread: created, chats: db.chats });
  });

  app.post('/api/chats/:id/messages', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const chatId = String(req.params.id);
    const { id, text, media } = req.body as { id?: string; text?: string; media?: unknown };
    const msg = {
      id: typeof id === 'string' && id.trim() ? id.trim() : `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      senderId: authUser.id,
      senderName: authUser.name,
      text: String(text || ''),
      media,
      createdAt: Date.now(),
    };
    db.chats = db.chats.map((c) => {
      if (c.id !== chatId) return c;
      const msgs = Array.isArray(c.messages) ? c.messages : [];
      if (msgs.some((m) => (m as { id?: string }).id === msg.id)) return c;
      return { ...c, unread: 0, messages: [...msgs, msg] };
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'chats', chatId });
    res.json({ chats: db.chats, message: msg });
  });

  app.patch('/api/chats/:id', requireAuth, (req, res) => {
    const chatId = String(req.params.id);
    const patch = req.body as Record<string, unknown>;
    db.chats = db.chats.map((c) => (c.id === chatId ? { ...c, ...patch } : c));
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'chats' });
    res.json({ chats: db.chats });
  });

  app.delete('/api/chats/:id', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const chatId = String(req.params.id);
    const target = db.chats.find((c) => c.id === chatId);
    if (!target) {
      res.json({ chats: db.chats });
      return;
    }
    if (target.isOfficial || target.id === 'thread-official') {
      res.status(403).json({ error: 'O canal oficial não pode ser excluído.' });
      return;
    }
    const participants = Array.isArray(target.participantIds) ? target.participantIds : [];
    const canDelete =
      target.ownerId === authUser.id ||
      participants.includes(authUser.id) ||
      authUser.role === 'owner' ||
      isFounderEmail(authUser.email);
    if (!canDelete) {
      res.status(403).json({ error: 'Sem permissão para excluir este chat.' });
      return;
    }
    db.chats = db.chats.filter((c) => c.id !== chatId || c.isOfficial);
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'chats' });
    res.json({ chats: db.chats });
  });

  app.post('/api/notes', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const note = {
      ...(req.body as Record<string, unknown>),
      userId: authUser.id,
      handle: authUser.handle,
      name: authUser.name,
      avatar: authUser.avatar,
      updatedAt: Date.now(),
    };
    db.chatNotes = [note, ...db.chatNotes.filter((n) => n.userId !== authUser.id)];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'notes' });
    res.json({ chatNotes: db.chatNotes });
  });

  app.delete('/api/notes', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    db.chatNotes = db.chatNotes.filter((n) => n.userId !== authUser.id);
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'notes' });
    res.json({ chatNotes: db.chatNotes });
  });

  // Watch Party Synced Room (Realtime)
  app.get('/api/watch-party/:roomId', (req, res) => {
    const roomId = String(req.params.roomId);
    const room = db.watchParties[roomId] || {
      roomId,
      videoUrl: '',
      title: `Sala Cinema ${db.brandName}`,
      playing: false,
      currentTime: 0,
      updatedAt: Date.now(),
      messages: [],
    };
    res.json({ state: room });
  });

  app.put('/api/watch-party/:roomId', requireAuth, (req, res) => {
    const roomId = String(req.params.roomId);
    const nextState = {
      ...(db.watchParties[roomId] || {}),
      ...(req.body as Record<string, unknown>),
      roomId,
      updatedAt: Date.now(),
    };
    db.watchParties[roomId] = nextState;
    persistDb();
    broadcastWs({ type: 'watch_party_update', roomId, state: nextState });
    res.json({ state: nextState });
  });

  // Community Requests, Announcements, Reports, Notifications, Sentinela
  app.post('/api/requests', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const created = {
      id: `req-${Date.now()}`,
      title: String(req.body?.title || '').trim(),
      category: req.body?.category || 'Movie',
      note: String(req.body?.note || '').trim(),
      authorId: authUser.id,
      authorHandle: authUser.handle,
      upvoterIds: [authUser.id],
      status: 'Pending',
      createdAt: Date.now(),
    };
    db.requests = [created, ...db.requests];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'requests' });
    res.json({ requests: db.requests });
  });

  app.post('/api/requests/:id/upvote', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const id = String(req.params.id);
    db.requests = db.requests.map((r) => {
      if (r.id !== id) return r;
      const list = Array.isArray(r.upvoterIds) ? (r.upvoterIds as string[]) : [];
      const voted = list.includes(authUser.id);
      return {
        ...r,
        upvoterIds: voted ? list.filter((u) => u !== authUser.id) : [...list, authUser.id],
      };
    });
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'requests' });
    res.json({ requests: db.requests });
  });

  app.post('/api/reports', requireAuth, (req, res) => {
    const created = {
      ...(req.body as Record<string, unknown>),
      id: `rep-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      createdAt: Date.now(),
      status: 'open',
    };
    db.reports = [created, ...db.reports];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'reports' });
    res.json({ report: created });
  });

  app.post('/api/announcements', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    if (!authUser.isOfficial && !isFounderEmail(authUser.email)) {
      res.status(403).json({ error: 'Apenas contas oficiais ou Fundador podem publicar anúncios.' });
      return;
    }
    const created = {
      id: `ann-${Date.now()}`,
      title: String(req.body?.title || '').trim(),
      body: String(req.body?.body || '').trim(),
      tag: req.body?.tag || 'Announcement',
      videoUrl: req.body?.videoUrl ? String(req.body.videoUrl).trim() : undefined,
      createdAt: Date.now(),
    };
    db.officialAnnouncements = [created, ...db.officialAnnouncements];
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'announcements' });
    res.json({ officialAnnouncements: db.officialAnnouncements });
  });

  app.post('/api/chats/:id/read', requireAuth, (req, res) => {
    const chatId = String(req.params.id);
    db.chats = db.chats.map((c) => (c.id === chatId ? { ...c, unread: 0 } : c));
    persistDb();
    res.json({ chats: db.chats });
  });

  app.post('/api/notifications/read', requireAuth, (_req, res) => {
    db.notifications = db.notifications.map((n) => ({ ...n, read: true }));
    persistDb();
    res.json({ notifications: db.notifications });
  });

  app.post('/api/sentinela/shutdown', requireAuth, (req, res) => {
    const body = req.body as Record<string, unknown>;
    const alertId = `sent-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const alert = {
      ...body,
      id: alertId,
      code: 'CRITICAL_CSAM',
      timestamp: new Date().toISOString(),
      createdAt: Date.now(),
      status: 'active_freeze',
    };
    db.sentinelaAlerts = [alert, ...db.sentinelaAlerts];
    const roomId = String(body.roomId || '');
    if (roomId) {
      db.watchParties[roomId] = {
        ...(db.watchParties[roomId] || {}),
        roomId,
        videoUrl: '',
        playing: false,
        currentTime: 0,
        roomShutdown: true,
        shutdownAlertId: alertId,
        updatedAt: Date.now(),
      };
      broadcastWs({ type: 'watch_party_update', roomId, state: db.watchParties[roomId] });
    }
    const uploader = body.uploader as { uid?: string } | undefined;
    if (uploader?.uid && body.freezeUploader !== false) {
      db.accounts = db.accounts.map((a) => {
        if (a.id !== uploader.uid || isFounderEmail(a.email) || a.isOfficial) return a;
        return {
          ...a,
          suspended: true,
          suspendedReason: `CRITICAL_CSAM — Bloqueio de emergência IA Sentinela (Dossiê ${alertId})`,
        };
      });
    }
    persistDb();
    broadcastWs({ type: 'sync_state', scope: 'all' });
    res.json({ alert, sentinelaAlerts: db.sentinelaAlerts });
  });

  // Founder & Moderator protected administrative endpoints
  app.post('/api/admin/action', requireAuth, async (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const callerIsFounder = isFounderOrOfficialCaller(authUser, db.accounts);
    if (!callerIsFounder && !isModeratorOrFounderCaller(authUser, db.accounts)) {
      res.status(403).json({ error: 'Acesso restrito ao Fundador ou Moderadores.' });
      return;
    }

    const { action, payload } = req.body as { action: string; payload?: Record<string, unknown> };
    const founderOnlyActions = new Set([
      'set_brand',
      'set_role',
      'create_user',
      'create_official',
      'grant_official',
      'revoke_official',
    ]);
    if (!callerIsFounder && founderOnlyActions.has(action)) {
      res.status(403).json({ error: 'Esta ação administrativa é exclusiva do Fundador.' });
      return;
    }

    if (action === 'set_brand' && payload?.brandName) {
      db.brandName = String(payload.brandName).trim().slice(0, 24) || 'SYNQ';
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'all' });
      res.json({ brandName: db.brandName });
      return;
    }

    if (action === 'set_badge' && payload?.targetUserId) {
      const targetId = String(payload.targetUserId);
      const tier = String(payload.tier || 'none') as ServerAccountRecord['badgeTier'];
      const safeTier = tier === 'platinum' ? 'gold' : tier;
      const target = db.accounts.find((a) => a.id === targetId);
      if (target && !callerIsFounder && (target.role === 'owner' || target.role === 'moderator')) {
        res.status(403).json({ error: 'Moderadores não podem alterar selo de outros moderadores ou do Fundador.' });
        return;
      }
      db.accounts = db.accounts.map((a) => {
        if (a.id !== targetId) return a;
        if (isFounderEmail(a.email) || a.isOfficial) return a;
        return enforceAccountInvariant({ ...a, badgeTier: safeTier, verified: safeTier !== 'none' });
      });
      const updatedTarget = db.accounts.find((a) => a.id === targetId);
      if (updatedTarget) {
        db.posts = db.posts.map((p) => ({
          ...(p.authorId === targetId
            ? { ...p, authorVerified: updatedTarget.verified, authorBadgeTier: updatedTarget.badgeTier }
            : p),
          comments: Array.isArray(p.comments)
            ? (p.comments as Array<Record<string, unknown>>).map((c) =>
                c.authorId === targetId
                  ? { ...c, authorVerified: updatedTarget.verified, authorBadgeTier: updatedTarget.badgeTier }
                  : c
              )
            : [],
        }));
        db.stories = db.stories.map((s) =>
          s.authorId === targetId
            ? { ...s, authorVerified: updatedTarget.verified, authorBadgeTier: updatedTarget.badgeTier }
            : s
        );
      }
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)), persistedCloud: true });
      return;
    }

    if (action === 'set_role' && payload?.targetUserId) {
      const targetId = String(payload.targetUserId);
      const role = payload.role === 'moderator' ? 'moderator' : 'user';
      db.accounts = db.accounts.map((a) => {
        if (a.id !== targetId) return a;
        if (isFounderEmail(a.email) || a.isOfficial) return a;
        return enforceAccountInvariant({ ...a, role });
      });
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)), persistedCloud: true });
      return;
    }

    if (action === 'suspend_user' && payload?.targetUserId) {
      const targetId = String(payload.targetUserId);
      const target = db.accounts.find((a) => a.id === targetId);
      if (target && (isFounderEmail(target.email) || target.isOfficial || (!callerIsFounder && target.role === 'moderator'))) {
        res.status(403).json({ error: 'Conta protegida contra suspensão por este nível de acesso.' });
        return;
      }
      const suspended = Boolean(payload.suspended);
      const reason = String(payload.reason || 'Violação das diretrizes');
      db.accounts = db.accounts.map((a) =>
        a.id === targetId
          ? {
              ...a,
              suspended,
              banned: suspended ? Boolean(a.banned) : false,
              suspendedReason: suspended ? reason : undefined,
            }
          : a
      );
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)), persistedCloud: true });
      return;
    }

    if (action === 'ban_user' && payload?.targetUserId) {
      const targetId = String(payload.targetUserId);
      const target = db.accounts.find((a) => a.id === targetId);
      if (target && (isFounderEmail(target.email) || target.isOfficial || (!callerIsFounder && target.role === 'moderator'))) {
        res.status(403).json({ error: 'Conta protegida contra banimento por este nível de acesso.' });
        return;
      }
      const reason = String(payload.reason || 'Banimento permanente pela administração');
      db.accounts = db.accounts.map((a) =>
        a.id === targetId
          ? {
              ...a,
              suspended: true,
              banned: true,
              suspendedReason: reason,
            }
          : a
      );
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)), persistedCloud: true });
      return;
    }

    if (action === 'warn_user' && payload?.targetUserId) {
      const targetId = String(payload.targetUserId);
      const target = db.accounts.find((a) => a.id === targetId);
      if (target && (isFounderEmail(target.email) || target.isOfficial || (!callerIsFounder && target.role === 'moderator'))) {
        res.status(403).json({ error: 'Conta protegida contra avisos por este nível de acesso.' });
        return;
      }
      const message = String(payload.reason || 'Aviso oficial da administração SYNQ.');
      db.accounts = db.accounts.map((a) =>
        a.id === targetId
          ? {
              ...a,
              warningMessage: message,
              warningAt: Date.now(),
            }
          : a
      );
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)), persistedCloud: true });
      return;
    }

    if (action === 'delete_user' && payload?.targetUserId) {
      const targetId = String(payload.targetUserId);
      const target = db.accounts.find((a) => a.id === targetId);
      if (target && (isFounderEmail(target.email) || target.isOfficial || (!callerIsFounder && target.role === 'moderator'))) {
        res.status(403).json({ error: 'Conta protegida contra exclusão por este nível de acesso.' });
        return;
      }
      db.accounts = db.accounts
        .filter((a) => a.id !== targetId)
        .map((a) =>
          a.isOfficial
            ? { ...a, authorizedUserIds: (a.authorizedUserIds ?? []).filter((id) => id !== targetId) }
            : a
        );
      db.posts = db.posts
        .filter((p) => p.authorId !== targetId)
        .map((p) => ({
          ...p,
          comments: Array.isArray(p.comments)
            ? (p.comments as Array<Record<string, unknown>>).filter((c) => c.authorId !== targetId)
            : [],
        }));
      db.stories = db.stories.filter((s) => s.authorId !== targetId);
      db.chatNotes = db.chatNotes.filter((n) => n.userId !== targetId);
      db.chats = db.chats
        .filter((c) => c.isOfficial || c.isGroup || c.peerId !== targetId)
        .map((c) => ({
          ...c,
          participantIds: Array.isArray(c.participantIds)
            ? (c.participantIds as string[]).filter((id) => id !== targetId)
            : [],
        }));
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'all' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)), persistedCloud: true });
      return;
    }

    if (action === 'create_user' && payload) {
      const normHandle = normalizeHandle(String(payload.handle || payload.name || 'user'));
      const cleanEmail = String(payload.email || '').trim().toLowerCase();
      if (normHandle.startsWith('@synq.') || isFounderEmail(cleanEmail)) {
        res.status(403).json({ error: 'Identificador reservado.' });
        return;
      }
      if (db.accounts.some((a) => a.handle.toLowerCase() === normHandle)) {
        res.status(409).json({ error: 'Usuário já existe.' });
        return;
      }
      const created = enforceAccountInvariant({
        id: `usr-${crypto.randomUUID().slice(0, 12)}`,
        name: String(payload.name || normHandle.slice(1)).trim(),
        handle: normHandle,
        email: cleanEmail,
        banner: '',
        bio: '',
        statusBubble: { emoji: '🌑', text: '' },
        link: '',
        spotifyActivity: EMPTY_SPOTIFY_ACTIVITY,
        connections: DEFAULT_CONNECTIONS,
        badges: [],
        followersList: [],
        followingList: [],
        role: 'user',
        badgeTier: 'none',
        verified: false,
        isFounder: false,
        isOfficial: false,
        settings: {},
        createdAt: Date.now(),
      });
      db.accounts.push(created);
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ user: sanitizeAccountForClient(created), accounts: db.accounts.map((a) => sanitizeAccountForClient(a)) });
      return;
    }

    if (action === 'create_official' && payload) {
      const rawSlug = String(payload.handle || '')
        .trim()
        .toLowerCase()
        .replace(/^@?synq\.?/i, '')
        .replace(/^@/, '')
        .replace(/[^a-z0-9._]/g, '');
      if (!rawSlug) {
        res.status(400).json({ error: 'Handle inválido.' });
        return;
      }
      const normalizedHandle = `@synq.${rawSlug}`;
      if (db.accounts.some((a) => a.handle.toLowerCase() === normalizedHandle)) {
        res.status(409).json({ error: 'Conta oficial já existe.' });
        return;
      }
      const official = buildOfficialAccount({
        id: `synq-official-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        name: String(payload.name || `SYNQ ${rawSlug}`).trim(),
        handle: normalizedHandle,
        bio: String(payload.bio || `Conta oficial SYNQ (${normalizedHandle}).`).trim(),
      });
      db.accounts.push(official);
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ user: sanitizeAccountForClient(official), accounts: db.accounts.map((a) => sanitizeAccountForClient(a)) });
      return;
    }

    if (action === 'grant_official' && payload?.officialId && payload?.targetUserId) {
      const officialId = String(payload.officialId);
      const targetUserId = String(payload.targetUserId);
      db.accounts = db.accounts.map((a) => {
        if (a.id !== officialId || !a.isOfficial) return a;
        const prev = a.authorizedUserIds ?? [];
        if (prev.includes(targetUserId)) return a;
        return { ...a, authorizedUserIds: [...prev, targetUserId] };
      });
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)) });
      return;
    }

    if (action === 'revoke_official' && payload?.officialId && payload?.targetUserId) {
      const officialId = String(payload.officialId);
      const targetUserId = String(payload.targetUserId);
      db.accounts = db.accounts.map((a) => {
        if (a.id !== officialId || !a.isOfficial) return a;
        return { ...a, authorizedUserIds: (a.authorizedUserIds ?? []).filter((id) => id !== targetUserId) };
      });
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'profiles' });
      res.json({ accounts: db.accounts.map((a) => sanitizeAccountForClient(a)) });
      return;
    }

    if (action === 'resolve_report' && payload?.reportId && payload?.resolution) {
      const reportId = String(payload.reportId);
      const resolution = String(payload.resolution);
      const target = db.reports.find((r) => r.id === reportId);
      if (target) {
        if (resolution === 'delete_content') {
          if (target.targetType === 'post' || target.targetType === 'reel') {
            db.posts = db.posts.filter((p) => p.id !== target.targetId);
          } else if (target.targetType === 'story') {
            db.stories = db.stories.filter((s) => s.id !== target.targetId);
          } else if (target.targetType === 'chat') {
            db.chats = db.chats.filter((c) => c.id !== target.targetId || c.isOfficial);
          }
        } else if (resolution === 'suspend_user' && target.targetUserId) {
          db.accounts = db.accounts.map((a) =>
            a.id === target.targetUserId && !isFounderEmail(a.email) && !a.isOfficial
              ? { ...a, suspended: true, suspendedReason: `Denúncia: ${String(target.reason || '')}` }
              : a
          );
        }
      }
      db.reports = db.reports.map((r) =>
        r.id === reportId ? { ...r, status: resolution === 'dismiss' ? 'dismissed' : 'resolved' } : r
      );
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'all' });
      res.json({ reports: db.reports });
      return;
    }

    if (action === 'update_request_status' && payload?.requestId && payload?.status) {
      const requestId = String(payload.requestId);
      const status = String(payload.status);
      db.requests = db.requests.map((r) => (r.id === requestId ? { ...r, status } : r));
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'requests' });
      res.json({ requests: db.requests });
      return;
    }

    if (action === 'ban_sentinela' && payload?.alertId) {
      const alertId = String(payload.alertId);
      const target = db.sentinelaAlerts.find((a) => a.id === alertId) as
        | { id: string; code: string; uploader?: { uid?: string }; roomOwner?: { uid?: string } }
        | undefined;
      if (target) {
        const uids = [target.uploader?.uid, target.roomOwner?.uid].filter(Boolean) as string[];
        db.accounts = db.accounts.map((a) =>
          uids.includes(a.id) && !isFounderEmail(a.email) && !a.isOfficial
            ? { ...a, suspended: true, suspendedReason: `Banimento Permanente — IA Sentinela (${target.code})` }
            : a
        );
      }
      db.sentinelaAlerts = db.sentinelaAlerts.map((a) => (a.id === alertId ? { ...a, status: 'banned' } : a));
      persistDb();
      broadcastWs({ type: 'sync_state', scope: 'all' });
      res.json({ sentinelaAlerts: db.sentinelaAlerts });
      return;
    }

    res.json({ ok: true });
  });

  // Delete own account (strictly blocks Founder & Official accounts)
  app.delete('/api/profiles/:id', requireAuth, (req, res) => {
    const authUser = (req as Request & { authUser: ServerAccountRecord }).authUser;
    const targetId = String(req.params.id);
    if (authUser.id !== targetId && !isFounderEmail(authUser.email)) {
      res.status(403).json({ error: 'Sem permissão.' });
      return;
    }
    const target = db.accounts.find((a) => a.id === targetId);
    if (!target || isFounderEmail(target.email) || target.isOfficial) {
      res.status(403).json({ error: 'A conta Fundador é protegida e não pode ser excluída.' });
      return;
    }
    db.accounts = db.accounts.filter((a) => a.id !== targetId);
    db.posts = db.posts.filter((p) => p.authorId !== targetId);
    db.stories = db.stories.filter((s) => s.authorId !== targetId);
    db.chatNotes = db.chatNotes.filter((n) => n.userId !== targetId);
    persistDb();
    clearSessionCookie(req, res);
    broadcastWs({ type: 'sync_state', scope: 'all' });
    res.json({ ok: true });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota de API não encontrada.' });
  });

  const server = http.createServer(app);
  const hmrEnabled = process.env.DISABLE_HMR !== 'true';
  const viteHmrNoopWss = new WebSocketServer({ noServer: true });

  // Vite dev middleware vs static production build
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    if (!hmrEnabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function injectQuery(url) {
  return url;
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export class ErrorOverlay {}
`);
      });
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled ? { server } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    const wsProtocol = String(req.headers['sec-websocket-protocol'] || '');
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (!isProd && !hmrEnabled && wsProtocol.includes('vite-hmr')) {
      viteHmrNoopWss.handleUpgrade(req, socket, head, (ws) => {
        try {
          ws.send(JSON.stringify({ type: 'connected' }));
        } catch {
          // ignore
        }
        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(String(raw));
            if (msg?.type === 'ping') {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          } catch {
            // ignore
          }
        });
      });
    } else if (isProd) {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'connected', ts: Date.now() }));
    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as { type?: string; signal?: unknown };
        if (parsed.type === 'call_signal' && parsed.signal) {
          const payloadStr = JSON.stringify(parsed);
          wss.clients.forEach((client) => {
            if (client !== ws && client.readyState === WebSocket.OPEN) {
              client.send(payloadStr);
            }
          });
        }
      } catch {
        // ignore invalid frames
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SYNQ server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
