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
  fallbackTrack?: Track;
  bpm?: number;
  musicalKey?: string;
}

export interface PlaylistFolder {
  id: string;
  name: string;
  createdAt: number;
}

export type LibraryPinType = "playlist" | "album" | "artist";

export interface LibraryPin {
  id: string;
  type: LibraryPinType;
  title: string;
  subtitle?: string;
  image?: string;
  source?: TrackSource;
  pinnedAt: number;
}

export interface PlayHistoryEvent {
  id?: number;
  trackId: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  playedAt: number;
  monthKey: string;
}

export interface TopTrackStat {
  track: Track;
  playCount: number;
  lastPlayedAt: number;
}

export interface TopArtistStat {
  artist: string;
  playCount: number;
  image: string;
}

export interface ListeningStatsSummary {
  monthKey: string;
  monthlyTopTracks: TopTrackStat[];
  allTimeTopTracks: TopTrackStat[];
  monthlyTopArtists: TopArtistStat[];
  allTimeTopArtists: TopArtistStat[];
  onRepeatTracks: Track[];
}

export type RepeatMode = "off" | "all" | "one";
export type ThemeMode = "system" | "light" | "dark";

export type EqPresetId = "flat" | "bass" | "treble" | "vocal" | "rock" | "electronic" | "classical" | "pop";

export type SleepTimerState =
  | { mode: "minutes"; endsAt: number }
  | { mode: "end_of_track" }
  | null;

export interface CloudPlaylist {
  id: string;
  name: string;
  createdAt: number;
  trackCount?: number;
  coverImage?: string;
  ownerUid?: string;
  excludeFromTaste?: boolean;
  folderId?: string;
}

export interface CloudPlaylistTrack {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  addedAt: number;
  order?: number;
}

export interface CloudDownloadManifest {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number;
  downloadedAt: number;
  sizeBytes: number;
}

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
