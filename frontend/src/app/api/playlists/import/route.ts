import { NextRequest, NextResponse } from "next/server";
import {
  getYouTubePlaylistMetadata,
  searchSaavn,
  searchYouTube,
} from "@/lib/music-providers";
import {
  parsePlaylistUrl,
  pickStrictTrackMatch,
} from "@/lib/playlist-import";
import { fetchPublicSpotifyPlaylist } from "@/lib/spotify-public";
import type { Track } from "@/lib/types";

export const maxDuration = 60;

interface SpotifyTokenCache {
  token: string;
  expiresAt: number;
}

let spotifyTokenCache: SpotifyTokenCache | null = null;

async function getSpotifyToken(): Promise<string> {
  if (spotifyTokenCache && Date.now() < spotifyTokenCache.expiresAt - 30_000) {
    return spotifyTokenCache.token;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new Error("SPOTIFY_NOT_CONFIGURED");
  }

  const creds = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${creds}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    throw new Error(`Spotify auth failed (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  spotifyTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

interface SourceTrackMeta {
  title: string;
  artist: string;
  duration: number;
}

async function fetchSpotifyPlaylist(
  playlistId: string
): Promise<{ name: string; tracks: SourceTrackMeta[] }> {
  const token = await getSpotifyToken();
  const headers = { Authorization: `Bearer ${token}` };

  const metaRes = await fetch(
    `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}?fields=name,tracks(items(track(name,duration_ms,artists(name))),next)`,
    { headers, signal: AbortSignal.timeout(12_000) }
  );

  if (metaRes.status === 404 || metaRes.status === 403) {
    throw new Error(
      "Spotify playlist is private, unavailable, or region-locked."
    );
  }
  if (!metaRes.ok) {
    throw new Error(`Spotify API error (HTTP ${metaRes.status})`);
  }

  interface SpotifyPage {
    items?: Array<{
      track?: {
        name?: string;
        duration_ms?: number;
        artists?: Array<{ name?: string }>;
      } | null;
    }>;
    next?: string | null;
  }

  const first = (await metaRes.json()) as {
    name?: string;
    tracks?: SpotifyPage;
  };

  const collected: SourceTrackMeta[] = [];
  const pushPage = (page?: SpotifyPage) => {
    for (const item of page?.items ?? []) {
      const t = item.track;
      if (!t?.name) continue;
      const artist =
        (t.artists ?? [])
          .map((a) => a.name ?? "")
          .filter(Boolean)
          .join(", ") || "Unknown";
      collected.push({
        title: t.name,
        artist,
        duration: Math.round((t.duration_ms ?? 0) / 1000),
      });
    }
  };

  pushPage(first.tracks);
  let nextUrl = first.tracks?.next ?? null;
  let pages = 1;
  while (nextUrl && pages < 5 && collected.length < 150) {
    const pageRes = await fetch(nextUrl, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!pageRes.ok) break;
    const pageData = (await pageRes.json()) as SpotifyPage;
    pushPage(pageData);
    nextUrl = pageData.next ?? null;
    pages += 1;
  }

  return {
    name: first.name?.trim() || "Imported Spotify Playlist",
    tracks: collected.slice(0, 150),
  };
}

async function resolveSingleTrack(meta: SourceTrackMeta): Promise<Track | null> {
  const q = `${meta.title} ${meta.artist}`.trim();
  try {
    const saavnCandidates = await searchSaavn(q, 6);
    const saavnMatch = pickStrictTrackMatch(
      saavnCandidates,
      meta.title,
      meta.artist,
      meta.duration
    );
    if (saavnMatch) return saavnMatch;
  } catch {
    // Fall through to YouTube search
  }

  try {
    const ytCandidates = await searchYouTube(q, "music_songs");
    const ytMatch = pickStrictTrackMatch(
      ytCandidates,
      meta.title,
      meta.artist,
      meta.duration
    );
    if (ytMatch) return ytMatch;
  } catch {
    // Unmatched
  }

  return null;
}

export async function POST(request: NextRequest) {
  let rawUrl = "";
  try {
    const body = (await request.json()) as { url?: unknown };
    rawUrl = typeof body?.url === "string" ? body.url.trim() : "";
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = parsePlaylistUrl(rawUrl);
  if (!parsed) {
    return NextResponse.json(
      {
        error:
          "Please paste a valid public Spotify or YouTube Music playlist URL.",
      },
      { status: 400 }
    );
  }

  try {
    let playlistName = "Imported Playlist";
    let sourceTracks: SourceTrackMeta[] = [];

    if (parsed.provider === "spotify") {
      try {
        const sp = await fetchSpotifyPlaylist(parsed.id);
        playlistName = sp.name;
        sourceTracks = sp.tracks;
      } catch (spErr) {
        if (spErr instanceof Error && spErr.message === "SPOTIFY_NOT_CONFIGURED") {
          const pub = await fetchPublicSpotifyPlaylist(parsed.id);
          playlistName = pub.title;
          sourceTracks = pub.tracks;
        } else {
          throw spErr;
        }
      }
    } else {
      const yt = await getYouTubePlaylistMetadata(parsed.id);
      playlistName = yt.name;
      sourceTracks = yt.tracks.slice(0, 150).map((t) => ({
        title: t.title,
        artist: t.artist,
        duration: t.duration,
      }));
    }

    if (sourceTracks.length === 0) {
      return NextResponse.json(
        {
          error:
            "Playlist is empty, private, or could not be read. Make sure it is public.",
        },
        { status: 404 }
      );
    }

    const matchedOrdered: Array<Track | null> = new Array(
      sourceTracks.length
    ).fill(null);
    let cursor = 0;
    const worker = async () => {
      while (cursor < sourceTracks.length) {
        const idx = cursor++;
        matchedOrdered[idx] = await resolveSingleTrack(sourceTracks[idx]);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);

    const matched: Track[] = [];
    const seenIds = new Set<string>();
    const unmatched: Array<{ title: string; artist: string }> = [];

    for (let i = 0; i < sourceTracks.length; i++) {
      const m = matchedOrdered[i];
      if (m && !seenIds.has(m.id)) {
        seenIds.add(m.id);
        matched.push(m);
      } else if (!m) {
        unmatched.push({
          title: sourceTracks[i].title,
          artist: sourceTracks[i].artist,
        });
      }
    }

    return NextResponse.json({ playlistName, matched, unmatched });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to import playlist";
    if (msg === "SPOTIFY_NOT_CONFIGURED") {
      return NextResponse.json(
        {
          error:
            "Spotify import is not configured on this server (missing SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET).",
        },
        { status: 501 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
