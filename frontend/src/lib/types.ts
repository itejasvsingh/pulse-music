export type TrackSource = "saavn" | "youtube";
export type SaavnQuality = "160kbps" | "320kbps";

export interface Track {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number; // seconds
  streamUrl?: string;
  streamUrl160?: string;
  streamUrl320?: string;
}

export type RepeatMode = "off" | "all" | "one";
export type ThemeMode = "system" | "light" | "dark";

export interface DeezerTrack {
  deezerId: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  image: string;
  duration: number;
}

export interface DeezerArtist {
  id: string;
  name: string;
  image: string;
}

export interface DeezerGenre {
  id: string;
  name: string;
  image: string;
}

export interface DeezerAlbum {
  id: string;
  title: string;
  image: string;
  releaseDate?: string;
}

export interface DiscoverAlbum {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  year?: string;
  source: "saavn";
}

export interface DiscoverPlaylist {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  songCount?: number;
  source: "saavn";
}

export interface DiscoverArtist {
  id: string;
  name: string;
  image: string;
  role?: string;
}

export interface DiscoverCategory {
  id: string;
  params?: string;
  name: string;
}

export interface DiscoverHomeFeed {
  trendingSongs: Track[];
  trendingAlbums: DiscoverAlbum[];
  topCharts: DiscoverPlaylist[];
  trendingArtists: DiscoverArtist[];
  categories: DiscoverCategory[];
  stale?: boolean;
}

export interface DiscoverCollectionDetail {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  year?: string;
  type: "album" | "playlist";
  tracks: Track[];
}
