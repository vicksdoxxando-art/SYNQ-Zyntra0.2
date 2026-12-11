export type MusicSection =
  | 'for_you'
  | 'top_global'
  | 'releases'
  | 'remixes'
  | 'covers'
  | 'brazil'
  | 'world'
  | 'library';

export type MusicVersionTag =
  | 'Original'
  | 'Lançamento'
  | 'Remix'
  | 'Sped Up'
  | 'Slowed'
  | 'Cover / Versão'
  | 'Ao Vivo';

export type MusicSourceProvider = 'audius' | 'deezer' | 'itunes';

export interface CatalogTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  cover: string;
  audioUrl: string;
  previewUrl?: string;
  durationSec: number;
  startSec?: number;
  isFullStream: boolean;
  source: MusicSourceProvider;
  versionTag: MusicVersionTag;
  genre?: string;
  releaseDate?: string;
  country?: string;
  explicit?: boolean;
  externalUrl?: string;
}

export interface MusicPlaylist {
  id: string;
  name: string;
  description?: string;
  tracks: CatalogTrack[];
  createdAt: number;
  updatedAt: number;
}

export interface MusicDiscoveryResponse {
  tracks: CatalogTrack[];
  section: MusicSection;
  country: string;
  genre: string;
  sources: string[];
  updatedAt: number;
}

export interface MusicSearchResponse {
  tracks: CatalogTrack[];
  query: string;
  category: string;
  country: string;
  sources: string[];
  updatedAt: number;
}
