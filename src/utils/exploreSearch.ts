import type { AuthUser, Post } from '@/store';

export function normalizeText(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[a.length][b.length];
}

function isFuzzyClose(queryToken: string, targetToken: string): boolean {
  if (queryToken.length < 3 || targetToken.length < 3) return false;
  if (targetToken.includes(queryToken) || queryToken.includes(targetToken)) return true;
  const maxDist = queryToken.length <= 4 ? 1 : 2;
  return levenshtein(queryToken, targetToken) <= maxDist;
}

interface NicheEntry {
  niche: string;
  direct: string[];
  related: string[];
}

const NICHE_GRAPH: NicheEntry[] = [
  {
    niche: 'Funk',
    direct: [
      'funk', 'baile', 'mandela', 'mtg', 'proibidao', 'tamborzao', 'passinho',
      'bregafunk', 'brega', 'favela', 'pancadao', 'carioca', 'paulista', 'ritmada',
      'mc', 'mandelao', 'mega funk', 'automotivo', 'dz7', 'kondzilla', 'gr6',
    ],
    related: ['trap', 'rap', 'phonk', 'beat', 'musica', 'som', 'dj', 'danca', 'rave', 'eletronica'],
  },
  {
    niche: 'Trap / Rap',
    direct: [
      'trap', 'rap', 'hip hop', 'hiphop', 'freestyle', 'rima', 'drill',
      'boombap', 'flow', 'cypher', 'plug', 'plugg', '21', 'matue', 'teto', 'wiu',
    ],
    related: ['funk', 'phonk', 'beat', 'musica', 'som', 'mc', 'street'],
  },
  {
    niche: 'Phonk / Drift',
    direct: [
      'phonk', 'drift', 'jdm', 'carro', 'car', 'racha', 'automotivo',
      'cowbell', 'memphis', 'turbo', 'velocidade', 'noite', 'sigma',
    ],
    related: ['trap', 'funk', 'eletronica', 'beat', 'edit', 'anime'],
  },
  {
    niche: 'Eletrônica',
    direct: [
      'eletronica', 'house', 'techno', 'dj', 'rave', 'edm', 'remix',
      'synth', 'club', 'trance', 'psy', 'festival', 'alok', 'vintage',
    ],
    related: ['phonk', 'funk', 'musica', 'festa', 'baile', 'noite'],
  },
  {
    niche: 'Games',
    direct: [
      'game', 'games', 'gaming', 'fps', 'valorant', 'cs', 'cs2', 'gta', 'rp',
      'roblox', 'lol', 'fortnite', 'gameplay', 'esports', 'clutch', 'kill', 'play',
    ],
    related: ['edit', 'anime', 'clip', 'stream', 'live'],
  },
  {
    niche: 'Anime / Edit',
    direct: [
      'anime', 'edit', 'edits', 'amv', 'manga', 'otaku', 'cosplay',
      'cyberpunk', 'jujutsu', 'naruto', 'one piece', 'gojo', 'demon slayer',
    ],
    related: ['phonk', 'cinema', 'games', 'musica', 'arte'],
  },
  {
    niche: 'Cinema',
    direct: [
      'cinema', 'filme', 'filmes', 'serie', 'series', 'trailer', 'watch party',
      'cena', 'terror', 'acao', 'ficcao', 'movie', 'trailers',
    ],
    related: ['anime', 'edit', 'musica', 'drama'],
  },
  {
    niche: 'Lifestyle',
    direct: [
      'lifestyle', 'vlog', 'rotina', 'viagem', 'travel', 'treino', 'academia',
      'fit', 'fitness', 'moda', 'look', 'outfit', 'dia', 'cafe',
    ],
    related: ['musica', 'humor', 'cinema'],
  },
  {
    niche: 'Humor / Memes',
    direct: [
      'humor', 'meme', 'memes', 'comedia', 'engracado', 'trend', 'viral', 'zoeira', 'shitpost',
    ],
    related: ['funk', 'lifestyle', 'games', 'video'],
  },
  {
    niche: 'Música',
    direct: [
      'musica', 'music', 'clipe', 'clip', 'show', 'ao vivo', 'cover',
      'som', 'beat', 'dj', 'rock', 'pop', 'sertanejo', 'pagode', 'mpb',
    ],
    related: ['funk', 'trap', 'rap', 'phonk', 'eletronica'],
  },
];

export interface ScoredPost {
  post: Post;
  score: number;
  matchType: 'exact' | 'related';
  matchReason?: string;
}

export function inferNicheExpansion(rawQuery: string): {
  tokens: string[];
  directKeywords: Set<string>;
  relatedKeywords: Set<string>;
  matchedNiches: string[];
} {
  const q = normalizeText(rawQuery);
  const tokens = q.split(/[\s,/#]+/).filter(Boolean);
  const directKeywords = new Set<string>(tokens);
  const relatedKeywords = new Set<string>();
  const matchedNiches: string[] = [];

  for (const entry of NICHE_GRAPH) {
    const nicheNorm = normalizeText(entry.niche);
    const hitsDirect = tokens.some(
      (t) =>
        nicheNorm.includes(t) ||
        entry.direct.some((kw) => kw.includes(t) || t.includes(kw) || isFuzzyClose(t, kw))
    );
    if (hitsDirect) {
      matchedNiches.push(entry.niche);
      entry.direct.forEach((kw) => directKeywords.add(kw));
      entry.related.forEach((kw) => relatedKeywords.add(kw));
    }
  }

  return { tokens, directKeywords, relatedKeywords, matchedNiches };
}

export function searchExploreAccounts(
  accounts: AuthUser[],
  rawQuery: string,
  currentUserId: string
): AuthUser[] {
  const q = normalizeText(rawQuery);
  const tokens = q.split(/[\s,@]+/).filter(Boolean);

  return accounts
    .filter((a) => {
      if (a.id === currentUserId || a.suspended) return false;
      if (a.isOfficial && (!q || !q.includes('synq'))) return false;
      if (!q) return true;

      const haystack = normalizeText(
        [
          a.name,
          a.handle,
          a.bio,
          a.bioSong?.title,
          a.bioSong?.artist,
          a.isOfficial ? 'oficial synq official' : '',
        ]
          .filter(Boolean)
          .join(' ')
      );
      if (haystack.includes(q)) return true;

      const words = haystack.split(/[^a-z0-9]+/).filter(Boolean);
      return tokens.every((t) => words.some((w) => w.includes(t) || isFuzzyClose(t, w)));
    })
    .sort((a, b) => {
      // Prioritize exact handle/name prefix & official accounts when relevant
      const aHandle = normalizeText(a.handle);
      const bHandle = normalizeText(b.handle);
      const aName = normalizeText(a.name);
      const bName = normalizeText(b.name);
      const aExact = q && (aHandle.includes(q) || aName.startsWith(q)) ? 1 : 0;
      const bExact = q && (bHandle.includes(q) || bName.startsWith(q)) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.followersList.length - a.followersList.length;
    });
}

export function searchExplorePosts(
  posts: Post[],
  rawQuery: string,
  selectedNiche: string | null
): {
  exact: ScoredPost[];
  related: ScoredPost[];
} {
  const combinedQuery = [selectedNiche, rawQuery].filter(Boolean).join(' ').trim();
  const q = normalizeText(combinedQuery);

  if (!q) {
    return {
      exact: posts.map((post) => ({ post, score: 1, matchType: 'exact' })),
      related: [],
    };
  }

  const { tokens, directKeywords, relatedKeywords, matchedNiches } =
    inferNicheExpansion(combinedQuery);

  const exact: ScoredPost[] = [];
  const related: ScoredPost[] = [];

  for (const post of posts) {
    const postNicheNorm = normalizeText(post.niche || '');
    const overlayText = (post.media?.textOverlays || []).map((o) => o.text).join(' ');
    const postText = normalizeText(
      [
        post.caption,
        post.niche,
        ...(post.tags || []),
        post.music?.title,
        post.music?.artist,
        post.audioTrack,
        post.authorName,
        post.authorHandle,
        overlayText,
      ]
        .filter(Boolean)
        .join(' ')
    );
    const words = postText.split(/[^a-z0-9]+/).filter(Boolean);

    let score = 0;
    let isExact = false;
    let reason: string | undefined;

    // 1. Direct query substring or selected niche match
    if (selectedNiche && postNicheNorm === normalizeText(selectedNiche)) {
      score += 120;
      isExact = true;
      reason = post.niche;
    }

    const rawTrim = normalizeText(rawQuery);
    if (rawTrim && postText.includes(rawTrim)) {
      score += 100;
      isExact = true;
    }

    // 2. Token & direct genre keyword match
    for (const tok of tokens) {
      if (words.some((w) => w.includes(tok) || isFuzzyClose(tok, w))) {
        score += 45;
        isExact = true;
      }
    }

    for (const kw of directKeywords) {
      if (postText.includes(kw)) {
        score += 35;
        isExact = true;
        if (!reason && matchedNiches[0]) reason = matchedNiches[0];
      }
    }

    if (isExact) {
      exact.push({
        post,
        score,
        matchType: 'exact',
        matchReason: reason || post.niche,
      });
      continue;
    }

    // 3. Related / close genre proximity match
    let relatedScore = 0;
    let relatedLabel: string | undefined;

    for (const relKw of relatedKeywords) {
      if (postText.includes(relKw) || words.some((w) => isFuzzyClose(relKw, w))) {
        relatedScore += 25;
        if (!relatedLabel) {
          relatedLabel = post.niche || relKw.charAt(0).toUpperCase() + relKw.slice(1);
        }
      }
    }

    // Also match any video/music post loosely when searching a musical niche
    const isMusicalSearch = matchedNiches.some((n) =>
      ['Funk', 'Trap / Rap', 'Phonk / Drift', 'Eletrônica', 'Música'].includes(n)
    );
    if (relatedScore === 0 && isMusicalSearch && (post.music || post.kind === 'reel')) {
      relatedScore = 10;
      relatedLabel = post.niche || (post.music ? 'Som / Vídeo próximo' : 'Take relacionado');
    }

    if (relatedScore > 0) {
      related.push({
        post,
        score: relatedScore,
        matchType: 'related',
        matchReason: relatedLabel,
      });
    }
  }

  exact.sort((a, b) => b.score - a.score || b.post.createdAt - a.post.createdAt);
  related.sort((a, b) => b.score - a.score || b.post.createdAt - a.post.createdAt);

  return { exact, related };
}
