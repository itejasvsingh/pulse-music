import type {
  ListeningStatsSummary,
  PlayHistoryEvent,
  TopArtistStat,
  TopTrackStat,
  Track,
} from "./types.ts";

export const PLAY_LOG_THRESHOLD_SECONDS = 30;

export function shouldLogPlayEvent(
  elapsedSeconds: number,
  alreadyLoggedForSession: boolean
): boolean {
  return (
    !alreadyLoggedForSession &&
    Number.isFinite(elapsedSeconds) &&
    elapsedSeconds > PLAY_LOG_THRESHOLD_SECONDS
  );
}

export function formatMonthKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function aggregateTracks(
  events: PlayHistoryEvent[],
  limitCount: number
): TopTrackStat[] {
  const map = new Map<string, TopTrackStat>();
  for (const ev of events) {
    const existing = map.get(ev.trackId);
    if (existing) {
      existing.playCount += 1;
      if (ev.playedAt > existing.lastPlayedAt) {
        existing.lastPlayedAt = ev.playedAt;
      }
    } else {
      map.set(ev.trackId, {
        track: {
          id: ev.trackId,
          source: ev.source,
          title: ev.title,
          artist: ev.artist,
          album: ev.album,
          image: ev.image,
          duration: ev.duration,
        },
        playCount: 1,
        lastPlayedAt: ev.playedAt,
      });
    }
  }
  return [...map.values()]
    .sort(
      (a, b) =>
        b.playCount - a.playCount || b.lastPlayedAt - a.lastPlayedAt
    )
    .slice(0, limitCount);
}

function aggregateArtists(
  events: PlayHistoryEvent[],
  limitCount: number
): TopArtistStat[] {
  const map = new Map<string, TopArtistStat>();
  for (const ev of events) {
    const primary = ev.artist.split(",")[0]?.trim() || ev.artist.trim();
    if (!primary) continue;
    const key = primary.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.playCount += 1;
      if (!existing.image && ev.image) existing.image = ev.image;
    } else {
      map.set(key, {
        artist: primary,
        playCount: 1,
        image: ev.image,
      });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.playCount - a.playCount)
    .slice(0, limitCount);
}

export function computeListeningStats(
  events: PlayHistoryEvent[],
  excludedTrackIds: Set<string> = new Set(),
  nowMs = 0
): ListeningStatsSummary {
  const monthKey = formatMonthKey(nowMs);
  const eligible = events.filter(
    (ev) => ev.trackId && !excludedTrackIds.has(ev.trackId)
  );
  const monthlyEvents = eligible.filter((ev) => ev.monthKey === monthKey);
  const recentWindowMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  const recentEvents = eligible.filter((ev) => ev.playedAt >= recentWindowMs);

  const onRepeatTracks: Track[] = aggregateTracks(
    recentEvents.length > 0 ? recentEvents : eligible,
    25
  )
    .filter((entry) => entry.playCount >= 2)
    .map((entry) => entry.track);

  return {
    monthKey,
    monthlyTopTracks: aggregateTracks(monthlyEvents, 10),
    allTimeTopTracks: aggregateTracks(eligible, 10),
    monthlyTopArtists: aggregateArtists(monthlyEvents, 8),
    allTimeTopArtists: aggregateArtists(eligible, 8),
    onRepeatTracks,
  };
}
