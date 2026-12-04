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
