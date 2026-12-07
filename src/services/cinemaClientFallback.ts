import type { CinemaCandidate, CinemaCategory } from '@/components/CinemaView';

function buildClientPosterSpec(
  title: string,
  category: CinemaCategory,
  dubbedPtBr: boolean
): CinemaCandidate['posterSpec'] {
  const motifs: CinemaCandidate['posterSpec']['motif'][] = [
    'cyber',
    'cosmic',
    'noir',
    'crimson',
    'mecha',
    'fantasy',
  ];
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  const motif =
    category === 'Ao Vivo'
      ? 'cyber'
      : category === 'Anime'
        ? 'mecha'
        : category === 'Série'
          ? 'noir'
          : motifs[hash % motifs.length];
  return {
    primaryColor: '#0F172A',
    secondaryColor: '#050507',
    accentColor: '#00D18F',
    motif,
    taglinePtBr: dubbedPtBr ? 'Dublado PT-BR disponível' : 'Catálogo ao vivo SYNQ Cinema',
    badgeLabelPtBr: category === 'Ao Vivo' ? 'AO VIVO' : dubbedPtBr ? 'Dublado PT-BR' : category,
  };
}

export async function fetchDirectCinemaCatalogFallback(options: {
  query?: string;
  category?: 'all' | 'Grátis' | CinemaCategory;
  page?: number;
}): Promise<{
  items: CinemaCandidate[];
  totalCount: number;
  hasNextPage: boolean;
  page: number;
}> {
  const category = options.category || 'all';
  const query = (options.query || '').trim();
  const page = Math.max(1, options.page ?? 1);

  if (category === 'Ao Vivo') {
    const liveChannels: CinemaCandidate[] = [
      {
        id: 'live-pub-cartoons',
        title: 'Canal Retrô Desenhos Clássicos 24h',
        category: 'Ao Vivo',
        releaseYear: 2026,
        genre: 'Desenhos Infantis · 24h',
        synopsisPtBr: 'Maratona contínua de desenhos animados clássicos diretamente no app SYNQ.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/Popeye_for_President/Popeye_for_President_512kb.mp4',
        isFullStream: true,
        isLiveChannel: true,
        liveChannelGroup: 'Desenhos Infantis',
        coverImageUrl: 'https://archive.org/services/img/Popeye_for_President',
        backdropUrl: 'https://archive.org/services/img/Popeye_for_President',
        dubbedPtBr: false,
        languageLabel: 'AO VIVO · Desenhos Infantis',
        aiScore: 90,
        aiVerdictPtBr: 'Canal infantil aberto em streaming direto.',
        posterSpec: buildClientPosterSpec('Desenhos Classicos', 'Ao Vivo', false),
        voterIds: [],
        votesCount: 0,
      },
      {
        id: 'live-pub-scifi',
        title: 'SYNQ Cine Sci-Fi & Cult 24h',
        category: 'Ao Vivo',
        releaseYear: 2026,
        genre: 'Filmes ao Vivo · 24h',
        synopsisPtBr: 'Sessão contínua gratuita de filmes cult completos sem necessidade de login.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/night_of_the_living_dead/night_of_the_living_dead_512kb.mp4',
        isFullStream: true,
        isLiveChannel: true,
        liveChannelGroup: 'Filmes ao Vivo',
        coverImageUrl: 'https://archive.org/services/img/night_of_the_living_dead',
        backdropUrl: 'https://archive.org/services/img/night_of_the_living_dead',
        dubbedPtBr: false,
        languageLabel: 'AO VIVO · Filmes',
        aiScore: 89,
        aiVerdictPtBr: 'Sessão contínua no player nativo SYNQ.',
        posterSpec: buildClientPosterSpec('SYNQ Cine Cult', 'Ao Vivo', false),
        voterIds: [],
        votesCount: 0,
      },
    ];
    return {
      items: liveChannels,
      totalCount: liveChannels.length,
      hasNextPage: false,
      page,
    };
  }

  if (category === 'Grátis') {
    const openStreams: CinemaCandidate[] = [
      {
        id: 'arch-sintel-2010',
        title: 'Sintel',
        category: 'Filme',
        releaseYear: 2010,
        genre: 'Fantasia · Animação',
        synopsisPtBr: 'Uma jovem guerreira percorre terras perigosas em busca de um dragão bebê.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/Sintel/sintel-2048-stereo.mp4',
        isFullStream: true,
        coverImageUrl: 'https://archive.org/services/img/Sintel',
        backdropUrl: 'https://archive.org/services/img/Sintel',
        dubbedPtBr: false,
        languageLabel: 'MP4 Direto · Sem Login',
        aiScore: 91,
        aiVerdictPtBr: 'Reprodução direta MP4 sem login.',
        posterSpec: buildClientPosterSpec('Sintel', 'Filme', false),
        voterIds: [],
        votesCount: 0,
      },
      {
        id: 'arch-tears-of-steel',
        title: 'Tears of Steel',
        category: 'Filme',
        releaseYear: 2012,
        genre: 'Ficção Científica',
        synopsisPtBr: 'Em uma Amsterdã futurista, guerreiros enfrentam uma revolta cibernética.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/TearsOfSteel_2012/tears_of_steel_1080p.mp4',
        isFullStream: true,
        coverImageUrl: 'https://archive.org/services/img/TearsOfSteel_2012',
        backdropUrl: 'https://archive.org/services/img/TearsOfSteel_2012',
        dubbedPtBr: false,
        languageLabel: 'MP4 1080p · Sem Login',
        aiScore: 88,
        aiVerdictPtBr: 'Reprodução direta MP4 sem login.',
        posterSpec: buildClientPosterSpec('Tears of Steel', 'Filme', false),
        voterIds: [],
        votesCount: 0,
      },
      {
        id: 'arch-elephants-dream',
        title: 'Elephants Dream',
        category: 'Filme',
        releaseYear: 2006,
        genre: 'Animação · Sci-Fi',
        synopsisPtBr: 'Dois viajantes exploram uma máquina viva surreal.',
        trailerYoutubeId: '',
        directVideoUrl: 'https://archive.org/download/ElephantsDream/ed_1024.mp4',
        isFullStream: true,
        coverImageUrl: 'https://archive.org/services/img/ElephantsDream',
        backdropUrl: 'https://archive.org/services/img/ElephantsDream',
        dubbedPtBr: false,
        languageLabel: 'MP4 Direto · Sem Login',
        aiScore: 85,
        aiVerdictPtBr: 'Reprodução direta MP4 sem login.',
        posterSpec: buildClientPosterSpec('Elephants Dream', 'Filme', false),
        voterIds: [],
        votesCount: 0,
      },
    ];
    return {
      items: openStreams,
      totalCount: openStreams.length,
      hasNextPage: false,
      page,
    };
  }

  const tasks: Array<Promise<CinemaCandidate[]>> = [];

  // Stremio Cinemeta Addon (CORS enabled, tens of thousands of HD Movies & Series with backdrops)
  if (category === 'all' || category === 'Filme' || category === 'Série') {
    const types: Array<'movie' | 'series'> =
      category === 'Filme' ? ['movie'] : category === 'Série' ? ['series'] : ['movie', 'series'];
    for (const t of types) {
      tasks.push(
        (async () => {
          try {
            const skip = (page - 1) * 20;
            const url = query
              ? `https://v3-cinemeta.strem.io/catalog/${t}/top/search=${encodeURIComponent(query)}.json`
              : `https://v3-cinemeta.strem.io/catalog/${t}/top/skip=${skip}.json`;
            const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
            if (!res.ok) return [];
            const json = (await res.json()) as {
              metas?: Array<{
                id?: string;
                imdb_id?: string;
                name?: string;
                year?: string | number;
                releaseInfo?: string;
                poster?: string;
                background?: string;
                genres?: string[];
                description?: string;
                imdbRating?: string;
              }>;
            };
            const cat: CinemaCategory = t === 'series' ? 'Série' : 'Filme';
            return (json.metas ?? []).slice(0, 14).map((m): CinemaCandidate | null => {
              const title = String(m.name || '').trim();
              const imdbId = String(m.imdb_id || m.id || '').trim();
              if (!title || !imdbId) return null;
              const validImdb = /^tt\d{5,}$/i.test(imdbId) ? imdbId : undefined;
              const yr = String(m.year || m.releaseInfo || '').match(/\d{4}/)?.[0];
              return {
                id: `cm-${imdbId}`,
                title,
                imdbId: validImdb,
                category: cat,
                releaseYear: Number(yr) || 2024,
                genre: (m.genres || []).slice(0, 2).join(' · ') || cat,
                synopsisPtBr: String(m.description || '').slice(0, 280),
                trailerYoutubeId: '',
                isFullStream: Boolean(validImdb),
                coverImageUrl: m.poster || `https://images.metahub.space/poster/medium/${imdbId}/img`,
                backdropUrl:
                  m.background || `https://images.metahub.space/background/medium/${imdbId}/img`,
                dubbedPtBr: false,
                languageLabel: validImdb ? 'Catálogo Oficial · PT-BR / EN' : 'PT-BR / EN',
                aiScore: Math.round((Number(m.imdbRating) || 8.2) * 10),
                aiVerdictPtBr: 'Trailer oficial e metadados públicos.',
                posterSpec: buildClientPosterSpec(title, cat, false),
                voterIds: [],
                votesCount: 0,
              };
            }).filter((x): x is CinemaCandidate => Boolean(x));
          } catch {
            return [];
          }
        })()
      );
    }
  }

  // AniList live GraphQL (CORS enabled, 25,000+ Animes)
  if (category === 'all' || category === 'Anime') {
    tasks.push(
      (async () => {
        try {
          const res = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: `query ($page: Int, $perPage: Int, $search: String) {
                Page(page: $page, perPage: $perPage) {
                  media(type: ANIME, sort: ${query ? 'SEARCH_MATCH' : 'POPULARITY_DESC'}, search: $search, isAdult: false) {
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
              variables: { page, perPage: category === 'Anime' ? 20 : 8, ...(query ? { search: query } : {}) },
            }),
            signal: AbortSignal.timeout(5000),
          });
          if (!res.ok) return [];
          const json = (await res.json()) as {
            data?: {
              Page?: {
                media?: Array<{
                  id?: number;
                  title?: { romaji?: string; english?: string; native?: string };
                  genres?: string[];
                  seasonYear?: number;
                  averageScore?: number;
                  coverImage?: { extraLarge?: string; large?: string };
                  bannerImage?: string;
                  trailer?: { id?: string; site?: string };
                  description?: string;
                }>;
              };
            };
          };
          return (json.data?.Page?.media ?? [])
            .filter((m) => Boolean(m.id && (m.title?.english || m.title?.romaji)))
            .map((m) => {
              const title = String(m.title?.english || m.title?.romaji || '').trim();
              const ytId = m.trailer?.site === 'youtube' ? String(m.trailer.id || '') : '';
              return {
                id: `al-${m.id}`,
                title,
                originalTitle: m.title?.native || m.title?.romaji,
                category: 'Anime' as CinemaCategory,
                releaseYear: Number(m.seasonYear) || 2025,
                genre: (m.genres || []).slice(0, 2).join(' · ') || 'Anime',
                synopsisPtBr: String(m.description || '').replace(/<[^>]+>/g, '').slice(0, 280),
                trailerYoutubeId: ytId,
                coverImageUrl: m.coverImage?.extraLarge || m.coverImage?.large,
                backdropUrl: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large,
                dubbedPtBr: false,
                languageLabel: 'Anime PT-BR',
                aiScore: Number(m.averageScore) || 85,
                aiVerdictPtBr: 'Catálogo ao vivo AniList.',
                posterSpec: buildClientPosterSpec(title, 'Anime', false),
                voterIds: [],
                votesCount: 0,
              };
            });
        } catch {
          return [];
        }
      })()
    );
  }

  // iTunes Brazil Search API (CORS enabled, Filmes em PT-BR + previewUrl .m4v direto!)
  if (category === 'all' || category === 'Filme') {
    tasks.push(
      (async () => {
        try {
          const searchTerm = query || 'batman';
          const res = await fetch(
            `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&country=br&media=movie&limit=12`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (!res.ok) return [];
          const json = (await res.json()) as { results?: Array<Record<string, unknown>> };
          return (json.results ?? []).map((m) => {
            const title = String(m.trackName || '').trim();
            const art = String(m.artworkUrl100 || '').replace('100x100bb', '600x900bb');
            const previewUrl = typeof m.previewUrl === 'string' ? m.previewUrl : undefined;
            return {
              id: `it-${m.trackId}`,
              title,
              category: 'Filme' as CinemaCategory,
              releaseYear: Number(String(m.releaseDate || '').slice(0, 4)) || 2024,
              genre: String(m.primaryGenreName || 'Filme'),
              synopsisPtBr: String(m.longDescription || m.shortDescription || '').slice(0, 280),
              trailerYoutubeId: '',
              directVideoUrl: previewUrl,
              coverImageUrl: art || undefined,
              backdropUrl: art || undefined,
              dubbedPtBr: false,
              languageLabel: previewUrl ? 'MP4 Oficial PT-BR' : 'Filme PT-BR',
              aiScore: 86,
              aiVerdictPtBr: 'Catálogo ao vivo em Português (BR).',
              posterSpec: buildClientPosterSpec(title, 'Filme', false),
              voterIds: [],
              votesCount: 0,
            };
          });
        } catch {
          return [];
        }
      })()
    );
  }

  const results = await Promise.all(tasks);
  const items = results.flat().filter((i) => Boolean(i.title));
  return {
    items,
    totalCount: Math.max(items.length, 65000),
    hasNextPage: items.length >= 8,
    page,
  };
}
