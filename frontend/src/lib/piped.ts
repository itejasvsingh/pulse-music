export interface PipedAudioStream {
  url?: string;
  mimeType?: string;
  bitrate?: number;
}

export function selectBestPipedAudioStream(
  audioStreams?: PipedAudioStream[]
): string {
  const streams = audioStreams ?? [];
  const mp4Streams = streams
    .filter(
      (s) =>
        Boolean(s.url) &&
        typeof s.mimeType === "string" &&
        s.mimeType.toLowerCase().includes("audio/mp4")
    )
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

  const best = mp4Streams[0];
  if (!best?.url) {
    throw new Error("No iOS-compatible audio/mp4 stream found on Piped");
  }
  return best.url;
}
