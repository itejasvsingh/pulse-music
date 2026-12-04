export type TrackSource = "saavn" | "youtube";

export interface Track {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  image: string;
  duration: number; // seconds
  streamUrl?: string;
}

export type RepeatMode = "off" | "all" | "one";
