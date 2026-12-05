"use client";

import type { User } from "firebase/auth";
import {
  ArrowLeft,
  ArrowUpLeft,
  Check,
  ChevronRight,
  Cloud,
  CloudDownload,
  Compass,
  Download,
  HardDrive,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  SkipForward,
  Trash2,
  User as UserIcon,
  WifiOff,
  X,
} from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountModal } from "@/components/AccountModal";
import { ArtistView } from "@/components/ArtistView";
import { HomeFeed } from "@/components/HomeFeed";
import { ImportPlaylistModal } from "@/components/ImportPlaylistModal";
import { NowPlayingSheet, type SleepTimerState } from "@/components/NowPlayingSheet";
import { PlaylistPickerModal } from "@/components/PlaylistPickerModal";
import { TrackRow } from "@/components/TrackRow";
import {
  runBulkDownload,
  type BulkDownloadProgress,
} from "@/lib/bulkDownload";
import { db, recordRecentlyPlayed, toTrack } from "@/lib/db";
import {
  addCloudPlaylistTrack,
  createCloudPlaylist,
  deleteCloudDownloadManifest,
  deleteCloudPlaylist,
  getCloudLibrarySnapshot,
  importCloudLibrary,
  mergeLocalLibraryToFirestore,
  removeCloudPlaylistTrack,
  renameCloudPlaylist,
  reorderCloudPlaylistTracks,
  subscribeAuth,
  subscribeCloudDownloadsManifest,
  subscribeCloudLikes,
  subscribeCloudPlaylistTracks,
  subscribeCloudPlaylists,
  toggleCloudLike,
  upsertCloudDownloadManifest,
  type CloudDownloadManifest,
  type CloudLikedTrack,
  type CloudPlaylist,
  type CloudPlaylistTrack,
} from "@/lib/firebase";
import { formatBytes } from "@/lib/format";
import { isExactTrackMatch } from "@/lib/matcher";
import {
  downloadTrackForOffline,
  evictCachedStreamUrl,
  fetchYouTubeRenderStreamUrl,
  prefetchStreamUrl,
  resolveDeezerTrack,
  resolvePlayableAudio,
} from "@/lib/offline";
import type { DeezerTrack, RepeatMode, SaavnQuality, ThemeMode, Track } from "@/lib/types";
import { useLiveQuery } from "@/lib/useLiveQuery";

type TabId = "discover" | "downloads" | "likes" | "playlists";

const SUGGEST_CACHE_TTL_MS = 10 * 60 * 1000;
const SUGGEST_CACHE_MAX = 100;
const suggestCache = new Map<
  string,
  { suggestions: string[]; expiresAt: number }
>();

export default function PulseApp() {
  const [activeTab, setActiveTab] = useState<TabId>("discover");

  // Discover state
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Home / Deezer state
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [unavailableDeezerIds, setUnavailableDeezerIds] = useState<Set<string>>(
    () => new Set()
  );
  const [resolvingDeezerId, setResolvingDeezerId] = useState<string | null>(
    null
  );
  const deezerMetaByIdRef = useRef<Map<string, DeezerTrack>>(new Map());

  // Playlists tab state
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<
    string | number | null
  >(null);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [editingPlaylistName, setEditingPlaylistName] = useState<string | null>(
    null
  );
  const [pickerTrack, setPickerTrack] = useState<Track | null>(null);
  const [importPlaylistOpen, setImportPlaylistOpen] = useState(false);

  // Firebase Auth & Cloud state
  const [user, setUser] = useState<User | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [cloudLikes, setCloudLikes] = useState<CloudLikedTrack[]>([]);
  const [cloudPlaylists, setCloudPlaylists] = useState<CloudPlaylist[]>([]);
  const [cloudPlaylistTracks, setCloudPlaylistTracks] = useState<
    CloudPlaylistTrack[]
  >([]);
  const [cloudDownloads, setCloudDownloads] = useState<CloudDownloadManifest[]>(
    []
  );
  const [restoringDownloads, setRestoringDownloads] = useState(false);

  // Download progress state: trackId -> 0..100
  const [downloadProgress, setDownloadProgress] = useState<
    Record<string, number>
  >({});
  const [downloadStatus, setDownloadStatus] = useState<Record<string, string>>(
    {}
  );
  const [downloadErrors, setDownloadErrors] = useState<Record<string, boolean>>(
    {}
  );
  const [bulkProgress, setBulkProgress] = useState<BulkDownloadProgress | null>(
    null
  );
  const bulkControllerRef = useRef<AbortController | null>(null);
  const downloadQueueRef = useRef<Track[]>([]);
  const activeDownloadsRef = useRef<number>(0);
  const downloadControllersRef = useRef<Map<string, AbortController>>(
    new Map()
  );
  const pumpDownloadQueueRef = useRef<() => void>(() => {});
  const [toast, setToast] = useState<string | null>(null);

  // Player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const preloadCleanupRef = useRef<(() => void) | null>(null);
  const playTapTimeRef = useRef<number | null>(null);
  const sessionRestoredRef = useRef<boolean>(false);
  const userPausedRef = useRef<boolean>(false);
  const wasInterruptedRef = useRef<boolean>(false);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const playReqSeqRef = useRef<number>(0);
  const searchSeqRef = useRef<number>(0);
  const searchControllerRef = useRef<AbortController | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingTrack, setIsLoadingTrack] = useState(false);
  const [isOfflinePlayback, setIsOfflinePlayback] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [saavnQuality, setSaavnQuality] = useState<SaavnQuality>("160kbps");
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "system";
    try {
      const saved = localStorage.getItem("pulse_theme");
      if (saved === "light" || saved === "dark" || saved === "system") {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return "system";
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [showA2hsHint, setShowA2hsHint] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof navigator === "undefined") {
      return false;
    }
    try {
      if (localStorage.getItem("pulse_a2hs_dismissed") === "1") return false;
      const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((navigator as { standalone?: boolean }).standalone);
      return isIos && !isStandalone;
    } catch {
      return false;
    }
  });
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [ytEmbedTrack, setYtEmbedTrack] = useState<Track | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>(null);
  const [autoPlayRadio, setAutoPlayRadio] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    try {
      const saved = window.localStorage.getItem("pulse_autoplay_radio");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [storageEstimate, setStorageEstimate] = useState<{
    usage: number;
    quota: number;
  } | null>(null);
  const activeFallbackUrlRef = useRef<string | null>(null);
  const ytRetryStageRef = useRef<Record<string, number>>({});
  const prefetchedNextForRef = useRef<string>("");
  const restoredResumePosRef = useRef<number>(0);
  const offlineIdSetRef = useRef<Set<string>>(new Set());
  const searchCacheRef = useRef<
    Map<string, { tracks: Track[]; expiresAt: number }>
  >(new Map());
  const saavnQualityRef = useRef<SaavnQuality>(saavnQuality);
  const sleepTimerRef = useRef<SleepTimerState>(null);
  const playbackRateRef = useRef<number>(1);
  const autoPlayRadioRef = useRef<boolean>(autoPlayRadio);
  const queueRef = useRef<Track[]>(queue);
  const queueIndexRef = useRef<number>(queueIndex);
  const repeatModeRef = useRef<RepeatMode>(repeatMode);
  const shuffleRef = useRef<boolean>(shuffle);

  // Live IndexedDB queries
  const likedRecords = useLiveQuery(
    () => db.likedTracks.orderBy("addedAt").reverse().toArray(),
    [],
    []
  );
  const playlists = useLiveQuery(
    () => db.playlists.orderBy("createdAt").reverse().toArray(),
    [],
    []
  );
  const allPlaylistTracks = useLiveQuery(
    () => db.playlistTracks.orderBy("addedAt").reverse().toArray(),
    [],
    []
  );
  const offlineRecords = useLiveQuery(
    () => db.offlineMeta.orderBy("downloadedAt").reverse().toArray(),
    [],
    []
  );
  const offlineRecordsRef = useRef(offlineRecords);
  const recentRecords = useLiveQuery(
    () => db.recentlyPlayed.orderBy("playedAt").reverse().toArray(),
    [],
    []
  );
  const recentlyPlayed = useMemo(
    () => recentRecords.map(toTrack),
    [recentRecords]
  );

  const activeLikes: Track[] = useMemo(
    () => (user ? cloudLikes : likedRecords.map(toTrack)),
    [user, cloudLikes, likedRecords]
  );

  const activePlaylists = useMemo(
    () => (user ? cloudPlaylists : playlists),
    [user, cloudPlaylists, playlists]
  );

  const likedIdSet = useMemo(
    () => new Set(activeLikes.map((r) => r.id)),
    [activeLikes]
  );
  const offlineIdSet = useMemo(
    () => new Set(offlineRecords.map((r) => r.id)),
    [offlineRecords]
  );
  const searchResultsView = useMemo(() => {
    if (searchResults.length === 0 || offlineRecords.length === 0) {
      return searchResults;
    }
    const byId = new Map(offlineRecords.map((r) => [r.id, r]));
    return searchResults.map((track) => {
      const exactById = byId.get(track.id);
      if (exactById) return toTrack(exactById);
      if (track.duration > 0) {
        const match = offlineRecords.find(
          (rec) => rec.duration > 0 && isExactTrackMatch(rec, track)
        );
        if (match) return toTrack(match);
      }
      return track;
    });
  }, [searchResults, offlineRecords]);
  const missingManifestTracks = useMemo(
    () =>
      user
        ? cloudDownloads.filter((d) => !offlineIdSet.has(d.id))
        : [],
    [user, cloudDownloads, offlineIdSet]
  );
  const totalOfflineBytes = useMemo(
    () => offlineRecords.reduce((sum, r) => sum + (r.sizeBytes || 0), 0),
    [offlineRecords]
  );

  const currentTrack =
    queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  useEffect(() => {
    currentTrackRef.current = currentTrack;
    offlineIdSetRef.current = offlineIdSet;
    offlineRecordsRef.current = offlineRecords;
    saavnQualityRef.current = saavnQuality;
    sleepTimerRef.current = sleepTimer;
    playbackRateRef.current = playbackRate;
    autoPlayRadioRef.current = autoPlayRadio;
    queueRef.current = queue;
    queueIndexRef.current = queueIndex;
    repeatModeRef.current = repeatMode;
    shuffleRef.current = shuffle;
  }, [
    currentTrack,
    offlineIdSet,
    offlineRecords,
    saavnQuality,
    sleepTimer,
    playbackRate,
    autoPlayRadio,
    queue,
    queueIndex,
    repeatMode,
    shuffle,
  ]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (
      typeof navigator === "undefined" ||
      !navigator.storage ||
      typeof navigator.storage.estimate !== "function"
    ) {
      return;
    }
    navigator.storage
      .estimate()
      .then((est) => {
        if (typeof est.usage === "number" && typeof est.quota === "number" && est.quota > 0) {
          setStorageEstimate({ usage: est.usage, quota: est.quota });
        }
      })
      .catch(() => {});
  }, [offlineRecords.length]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  // Apply dark class on <html> and update theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = () => {
      const isDark =
        themeMode === "dark" || (themeMode === "system" && mq.matches);
      root.classList.toggle("dark", isDark);
      const metas = document.querySelectorAll('meta[name="theme-color"]');
      metas.forEach((m) =>
        m.setAttribute("content", isDark ? "#09090b" : "#ffffff")
      );
    };

    apply();
    try {
      localStorage.setItem("pulse_theme", themeMode);
    } catch {
      // Ignore storage errors
    }
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [themeMode]);

  // Track online/offline status for unobtrusive offline banner
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Subscribe to Firebase Auth
  useEffect(() => {
    return subscribeAuth((fbUser) => {
      setUser(fbUser);
      setSelectedPlaylistId(null);
    });
  }, []);

  // On sign-in: merge local Dexie library once (persisted in IndexedDB), then listen to Firestore
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;

    mergeLocalLibraryToFirestore(uid)
      .then((didMerge) => {
        if (didMerge) {
          showToast("Local library synced to cloud");
        }
      })
      .catch(() => {
        showToast("Could not sync local library to cloud");
      });

    const unsubLikes = subscribeCloudLikes(uid, setCloudLikes);
    const unsubPlaylists = subscribeCloudPlaylists(uid, setCloudPlaylists);
    const unsubDownloads = subscribeCloudDownloadsManifest(
      uid,
      setCloudDownloads
    );

    return () => {
      unsubLikes();
      unsubPlaylists();
      unsubDownloads();
    };
  }, [user, showToast]);

  useEffect(() => {
    if (!user || typeof selectedPlaylistId !== "string") return;
    return subscribeCloudPlaylistTracks(
      user.uid,
      selectedPlaylistId,
      setCloudPlaylistTracks
    );
  }, [user, selectedPlaylistId]);

  const findOfflineMatchForDeezer = useCallback(
    (dt: DeezerTrack): Track | null => {
      for (const rec of offlineRecordsRef.current) {
        if (rec.duration > 0 && dt.duration > 0 && isExactTrackMatch(rec, dt)) {
          return toTrack(rec);
        }
      }
      return null;
    },
    []
  );

  // Search handler with AbortController + sequence guard + 10-min in-memory cache
  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const cacheKey = trimmed.toLowerCase();
    const cached = searchCacheRef.current.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      searchControllerRef.current?.abort();
      setShowSuggestions(false);
      setSearchError(null);
      setSearching(false);
      setSearchResults(cached.tracks);
      return;
    }

    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    const seq = ++searchSeqRef.current;

    setShowSuggestions(false);
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(
        `/api/music/search?q=${encodeURIComponent(trimmed)}&source=all`,
        { signal: controller.signal }
      );
      const data = await res.json();
      if (seq !== searchSeqRef.current) return;
      if (!res.ok) {
        throw new Error(data?.error || "Search failed");
      }
      const tracks: Track[] = data.tracks ?? [];
      const cache = searchCacheRef.current;
      const now = Date.now();
      for (const [k, v] of cache) {
        if (now >= v.expiresAt) cache.delete(k);
      }
      if (cache.size >= 30) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
      }
      cache.set(cacheKey, { tracks, expiresAt: now + 10 * 60 * 1000 });
      setSearchResults(tracks);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (seq !== searchSeqRef.current) return;
      setSearchError(
        err instanceof Error ? err.message : "Could not search tracks"
      );
    } finally {
      if (seq === searchSeqRef.current) {
        setSearching(false);
      }
    }
  }, []);

  // Live debounced autocomplete suggestions (350ms, 10-min module cache)
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      const id = setTimeout(() => setSuggestions(cached.suggestions), 0);
      return () => clearTimeout(id);
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/music/suggest?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        const items = data.suggestions ?? [];
        const now = Date.now();
        for (const [k, v] of suggestCache) {
          if (now >= v.expiresAt) suggestCache.delete(k);
        }
        if (suggestCache.size >= SUGGEST_CACHE_MAX) {
          const oldestKey = suggestCache.keys().next().value;
          if (oldestKey !== undefined) suggestCache.delete(oldestKey);
        }
        suggestCache.set(cacheKey, {
          suggestions: items,
          expiresAt: now + SUGGEST_CACHE_TTL_MS,
        });
        setSuggestions(items);
      } catch {
        // Ignore aborted or offline suggestion requests
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const SILENT_WAV =
    "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

  const unlockAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.src) {
      audio.src = SILENT_WAV;
      audio.play().catch(() => {});
    }
  }, []);

  // Core audio loader with sequence counter to prevent track-switch races and blob leaks
  const loadAndPlayIndex = useCallback(
    async (list: Track[], index: number, resumeAtSeconds?: number) => {
      let track = list[index];
      const audio = audioRef.current;
      if (!track || !audio) return;

      const reqId = ++playReqSeqRef.current;
      if (playTapTimeRef.current === null) {
        playTapTimeRef.current = performance.now();
      }
      setIsLoadingTrack(true);
      setCurrentTime(
        resumeAtSeconds && resumeAtSeconds > 0 ? resumeAtSeconds : 0
      );
      setDuration(track.duration || 0);

      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }

      let resumeCleanup: (() => void) | null = null;

      try {
        setYtEmbedTrack(null);
        userPausedRef.current = false;
        wasInterruptedRef.current = false;

        // Lazy-resolve Deezer metadata tracks on demand (preferring local offline copies)
        if (track.id.startsWith("dz:")) {
          const dt = deezerMetaByIdRef.current.get(track.id);
          if (!dt) throw new Error("Track not available");
          const offlineMatch = findOfflineMatchForDeezer(dt);
          if (offlineMatch) {
            track = offlineMatch;
            setQueue((prev) => {
              const next = [...prev];
              if (next[index]?.id === `dz:${dt.deezerId}`) {
                next[index] = offlineMatch;
              }
              return next;
            });
          } else {
            setResolvingDeezerId(dt.deezerId);
            const resolvedTrack = await resolveDeezerTrack(dt);
            if (reqId === playReqSeqRef.current) {
              setResolvingDeezerId(null);
            }
            if (!resolvedTrack) {
              setUnavailableDeezerIds((prev) => new Set(prev).add(dt.deezerId));
              throw new Error(`"${dt.title}" is not available`);
            }
            track = resolvedTrack;
            setQueue((prev) => {
              const next = [...prev];
              if (next[index]?.id === `dz:${dt.deezerId}`) {
                next[index] = resolvedTrack;
              }
              return next;
            });
          }
        }

        const resolved = await resolvePlayableAudio(track, saavnQuality);
        if (reqId !== playReqSeqRef.current) {
          resolved.cleanup();
          return;
        }
        cleanupRef.current = resolved.cleanup;
        activeFallbackUrlRef.current = resolved.fallbackUrl ?? null;
        ytRetryStageRef.current[track.id] = 0;
        prefetchedNextForRef.current = "";
        setIsOfflinePlayback(resolved.isOffline);
        audio.src = resolved.url;
        audio.playbackRate = playbackRateRef.current;
        audio.load();
        if (resumeAtSeconds && resumeAtSeconds > 0) {
          const applyResumeSeek = () => {
            if (reqId !== playReqSeqRef.current) return;
            const dur = audio.duration;
            const target =
              Number.isFinite(dur) && dur > 0
                ? Math.min(resumeAtSeconds, dur)
                : resumeAtSeconds;
            audio.currentTime = target;
          };
          if (audio.readyState >= 1) {
            applyResumeSeek();
          } else {
            const onLoaded = () => {
              resumeCleanup?.();
              applyResumeSeek();
            };
            const onErr = () => {
              resumeCleanup?.();
            };
            resumeCleanup = () => {
              audio.removeEventListener("loadedmetadata", onLoaded);
              audio.removeEventListener("error", onErr);
              resumeCleanup = null;
            };
            audio.addEventListener("loadedmetadata", onLoaded, { once: true });
            audio.addEventListener("error", onErr, { once: true });
          }
        }
        await audio.play();
        if (reqId !== playReqSeqRef.current) {
          resumeCleanup?.();
          return;
        }
        setIsPlaying(true);
        recordRecentlyPlayed(track).catch(() => {});
      } catch (err) {
        resumeCleanup?.();
        if (reqId !== playReqSeqRef.current) return;
        setResolvingDeezerId(null);
        if (track.source === "youtube" && !track.id.startsWith("dz:")) {
          userPausedRef.current = true;
          wasInterruptedRef.current = false;
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
          setYtEmbedTrack(track);
          setIsPlaying(true);
          showToast("Playing in YouTube player: works only while the screen is on.");
        } else {
          setIsPlaying(false);
          const msg =
            err instanceof Error ? err.message : "Unable to play this track";
          showToast(msg);
        }
      } finally {
        if (reqId === playReqSeqRef.current) {
          setIsLoadingTrack(false);
        }
      }
    },
    [findOfflineMatchForDeezer, saavnQuality, showToast]
  );

  const deezerToPlaceholder = useCallback((dt: DeezerTrack): Track => {
    const key = `dz:${dt.deezerId}`;
    deezerMetaByIdRef.current.set(key, dt);
    return {
      id: key,
      source: "saavn", // placeholder until resolved
      title: dt.title,
      artist: dt.artist,
      album: dt.album,
      image: dt.image,
      duration: dt.duration,
    };
  }, []);

  const handlePlayDeezerTrack = useCallback(
    async (dt: DeezerTrack, list: DeezerTrack[], index: number) => {
      playTapTimeRef.current = performance.now();
      unlockAudio();
      const mapped = list.map(deezerToPlaceholder);
      setQueue(mapped);
      setQueueIndex(index);
      setIsLoadingTrack(true);
      await loadAndPlayIndex(mapped, index);
    },
    [deezerToPlaceholder, loadAndPlayIndex, unlockAudio]
  );

  const handlePlayAllDeezer = useCallback(
    async (list: DeezerTrack[], doShuffle: boolean) => {
      if (list.length === 0) return;
      playTapTimeRef.current = performance.now();
      unlockAudio();
      let ordered = list.map(deezerToPlaceholder);
      if (doShuffle) {
        ordered = [...ordered].sort(() => Math.random() - 0.5);
      }
      setShuffle(doShuffle);
      setQueue(ordered);
      setQueueIndex(0);
      setIsLoadingTrack(true);
      await loadAndPlayIndex(ordered, 0);
    },
    [deezerToPlaceholder, loadAndPlayIndex, unlockAudio]
  );

  // Play single track (optimistic mini-player + background radio fetch)
  const playTrackWithRadio = useCallback(
    async (track: Track) => {
      playTapTimeRef.current = performance.now();
      unlockAudio();
      const initialQueue = [track];
      setQueue(initialQueue);
      setQueueIndex(0);
      setIsLoadingTrack(true);
      await loadAndPlayIndex(initialQueue, 0);

      // Populate related tracks in the background only if online and not already downloaded
      if (
        !offlineIdSetRef.current.has(track.id) &&
        typeof navigator !== "undefined" &&
        navigator.onLine
      ) {
        try {
          const res = await fetch(
            `/api/music/related?id=${encodeURIComponent(track.id)}&source=${track.source}`
          );
          if (res.ok) {
            const data = (await res.json()) as { tracks?: Track[] };
            const related = (data.tracks ?? []).filter((t) => t.id !== track.id);
            if (related.length > 0) {
              setQueue((prev) => {
                // Only append if user is still on the same seed track
                if (prev[0]?.id !== track.id) return prev;
                return [prev[0], ...related];
              });
            }
          }
        } catch {
          // Ignore related queue failure when offline or rate-limited
        }
      }
    },
    [loadAndPlayIndex, unlockAudio]
  );

  // Play an explicit list (Likes, Downloads, Playlist)
  const playTrackList = useCallback(
    async (tracks: Track[], startIndex = 0) => {
      if (tracks.length === 0) return;
      playTapTimeRef.current = performance.now();
      unlockAudio();
      setQueue(tracks);
      setQueueIndex(startIndex);
      setIsLoadingTrack(true);
      await loadAndPlayIndex(tracks, startIndex);
    },
    [loadAndPlayIndex, unlockAudio]
  );

  const handlePlayNext = useCallback(
    (track: Track) => {
      if (queue.length === 0 || queueIndex < 0) {
        playTrackWithRadio(track);
        return;
      }
      setQueue((prev) => {
        const next = [...prev];
        next.splice(queueIndex + 1, 0, track);
        return next;
      });
      showToast(`Playing "${track.title}" next`);
    },
    [playTrackWithRadio, queue.length, queueIndex, showToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      if (queue.length === 0 || queueIndex < 0) {
        playTrackWithRadio(track);
        return;
      }
      setQueue((prev) => [...prev, track]);
      showToast(`Added "${track.title}" to queue`);
    },
    [playTrackWithRadio, queue.length, queueIndex, showToast]
  );

  const sendYtCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = ytIframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*"
    );
  }, []);

  useEffect(() => {
    if (!sleepTimer || sleepTimer.mode !== "minutes") return;
    const id = setInterval(() => {
      if (Date.now() >= sleepTimer.endsAt) {
        if (ytEmbedTrack) {
          sendYtCommand("pauseVideo");
        } else {
          userPausedRef.current = true;
          audioRef.current?.pause();
        }
        setIsPlaying(false);
        setSleepTimer(null);
        showToast("Sleep timer paused playback");
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimer, ytEmbedTrack, sendYtCommand, showToast]);

  const handleTogglePlay = useCallback(async () => {
    if (ytEmbedTrack) {
      if (isPlaying) {
        sendYtCommand("pauseVideo");
        setIsPlaying(false);
      } else {
        sendYtCommand("playVideo");
        setIsPlaying(true);
      }
      return;
    }
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      userPausedRef.current = false;
      wasInterruptedRef.current = false;
      if (!audio.src) {
        const resumeAt = restoredResumePosRef.current;
        restoredResumePosRef.current = 0;
        await loadAndPlayIndex(queue, queueIndex, resumeAt);
        return;
      }
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        // Ignore autoplay restrictions
      }
    } else {
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      audio.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, isPlaying, loadAndPlayIndex, queue, queueIndex, sendYtCommand, ytEmbedTrack]);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    if (repeatMode === "one") {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch(() => {});
      }
      return;
    }

    let nextIndex: number;
    if (shuffle && queue.length > 1) {
      do {
        nextIndex = Math.floor(Math.random() * queue.length);
      } while (nextIndex === queueIndex);
    } else {
      nextIndex = queueIndex + 1;
      if (nextIndex >= queue.length) {
        if (repeatMode === "all") {
          nextIndex = 0;
        } else {
          setIsPlaying(false);
          return;
        }
      }
    }

    setQueueIndex(nextIndex);
    loadAndPlayIndex(queue, nextIndex);
  }, [queue, queueIndex, repeatMode, shuffle, loadAndPlayIndex]);

  const handlePrev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    if (queue.length === 0) return;
    const prevIndex = queueIndex > 0 ? queueIndex - 1 : queue.length - 1;
    setQueueIndex(prevIndex);
    loadAndPlayIndex(queue, prevIndex);
  }, [queue, queueIndex, loadAndPlayIndex]);

  const handleSeek = useCallback(
    (time: number) => {
      if (ytEmbedTrack) {
        sendYtCommand("seekTo", [time, true]);
        setCurrentTime(time);
        return;
      }
      const audio = audioRef.current;
      if (!audio) return;
      if (!audio.src) {
        restoredResumePosRef.current = time;
        setCurrentTime(time);
        return;
      }
      audio.currentTime = time;
      setCurrentTime(time);
    },
    [sendYtCommand, ytEmbedTrack]
  );

  // Sync hidden YouTube IFrame player state & progress into Mini-Player
  useEffect(() => {
    if (!ytEmbedTrack) return;
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as {
          event?: string;
          info?: {
            currentTime?: number;
            duration?: number;
            playerState?: number;
          };
        };
        if (msg.event === "infoDelivery" && msg.info) {
          if (typeof msg.info.currentTime === "number") {
            setCurrentTime(msg.info.currentTime);
          }
          if (
            typeof msg.info.duration === "number" &&
            msg.info.duration > 0
          ) {
            setDuration(msg.info.duration);
          }
          if (msg.info.playerState === 1) setIsPlaying(true);
          if (msg.info.playerState === 2) setIsPlaying(false);
          if (msg.info.playerState === 0) handleNext();
        }
      } catch {
        // Ignore non-JSON postMessage events
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [ytEmbedTrack, handleNext]);

  // Audio element event listeners
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => {
      const nowTime = audio.currentTime || 0;
      setCurrentTime(nowTime);

      const active = currentTrackRef.current;
      if (!active || shuffleRef.current || repeatModeRef.current === "one") {
        return;
      }
      const totalDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : active.duration || 0;
      const remaining = totalDur - nowTime;
      if (
        totalDur > 0 &&
        remaining > 0 &&
        remaining <= 45 &&
        prefetchedNextForRef.current !== active.id
      ) {
        const curQueue = queueRef.current;
        const curIdx = queueIndexRef.current;
        const nextIdx =
          curIdx + 1 < curQueue.length
            ? curIdx + 1
            : repeatModeRef.current === "all"
            ? 0
            : -1;
        if (nextIdx >= 0) {
          const nextTrack = curQueue[nextIdx];
          if (
            nextTrack &&
            !nextTrack.id.startsWith("dz:") &&
            !offlineIdSetRef.current.has(nextTrack.id)
          ) {
            prefetchedNextForRef.current = active.id;
            prefetchStreamUrl(nextTrack, saavnQualityRef.current);
          }
        }
      }
    };
    const onLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onPlay = () => {
      wasInterruptedRef.current = false;
      setIsPlaying(true);
    };
    const onPlaying = () => {
      const active = currentTrackRef.current;
      if (playTapTimeRef.current !== null) {
        const elapsed = performance.now() - playTapTimeRef.current;
        console.log(
          `[Pulse] Tap -> first audio (${active?.source ?? "unknown"}, ${
            audio.src.startsWith("blob:") ? "offline" : "network"
          }): ${elapsed.toFixed(0)} ms`
        );
        playTapTimeRef.current = null;
      }
    };
    const onPause = () => {
      if (!userPausedRef.current && !audio.ended) {
        wasInterruptedRef.current = true;
      }
      setIsPlaying(false);
    };
    const onEnded = () => {
      wasInterruptedRef.current = false;
      if (sleepTimerRef.current?.mode === "end_of_track") {
        setSleepTimer(null);
        setIsPlaying(false);
        showToast("Sleep timer paused playback");
        return;
      }

      const curQueue = queueRef.current;
      const curIdx = queueIndexRef.current;
      const active = currentTrackRef.current;
      const isAtEnd =
        repeatModeRef.current === "off" &&
        !shuffleRef.current &&
        curQueue.length > 0 &&
        curIdx >= curQueue.length - 1;

      if (
        isAtEnd &&
        autoPlayRadioRef.current &&
        active &&
        !active.id.startsWith("dz:") &&
        (typeof navigator === "undefined" || navigator.onLine !== false)
      ) {
        const params = new URLSearchParams({
          id: active.id,
          source: active.source,
          title: active.title,
          artist: active.artist,
        });
        void fetch(`/api/music/related?${params.toString()}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { tracks?: Track[] } | null) => {
            const existingIds = new Set(curQueue.map((t) => t.id));
            const newTracks = (data?.tracks ?? []).filter(
              (t) => t?.id && !existingIds.has(t.id)
            );
            if (newTracks.length > 0) {
              const updated = [...curQueue, ...newTracks];
              setQueue(updated);
              setQueueIndex(curQueue.length);
              void loadAndPlayIndex(updated, curQueue.length);
            } else {
              setIsPlaying(false);
            }
          })
          .catch(() => {
            setIsPlaying(false);
          });
        return;
      }

      handleNext();
    };
    const onError = () => {
      if (!audio.currentSrc && !audio.getAttribute("src")) return;
      const active = currentTrackRef.current;
      if (!active) return;
      const stopForYtEmbed = (trackToEmbed: Track) => {
        userPausedRef.current = true;
        wasInterruptedRef.current = false;
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        setYtEmbedTrack(trackToEmbed);
        setIsPlaying(true);
      };
      if (active.source === "youtube") {
        evictCachedStreamUrl(active, saavnQualityRef.current);
        const stage = ytRetryStageRef.current[active.id] ?? 0;

        // 1. If failed on directUrl, retry once using Render /api/relay URL
        if (stage < 1 && activeFallbackUrlRef.current) {
          ytRetryStageRef.current[active.id] = 1;
          const relayUrl = activeFallbackUrlRef.current;
          activeFallbackUrlRef.current = null;
          audio.src = relayUrl;
          audio.load();
          void audio.play().catch(() => {});
          return;
        }

        // 2. Otherwise retry once with Render yt-dlp (?provider=render)
        if (stage < 2) {
          ytRetryStageRef.current[active.id] = 2;
          void fetchYouTubeRenderStreamUrl(active, saavnQualityRef.current).then(
            (renderUrl) => {
              if (renderUrl && currentTrackRef.current?.id === active.id) {
                audio.src = renderUrl;
                audio.load();
                void audio.play().catch(() => {
                  showToast("Playing in YouTube player: works only while the screen is on.");
                  stopForYtEmbed(active);
                });
                return;
              }
              showToast("Playing in YouTube player: works only while the screen is on.");
              stopForYtEmbed(active);
            }
          );
          return;
        }

        showToast("Playing in YouTube player: works only while the screen is on.");
        stopForYtEmbed(active);
      } else {
        setIsPlaying(false);
        showToast("Audio stream failed to load");
      }
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);

    return () => {
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, [handleNext, loadAndPlayIndex, showToast]);

  // Preload the next 2 tracks in the queue (resolving Deezer tracks + warming preloadAudioRef)
  useEffect(() => {
    if (preloadCleanupRef.current) {
      preloadCleanupRef.current();
      preloadCleanupRef.current = null;
    }
    const nextIdx = queueIndex + 1;
    const nextTrack =
      nextIdx >= 0 && nextIdx < queue.length ? queue[nextIdx] : null;
    const secondTrack =
      nextIdx + 1 >= 0 && nextIdx + 1 < queue.length ? queue[nextIdx + 1] : null;
    const preloader = preloadAudioRef.current;
    if (!nextTrack || !preloader) return;

    let cancelled = false;

    const prepare = async () => {
      let target = nextTrack;
      if (target.id.startsWith("dz:")) {
        const dt = deezerMetaByIdRef.current.get(target.id);
        if (!dt) return;
        const offlineMatch = findOfflineMatchForDeezer(dt);
        if (offlineMatch) {
          target = offlineMatch;
          setQueue((prev) => {
            const copy = [...prev];
            if (copy[nextIdx]?.id === `dz:${dt.deezerId}`) {
              copy[nextIdx] = offlineMatch;
            }
            return copy;
          });
        } else {
          const resolvedTrack = await resolveDeezerTrack(dt);
          if (cancelled) return;
          if (!resolvedTrack) {
            setUnavailableDeezerIds((prev) => new Set(prev).add(dt.deezerId));
            return;
          }
          target = resolvedTrack;
          setQueue((prev) => {
            const copy = [...prev];
            if (copy[nextIdx]?.id === `dz:${dt.deezerId}`) {
              copy[nextIdx] = resolvedTrack;
            }
            return copy;
          });
        }
      }

      // Avoid eager YouTube API prefetch on rapid skip; onTimeUpdate prefetches <= 45s before track end
      if (target.source === "youtube" && !offlineIdSetRef.current.has(target.id)) {
        return;
      }

      const resolved = await resolvePlayableAudio(target, saavnQuality);
      if (cancelled) {
        resolved.cleanup();
        return;
      }
      preloadCleanupRef.current = resolved.cleanup;
      preloader.src = resolved.url;
      preloader.load();

      // Also resolve the 2nd ahead Deezer track silently (preferring offline)
      if (secondTrack && secondTrack.id.startsWith("dz:")) {
        const dt2 = deezerMetaByIdRef.current.get(secondTrack.id);
        if (dt2) {
          const offlineMatch2 = findOfflineMatchForDeezer(dt2);
          if (offlineMatch2) {
            setQueue((prev) => {
              const copy = [...prev];
              if (copy[nextIdx + 1]?.id === `dz:${dt2.deezerId}`) {
                copy[nextIdx + 1] = offlineMatch2;
              }
              return copy;
            });
          } else {
            resolveDeezerTrack(dt2)
              .then((r2) => {
                if (!cancelled && r2) {
                  setQueue((prev) => {
                    const copy = [...prev];
                    if (copy[nextIdx + 1]?.id === `dz:${dt2.deezerId}`) {
                      copy[nextIdx + 1] = r2;
                    }
                    return copy;
                  });
                }
              })
              .catch(() => {});
          }
        }
      }
    };

    prepare().catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [findOfflineMatchForDeezer, queue, queueIndex, saavnQuality]);

  // Restore last playback session paused on app open
  useEffect(() => {
    let cancelled = false;
    db.playbackSession
      .get("last")
      .then(async (session) => {
        if (cancelled || !session || session.queue.length === 0) {
          sessionRestoredRef.current = true;
          return;
        }
        setQueue(session.queue);
        setQueueIndex(session.queueIndex);
        setShuffle(session.shuffle);
        setRepeatMode(session.repeatMode);
        setSaavnQuality(session.saavnQuality || "160kbps");
        setCurrentTime(session.position || 0);

        const track = session.queue[session.queueIndex];
        const audio = audioRef.current;
        if (track && audio) {
          try {
            if (track.source === "youtube") {
              const offline = await db.offlineDownloads.get(track.id);
              if (cancelled) return;
              if (offline?.audioBlob) {
                const audioUrl = URL.createObjectURL(offline.audioBlob);
                cleanupRef.current = () => URL.revokeObjectURL(audioUrl);
                setIsOfflinePlayback(true);
                audio.src = audioUrl;
                audio.currentTime = session.position || 0;
              } else {
                // Defer YouTube API resolution until the user explicitly taps Play
                restoredResumePosRef.current = session.position || 0;
              }
            } else {
              const resolved = await resolvePlayableAudio(
                track,
                session.saavnQuality || "160kbps"
              );
              if (cancelled) {
                resolved.cleanup();
                return;
              }
              cleanupRef.current = resolved.cleanup;
              setIsOfflinePlayback(resolved.isOffline);
              audio.src = resolved.url;
              audio.currentTime = session.position || 0;
            }
          } catch {
            // Ignore restore audio error
          }
        }
        sessionRestoredRef.current = true;
      })
      .catch(() => {
        sessionRestoredRef.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist playback session to IndexedDB (debounced)
  useEffect(() => {
    if (!sessionRestoredRef.current) return;
    const timer = setTimeout(() => {
      db.playbackSession
        .put({
          key: "last",
          queue,
          queueIndex,
          position: currentTime,
          shuffle,
          repeatMode,
          saavnQuality,
          updatedAt: Date.now(),
        })
        .catch(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [queue, queueIndex, currentTime, shuffle, repeatMode, saavnQuality]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (cleanupRef.current) cleanupRef.current();
      if (preloadCleanupRef.current) preloadCleanupRef.current();
    };
  }, []);

  // Resume after iOS audio interruption (phone call, Siri) only if playing before
  useEffect(() => {
    const tryResumeAfterInterruption = () => {
      if (document.visibilityState && document.visibilityState !== "visible") {
        return;
      }
      const audio = audioRef.current;
      if (
        audio &&
        wasInterruptedRef.current &&
        !userPausedRef.current &&
        audio.paused &&
        audio.src
      ) {
        wasInterruptedRef.current = false;
        audio.play().catch(() => {});
      }
    };

    document.addEventListener("visibilitychange", tryResumeAfterInterruption);
    window.addEventListener("focus", tryResumeAfterInterruption);
    window.addEventListener("pageshow", tryResumeAfterInterruption);
    return () => {
      document.removeEventListener(
        "visibilitychange",
        tryResumeAfterInterruption
      );
      window.removeEventListener("focus", tryResumeAfterInterruption);
      window.removeEventListener("pageshow", tryResumeAfterInterruption);
    };
  }, []);

  // iOS Lock Screen & AirPods MediaSession API (split to prevent notification flicker)
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    if (!currentTrack) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = "none";
      return;
    }

    const artwork: MediaImage[] = currentTrack.image
      ? [
          {
            src: currentTrack.image,
            sizes: currentTrack.source === "youtube" ? "480x360" : "500x500",
          },
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ]
      : [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ];

    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album || "Pulse",
      artwork,
    });
  }, [currentTrack]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.playbackState = currentTrackRef.current
      ? isPlaying
        ? "playing"
        : "paused"
      : "none";
  }, [isPlaying]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;

    navigator.mediaSession.setActionHandler("play", () => {
      userPausedRef.current = false;
      wasInterruptedRef.current = false;
      if (ytEmbedTrack) {
        sendYtCommand("playVideo");
        setIsPlaying(true);
      } else if (!audioRef.current?.src) {
        void handleTogglePlay();
      } else {
        audioRef.current.play().catch(() => {});
      }
    });
    navigator.mediaSession.setActionHandler("pause", () => {
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      if (ytEmbedTrack) {
        sendYtCommand("pauseVideo");
        setIsPlaying(false);
      } else {
        audioRef.current?.pause();
      }
    });
    navigator.mediaSession.setActionHandler("stop", () => {
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      if (ytEmbedTrack) {
        sendYtCommand("pauseVideo");
        setIsPlaying(false);
      } else {
        audioRef.current?.pause();
        setIsPlaying(false);
      }
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => {
      handleNext();
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => {
      handlePrev();
    });
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (typeof details.seekTime === "number") {
        handleSeek(details.seekTime);
      }
    });
  }, [
    ytEmbedTrack,
    sendYtCommand,
    handleNext,
    handlePrev,
    handleSeek,
    handleTogglePlay,
  ]);

  useEffect(() => {
    if (
      !("mediaSession" in navigator) ||
      typeof navigator.mediaSession.setPositionState !== "function"
    ) {
      return;
    }
    const effectiveDur = duration || currentTrack?.duration || 0;
    if (effectiveDur > 0 && currentTime <= effectiveDur) {
      try {
        navigator.mediaSession.setPositionState({
          duration: effectiveDur,
          playbackRate: 1,
          position: currentTime,
        });
      } catch {
        // Ignore browsers that reject transient position states
      }
    }
  }, [currentTime, duration, currentTrack]);

  // Library actions
  const handleToggleLike = useCallback(
    async (track: Track) => {
      const currentlyLiked = likedIdSet.has(track.id);
      if (user) {
        await toggleCloudLike(user.uid, track, currentlyLiked);
        showToast(currentlyLiked ? "Removed from Likes" : "Saved to Likes");
        return;
      }
      if (currentlyLiked) {
        await db.likedTracks.delete(track.id);
        showToast("Removed from Likes");
      } else {
        await db.likedTracks.put({
          id: track.id,
          source: track.source,
          title: track.title,
          artist: track.artist,
          album: track.album,
          image: track.image,
          duration: track.duration,
          addedAt: Date.now(),
        });
        showToast("Saved to Likes");
      }
    },
    [likedIdSet, showToast, user]
  );

  const pumpDownloadQueue = useCallback(() => {
    while (activeDownloadsRef.current < 2 && downloadQueueRef.current.length > 0) {
      const next = downloadQueueRef.current.shift();
      if (!next) break;
      activeDownloadsRef.current += 1;
      const controller = new AbortController();
      downloadControllersRef.current.set(next.id, controller);

      downloadTrackForOffline(
        next,
        (pct) => {
          setDownloadProgress((prev) => ({ ...prev, [next.id]: pct }));
        },
        controller.signal,
        saavnQuality,
        (status) => {
          setDownloadStatus((prev) => {
            if (!status) {
              const copy = { ...prev };
              delete copy[next.id];
              return copy;
            }
            return { ...prev, [next.id]: status };
          });
        }
      )
        .then(async () => {
          if (user) {
            await upsertCloudDownloadManifest(user.uid, next).catch(() => {});
          }
          setDownloadErrors((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
          showToast(`Downloaded "${next.title}"`);
        })
        .catch((err) => {
          setDownloadProgress((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
          setDownloadErrors((prev) => ({ ...prev, [next.id]: true }));
          showToast(
            err instanceof Error ? err.message : "Offline download failed"
          );
        })
        .finally(() => {
          setDownloadStatus((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
          downloadControllersRef.current.delete(next.id);
          activeDownloadsRef.current -= 1;
          pumpDownloadQueueRef.current();
        });
    }
  }, [saavnQuality, showToast, user]);

  useEffect(() => {
    pumpDownloadQueueRef.current = pumpDownloadQueue;
  }, [pumpDownloadQueue]);

  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      if (offlineIdSet.has(track.id)) return;
      if (
        downloadControllersRef.current.has(track.id) ||
        downloadQueueRef.current.some((t) => t.id === track.id)
      ) {
        return;
      }
      setDownloadErrors((prev) => {
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
      setDownloadProgress((prev) => ({ ...prev, [track.id]: 1 }));
      downloadQueueRef.current.push(track);
      pumpDownloadQueue();
    },
    [offlineIdSet, pumpDownloadQueue]
  );

  const handleCancelBulkDownload = useCallback(() => {
    bulkControllerRef.current?.abort();
  }, []);

  const handleDownloadBatch = useCallback(
    async (tracks: Track[]) => {
      if (bulkControllerRef.current) {
        showToast("A bulk download is already running");
        return;
      }
      const controller = new AbortController();
      bulkControllerRef.current = controller;

      try {
        const result = await runBulkDownload({
          tracks,
          alreadyDownloadedIds: offlineIdSetRef.current,
          concurrency: 2,
          signal: controller.signal,
          onProgress: (p) => setBulkProgress(p),
          downloadOne: async (t, sig) => {
            await downloadTrackForOffline(
              t,
              (pct) => {
                setDownloadProgress((prev) => ({ ...prev, [t.id]: pct }));
              },
              sig,
              saavnQuality
            );
            if (user) {
              await upsertCloudDownloadManifest(user.uid, t).catch(() => {});
            }
            setDownloadErrors((prev) => {
              const copy = { ...prev };
              delete copy[t.id];
              return copy;
            });
          },
        });

        if (result.total === 0) {
          showToast("All tracks are already downloaded");
        } else if (result.cancelled) {
          showToast(
            `Download cancelled (${result.completed}/${result.total} saved)`
          );
        } else if (result.failed > 0) {
          showToast(
            `Downloaded ${result.completed}/${result.total} (${result.failed} failed)`
          );
        } else {
          showToast(`Downloaded ${result.completed} tracks`);
        }
      } finally {
        bulkControllerRef.current = null;
        setBulkProgress(null);
      }
    },
    [saavnQuality, showToast, user]
  );

  const handleCancelDownload = useCallback(
    (track: Track) => {
      downloadQueueRef.current = downloadQueueRef.current.filter(
        (t) => t.id !== track.id
      );
      const ctrl = downloadControllersRef.current.get(track.id);
      if (ctrl) ctrl.abort();
      setDownloadProgress((prev) => {
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
      showToast(`Cancelled "${track.title}"`);
    },
    [showToast]
  );

  const handleClearAllDownloads = useCallback(async () => {
    const existing = await db.offlineMeta.toArray();
    await db.transaction("rw", db.offlineDownloads, db.offlineMeta, async () => {
      await db.offlineDownloads.clear();
      await db.offlineMeta.clear();
    });
    if (user) {
      await Promise.all(
        existing.map((r) =>
          deleteCloudDownloadManifest(user.uid, r.id).catch(() => {})
        )
      );
    }
    setDownloadProgress({});
    setDownloadErrors({});
    showToast("Cleared all offline downloads");
  }, [showToast, user]);

  const handleRestoreDownloads = useCallback(async () => {
    if (restoringDownloads || missingManifestTracks.length === 0) return;
    setRestoringDownloads(true);
    const queueList = [...missingManifestTracks];
    const worker = async () => {
      while (queueList.length > 0) {
        const next = queueList.shift();
        if (!next) break;
        const already = await db.offlineMeta.get(next.id);
        if (already) continue;
        try {
          setDownloadProgress((prev) => ({ ...prev, [next.id]: 1 }));
          await downloadTrackForOffline(next, (pct) => {
            setDownloadProgress((prev) => ({ ...prev, [next.id]: pct }));
          });
        } catch {
          setDownloadProgress((prev) => {
            const copy = { ...prev };
            delete copy[next.id];
            return copy;
          });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    setRestoringDownloads(false);
    showToast("Downloads restore finished");
  }, [missingManifestTracks, restoringDownloads, showToast]);

  const handleDeleteOffline = useCallback(
    async (track: Track) => {
      await db.transaction("rw", db.offlineDownloads, db.offlineMeta, async () => {
        await db.offlineDownloads.delete(track.id);
        await db.offlineMeta.delete(track.id);
      });
      if (user) {
        await deleteCloudDownloadManifest(user.uid, track.id).catch(() => {});
      }
      setDownloadProgress((prev) => {
        const copy = { ...prev };
        delete copy[track.id];
        return copy;
      });
      showToast("Removed offline download");
    },
    [showToast, user]
  );

  const handleCreatePlaylist = useCallback(
    async (name: string): Promise<string | number> => {
      if (user) {
        return createCloudPlaylist(user.uid, name);
      }
      const id = await db.playlists.add({
        name: name.trim(),
        createdAt: Date.now(),
      });
      return Number(id);
    },
    [user]
  );

  const handleAddTrackToPlaylist = useCallback(
    async (playlistId: string | number, track: Track) => {
      if (user && typeof playlistId === "string") {
        const added = await addCloudPlaylistTrack(user.uid, playlistId, track);
        showToast(added ? "Added to playlist" : "Already in playlist");
        return;
      }
      const numericId = Number(playlistId);
      const existing = await db.playlistTracks
        .where("[playlistId+id]")
        .equals([numericId, track.id])
        .first();
      if (existing) {
        showToast("Already in playlist");
        return;
      }
      await db.playlistTracks.add({
        playlistId: numericId,
        id: track.id,
        source: track.source,
        title: track.title,
        artist: track.artist,
        album: track.album,
        image: track.image,
        duration: track.duration,
        addedAt: Date.now(),
      });
      showToast("Added to playlist");
    },
    [showToast, user]
  );

  const handleDeletePlaylist = useCallback(
    async (playlistId: string | number) => {
      if (user && typeof playlistId === "string") {
        await deleteCloudPlaylist(user.uid, playlistId);
      } else {
        const numericId = Number(playlistId);
        await db.transaction("rw", db.playlists, db.playlistTracks, async () => {
          await db.playlistTracks
            .where("playlistId")
            .equals(numericId)
            .delete();
          await db.playlists.delete(numericId);
        });
      }
      if (selectedPlaylistId === playlistId) {
        setSelectedPlaylistId(null);
      }
      showToast("Playlist deleted");
    },
    [selectedPlaylistId, showToast, user]
  );

  const handleExportLibrary = useCallback(async () => {
    let likes: Track[] = [];
    let exportPlaylists: Array<{
      id: string;
      name: string;
      createdAt: number;
      tracks: Track[];
    }> = [];
    let downloadsManifest: Track[] = [];

    if (user) {
      const snap = await getCloudLibrarySnapshot(user.uid);
      likes = snap.likes;
      exportPlaylists = snap.playlists;
      downloadsManifest = snap.downloadsManifest;
    } else {
      const [localLikes, localPls, localPlTracks, localDls] = await Promise.all([
        db.likedTracks.toArray(),
        db.playlists.toArray(),
        db.playlistTracks.toArray(),
        db.offlineMeta.toArray(),
      ]);
      likes = localLikes.map(toTrack);
      exportPlaylists = localPls.map((pl) => ({
        id: String(pl.id ?? ""),
        name: pl.name,
        createdAt: pl.createdAt,
        tracks: localPlTracks
          .filter((t) => t.playlistId === pl.id)
          .map(toTrack),
      }));
      downloadsManifest = localDls.map(toTrack);
    }

    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      likes,
      playlists: exportPlaylists,
      downloadsManifest,
      settings: { saavnQuality },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pulse-library.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [saavnQuality, user]);

  const handleImportLibrary = useCallback(
    async (file: File): Promise<string> => {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error("Invalid JSON file");
      }
      if (typeof parsed !== "object" || parsed === null) {
        throw new Error("Invalid library backup format");
      }
      const obj = parsed as {
        likes?: unknown;
        playlists?: unknown;
        downloadsManifest?: unknown;
        settings?: { saavnQuality?: unknown };
      };
      const isValidTrack = (t: unknown): t is Track =>
        typeof t === "object" &&
        t !== null &&
        typeof (t as Track).id === "string" &&
        ((t as Track).source === "saavn" || (t as Track).source === "youtube") &&
        typeof (t as Track).title === "string";

      const likes = Array.isArray(obj.likes)
        ? obj.likes.filter(isValidTrack)
        : [];
      const downloadsManifest = Array.isArray(obj.downloadsManifest)
        ? obj.downloadsManifest.filter(isValidTrack)
        : [];
      const rawPlaylists = Array.isArray(obj.playlists) ? obj.playlists : [];
      const validPlaylists = rawPlaylists
        .filter(
          (p): p is { id?: string; name: string; createdAt?: number; tracks: Track[] } =>
            typeof p === "object" &&
            p !== null &&
            typeof (p as { name?: unknown }).name === "string"
        )
        .map((p) => ({
          id: typeof p.id === "string" ? p.id : undefined,
          name: p.name,
          createdAt: typeof p.createdAt === "number" ? p.createdAt : Date.now(),
          tracks: Array.isArray(p.tracks) ? p.tracks.filter(isValidTrack) : [],
        }));

      if (
        obj.settings?.saavnQuality === "160kbps" ||
        obj.settings?.saavnQuality === "320kbps"
      ) {
        setSaavnQuality(obj.settings.saavnQuality);
      }

      if (user) {
        const { importedLikes, importedPlaylists } = await importCloudLibrary(
          user.uid,
          { likes, playlists: validPlaylists, downloadsManifest }
        );
        return `Imported ${importedLikes} likes and ${importedPlaylists} playlists`;
      }

      let importedLikes = 0;
      let importedPlaylists = 0;

      for (const like of likes) {
        const exists = await db.likedTracks.get(like.id);
        if (!exists) {
          importedLikes += 1;
          await db.likedTracks.put({ ...like, addedAt: Date.now() });
        }
      }

      const existingPls = await db.playlists.toArray();
      const existingNames = new Set(existingPls.map((p) => p.name));
      for (const pl of validPlaylists) {
        let plId: number;
        const found = existingPls.find((p) => p.name === pl.name);
        if (found?.id != null) {
          plId = found.id;
        } else {
          importedPlaylists += 1;
          plId = Number(
            await db.playlists.add({
              name: pl.name,
              createdAt: pl.createdAt || Date.now(),
            })
          );
          existingNames.add(pl.name);
        }
        for (const t of pl.tracks) {
          const exists = await db.playlistTracks
            .where("[playlistId+id]")
            .equals([plId, t.id])
            .first();
          if (!exists) {
            await db.playlistTracks.add({
              playlistId: plId,
              ...t,
              addedAt: Date.now(),
            });
          }
        }
      }

      return `Imported ${importedLikes} likes and ${importedPlaylists} playlists`;
    },
    [user]
  );

  const selectedPlaylist = useMemo(
    () => activePlaylists.find((p) => p.id === selectedPlaylistId) ?? null,
    [activePlaylists, selectedPlaylistId]
  );

  const selectedPlaylistTracks: Track[] = useMemo(() => {
    if (!selectedPlaylistId) return [];
    if (user) return cloudPlaylistTracks;
    return allPlaylistTracks
      .filter((t) => t.playlistId === selectedPlaylistId)
      .sort((a, b) => {
        if (typeof a.order === "number" && typeof b.order === "number") {
          return a.order - b.order;
        }
        if (typeof a.order === "number") return -1;
        if (typeof b.order === "number") return 1;
        return (b.addedAt || 0) - (a.addedAt || 0);
      })
      .map(toTrack);
  }, [allPlaylistTracks, cloudPlaylistTracks, selectedPlaylistId, user]);

  const handleRenamePlaylist = useCallback(
    async (newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed || !selectedPlaylistId) {
        setEditingPlaylistName(null);
        return;
      }
      if (user && typeof selectedPlaylistId === "string") {
        await renameCloudPlaylist(user.uid, selectedPlaylistId, trimmed);
      } else if (typeof selectedPlaylistId === "number") {
        await db.playlists.update(selectedPlaylistId, { name: trimmed });
      }
      setEditingPlaylistName(null);
      showToast("Playlist renamed");
    },
    [selectedPlaylistId, showToast, user]
  );

  const handleMovePlaylistTrack = useCallback(
    async (idx: number, delta: -1 | 1) => {
      const targetIdx = idx + delta;
      if (
        !selectedPlaylistId ||
        targetIdx < 0 ||
        targetIdx >= selectedPlaylistTracks.length
      ) {
        return;
      }
      const reordered = [...selectedPlaylistTracks];
      const [moved] = reordered.splice(idx, 1);
      reordered.splice(targetIdx, 0, moved);

      if (user && typeof selectedPlaylistId === "string") {
        await reorderCloudPlaylistTracks(
          user.uid,
          selectedPlaylistId,
          reordered.map((t) => t.id)
        );
      } else if (typeof selectedPlaylistId === "number") {
        const numericId = selectedPlaylistId;
        await db.transaction("rw", db.playlistTracks, async () => {
          for (let i = 0; i < reordered.length; i++) {
            await db.playlistTracks
              .where("[playlistId+id]")
              .equals([numericId, reordered[i].id])
              .modify({ order: i });
          }
        });
      }
    },
    [selectedPlaylistId, selectedPlaylistTracks, user]
  );

  const cycleRepeat = () => {
    setRepeatMode((prev) =>
      prev === "off" ? "all" : prev === "all" ? "one" : "off"
    );
  };

  return (
    <div className="min-h-dvh bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col">
      {/* Hidden native audio elements (primary + preloader) */}
      <audio ref={audioRef} playsInline preload="auto" />
      <audio ref={preloadAudioRef} playsInline preload="auto" className="hidden" />

      {/* Top App Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-100 dark:border-zinc-800 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Image
              src="/icon-192.png"
              alt="Pulse"
              width={32}
              height={32}
              className="h-8 w-8 rounded-xl object-cover"
            />
            <span className="text-lg font-bold tracking-tight text-zinc-950 dark:text-white">
              Pulse
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isOfflinePlayback && currentTrack && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                <WifiOff className="h-3.5 w-3.5" />
                Playing Offline
              </span>
            )}
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label="Account and cloud sync"
              className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition active:scale-95 ${
                user
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
              }`}
            >
              {user ? (
                <>
                  <Cloud className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline max-w-[120px] truncate">
                    {user.email}
                  </span>
                </>
              ) : (
                <>
                  <UserIcon className="h-3.5 w-3.5" />
                  <span>Sync</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Unobtrusive Offline Banner */}
      {!isOnline && (
        <div className="bg-zinc-900 dark:bg-zinc-800 text-white text-xs font-medium py-1.5 px-4 text-center flex items-center justify-center gap-1.5">
          <WifiOff className="h-3.5 w-3.5" />
          <span>Offline — downloaded tracks play normally</span>
        </div>
      )}

      {/* One-time iOS Add to Home Screen Hint */}
      {showA2hsHint && (
        <div className="mx-auto w-full max-w-2xl px-4 pt-3">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-xs text-zinc-700 dark:text-zinc-300">
            <span>
              Install <strong>Pulse</strong> on iPhone: tap{" "}
              <strong>Share</strong> then <strong>Add to Home Screen</strong>.
            </span>
            <button
              type="button"
              aria-label="Dismiss install hint"
              onClick={() => {
                setShowA2hsHint(false);
                try {
                  localStorage.setItem("pulse_a2hs_dismissed", "1");
                } catch {
                  // Ignore storage errors
                }
              }}
              className="rounded-full p-1 text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800 hover:text-zinc-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Content */}
      <main
        className={`mx-auto w-full max-w-2xl flex-1 px-4 pt-4 ${
          currentTrack ? "pb-40" : "pb-24"
        }`}
      >
        {/* DISCOVER TAB */}
        {activeTab === "discover" && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(query);
              }}
              className="relative z-20"
            >
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={query}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => {
                  setTimeout(() => setShowSuggestions(false), 150);
                }}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="Search songs, artists, remixes..."
                className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 py-3 pl-10 pr-10 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none transition focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSuggestions([]);
                    setShowSuggestions(false);
                    setSearchResults([]);
                    setSearchError(null);
                  }}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}

              {showSuggestions &&
                query.trim().length >= 2 &&
                suggestions.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
                  {suggestions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        setQuery(item);
                        setShowSuggestions(false);
                        runSearch(item);
                      }}
                      className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm text-zinc-800 transition hover:bg-zinc-50 active:bg-zinc-100"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                        <span className="truncate">{item}</span>
                      </span>
                      <ArrowUpLeft className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                    </button>
                  ))}
                </div>
              )}
            </form>

            {/* Search States */}
            {searching && (
              <div className="flex items-center justify-center py-16 text-zinc-400">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            )}

            {!searching && searchError && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {searchError}
              </div>
            )}

            {!searching && !searchError && searchResults.length === 0 && (
              selectedArtistId ? (
                <ArtistView
                  key={selectedArtistId}
                  artistId={selectedArtistId}
                  unavailableIds={unavailableDeezerIds}
                  resolvingId={resolvingDeezerId}
                  onBack={() => setSelectedArtistId(null)}
                  onSelectArtist={(id) => setSelectedArtistId(id)}
                  onPlayTrack={handlePlayDeezerTrack}
                  onPrefetchTrack={(dt) => {
                    if (findOfflineMatchForDeezer(dt)) return;
                    resolveDeezerTrack(dt).catch(() => {});
                  }}
                  onPlayAll={handlePlayAllDeezer}
                />
              ) : (
                <HomeFeed
                  recentlyPlayed={recentlyPlayed}
                  onPlayRecent={(tracks, idx) => playTrackList(tracks, idx)}
                  onClearRecent={async () => {
                    await db.recentlyPlayed.clear();
                    showToast("Cleared recently played");
                  }}
                  unavailableIds={unavailableDeezerIds}
                  resolvingId={resolvingDeezerId}
                  onSelectArtist={(id) => setSelectedArtistId(id)}
                  onPlayTrack={handlePlayDeezerTrack}
                  onPrefetchTrack={(dt) => {
                    if (findOfflineMatchForDeezer(dt)) return;
                    resolveDeezerTrack(dt).catch(() => {});
                  }}
                  onPlayAll={handlePlayAllDeezer}
                />
              )
            )}

            {!searching && searchResultsView.length > 0 && (
              <div className="space-y-1">
                {searchResultsView.map((track) => (
                  <TrackRow
                    key={`${track.source}-${track.id}`}
                    track={track}
                    isActive={currentTrack?.id === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIdSet.has(track.id)}
                    isDownloaded={offlineIdSet.has(track.id)}
                    downloadProgress={downloadProgress[track.id]}
                    downloadStatus={downloadStatus[track.id]}
                    downloadError={downloadErrors[track.id]}
                    onPlay={playTrackWithRadio}
                    onPlayNext={handlePlayNext}
                    onAddToQueue={handleAddToQueue}
                    onToggleLike={handleToggleLike}
                    onDownload={handleDownloadTrack}
                    onCancelDownload={handleCancelDownload}
                    onAddToPlaylist={setPickerTrack}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* DOWNLOADS TAB */}
        {activeTab === "downloads" && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200">
                    <HardDrive className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Offline Library
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {offlineRecords.length}{" "}
                      {offlineRecords.length === 1 ? "track" : "tracks"} ·{" "}
                      {formatBytes(totalOfflineBytes)} used
                    </p>
                  </div>
                </div>
                {offlineRecords.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClearAllDownloads}
                      className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700"
                    >
                      Clear all
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        playTrackList(offlineRecords.map(toTrack), 0)
                      }
                      className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Play All
                    </button>
                  </div>
                )}
              </div>

              {storageEstimate && (
                <div className="space-y-1">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-zinc-800 dark:bg-zinc-200 transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            1,
                            Math.round(
                              (storageEstimate.usage / storageEstimate.quota) *
                                100
                            )
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {formatBytes(storageEstimate.usage)} /{" "}
                    {formatBytes(storageEstimate.quota)} browser storage used
                  </p>
                </div>
              )}
            </div>

            {missingManifestTracks.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Cloud downloads available
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {missingManifestTracks.length}{" "}
                    {missingManifestTracks.length === 1 ? "track" : "tracks"}{" "}
                    not on this device yet
                  </p>
                </div>
                <button
                  type="button"
                  disabled={restoringDownloads}
                  onClick={handleRestoreDownloads}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
                >
                  {restoringDownloads ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudDownload className="h-3.5 w-3.5" />
                  )}
                  Restore downloads ({missingManifestTracks.length})
                </button>
              </div>
            )}

            {offlineRecords.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <Download className="mx-auto h-8 w-8 text-zinc-300" />
                <p className="text-sm font-medium text-zinc-700">
                  No offline downloads yet
                </p>
                <p className="text-xs text-zinc-400">
                  Tap the download icon on any track to play in Airplane Mode.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {offlineRecords.map((rec, idx) => {
                  const track = toTrack(rec);
                  return (
                    <TrackRow
                      key={rec.id}
                      track={track}
                      isActive={currentTrack?.id === track.id}
                      isPlaying={isPlaying}
                      isLiked={likedIdSet.has(track.id)}
                      isDownloaded={true}
                      onPlay={() =>
                        playTrackList(offlineRecords.map(toTrack), idx)
                      }
                      onToggleLike={handleToggleLike}
                      onDownload={handleDownloadTrack}
                      onAddToPlaylist={setPickerTrack}
                      onRemove={handleDeleteOffline}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* LIKES TAB */}
        {activeTab === "likes" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Liked Songs
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {activeLikes.length}{" "}
                  {activeLikes.length === 1 ? "track" : "tracks"}
                </p>
              </div>
              {activeLikes.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadBatch(activeLikes)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download all
                  </button>
                  <button
                    type="button"
                    onClick={() => playTrackList(activeLikes, 0)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Play All
                  </button>
                </div>
              )}
            </div>

            {activeLikes.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <Heart className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-700" />
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  No liked tracks yet
                </p>
                <p className="text-xs text-zinc-400">
                  Tap the heart icon on any song to save it here.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {activeLikes.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    isActive={currentTrack?.id === track.id}
                    isPlaying={isPlaying}
                    isLiked={true}
                    isDownloaded={offlineIdSet.has(track.id)}
                    downloadProgress={downloadProgress[track.id]}
                    downloadStatus={downloadStatus[track.id]}
                    downloadError={downloadErrors[track.id]}
                    onPlay={() => playTrackList(activeLikes, idx)}
                    onPlayNext={handlePlayNext}
                    onAddToQueue={handleAddToQueue}
                    onToggleLike={handleToggleLike}
                    onDownload={handleDownloadTrack}
                    onCancelDownload={handleCancelDownload}
                    onAddToPlaylist={setPickerTrack}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* PLAYLISTS TAB */}
        {activeTab === "playlists" && (
          <div className="space-y-4">
            {selectedPlaylist ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylistId(null)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Playlists
                  </button>
                  {selectedPlaylistTracks.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadBatch(selectedPlaylistTracks)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700 active:scale-95"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download all
                      </button>
                      <button
                        type="button"
                        onClick={() => playTrackList(selectedPlaylistTracks, 0)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 active:scale-95"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Play All
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  {editingPlaylistName !== null ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRenamePlaylist(editingPlaylistName);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={editingPlaylistName}
                        onChange={(e) => setEditingPlaylistName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingPlaylistName(null);
                        }}
                        className="flex-1 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-base font-bold text-zinc-900 dark:text-zinc-100 outline-none"
                      />
                      <button
                        type="submit"
                        aria-label="Save playlist name"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                        {selectedPlaylist.name}
                      </h2>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPlaylistName(selectedPlaylist.name)
                        }
                        aria-label="Rename playlist"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-700 dark:hover:text-zinc-200"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="text-xs text-zinc-500">
                    {selectedPlaylistTracks.length}{" "}
                    {selectedPlaylistTracks.length === 1 ? "track" : "tracks"}
                  </p>
                </div>

                {selectedPlaylistTracks.length === 0 ? (
                  <p className="py-12 text-center text-sm text-zinc-400">
                    This playlist is empty. Add songs from Discover or Likes.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {selectedPlaylistTracks.map((track, idx) => (
                      <TrackRow
                        key={`${selectedPlaylistId}-${track.id}`}
                        track={track}
                        isActive={currentTrack?.id === track.id}
                        isPlaying={isPlaying}
                        isLiked={likedIdSet.has(track.id)}
                        isDownloaded={offlineIdSet.has(track.id)}
                        downloadProgress={downloadProgress[track.id]}
                        downloadStatus={downloadStatus[track.id]}
                        downloadError={downloadErrors[track.id]}
                        onPlay={() =>
                          playTrackList(selectedPlaylistTracks, idx)
                        }
                        onPlayNext={handlePlayNext}
                        onAddToQueue={handleAddToQueue}
                        onToggleLike={handleToggleLike}
                        onDownload={handleDownloadTrack}
                        onCancelDownload={handleCancelDownload}
                        onAddToPlaylist={setPickerTrack}
                        onMoveUp={
                          idx > 0
                            ? () => handleMovePlaylistTrack(idx, -1)
                            : undefined
                        }
                        onMoveDown={
                          idx < selectedPlaylistTracks.length - 1
                            ? () => handleMovePlaylistTrack(idx, 1)
                            : undefined
                        }
                        onRemove={async () => {
                          if (user && typeof selectedPlaylistId === "string") {
                            await removeCloudPlaylistTrack(
                              user.uid,
                              selectedPlaylistId,
                              track.id
                            );
                            showToast("Removed from playlist");
                          } else if (typeof selectedPlaylistId === "number") {
                            await db.playlistTracks
                              .where("[playlistId+id]")
                              .equals([selectedPlaylistId, track.id])
                              .delete();
                            showToast("Removed from playlist");
                          }
                        }}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Playlists
                </h2>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newPlaylistName.trim()) return;
                    await handleCreatePlaylist(newPlaylistName);
                    setNewPlaylistName("");
                    showToast("Playlist created");
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="Create a new playlist..."
                    className="flex-1 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 dark:focus:border-zinc-500 focus:bg-white dark:focus:bg-zinc-800"
                  />
                  <button
                    type="submit"
                    disabled={!newPlaylistName.trim()}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-sm font-medium text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                    New
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportPlaylistOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 py-2.5 text-sm font-medium text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-700"
                  >
                    <Link2 className="h-4 w-4" />
                    Import
                  </button>
                </form>

                {activePlaylists.length === 0 ? (
                  <div className="py-16 text-center space-y-2">
                    <ListMusic className="mx-auto h-8 w-8 text-zinc-300 dark:text-zinc-700" />
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      No playlists yet
                    </p>
                    <p className="text-xs text-zinc-400">
                      Mix JioSaavn and YouTube tracks into custom playlists.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {activePlaylists.map((pl) => {
                      const count = user
                        ? null
                        : allPlaylistTracks.filter(
                            (t) => t.playlistId === pl.id
                          ).length;
                      return (
                        <div
                          key={pl.id}
                          className="flex items-center justify-between rounded-2xl border border-zinc-200/80 bg-white p-3 transition hover:bg-zinc-50"
                        >
                          <button
                            type="button"
                            onClick={() => pl.id && setSelectedPlaylistId(pl.id)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700">
                              <ListMusic className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-zinc-900">
                                {pl.name}
                              </p>
                              <p className="text-xs text-zinc-500">
                                {count === null
                                  ? "Cloud playlist"
                                  : `${count} ${count === 1 ? "track" : "tracks"}`}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 text-zinc-400" />
                          </button>
                          <button
                            type="button"
                            onClick={() => pl.id && handleDeletePlaylist(pl.id)}
                            aria-label="Delete playlist"
                            className="ml-2 flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      {/* Persistent Mini-Player docked above Bottom Nav */}
      {currentTrack && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-2xl px-3 pb-2">
          <div className="flex items-center gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 p-2 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => setNowPlayingOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-zinc-100">
                {currentTrack.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentTrack.image}
                    alt={currentTrack.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-400">
                    <Music2 className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {currentTrack.title}
                </p>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {currentTrack.artist}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={isLoadingTrack}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900 text-white transition hover:bg-zinc-800 active:scale-95"
              >
                {isLoadingTrack ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current translate-x-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next track"
                className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-700 transition hover:bg-zinc-100 active:scale-95"
              >
                <SkipForward className="h-5 w-5 fill-current" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Bulk Download Progress Bar */}
      {bulkProgress && bulkProgress.total > 0 && (
        <div
          className={`fixed inset-x-0 z-30 mx-auto max-w-2xl px-3 ${
            currentTrack
              ? "bottom-[calc(4rem+4.5rem+env(safe-area-inset-bottom))]"
              : "bottom-[calc(4.5rem+env(safe-area-inset-bottom))]"
          }`}
        >
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-900/95 dark:bg-zinc-100/95 px-3.5 py-2 text-xs text-white dark:text-zinc-900 shadow-lg backdrop-blur-md">
            <span className="truncate font-medium">
              Downloading {bulkProgress.completed + bulkProgress.failed}/
              {bulkProgress.total}
              {bulkProgress.currentTrack
                ? ` — ${bulkProgress.currentTrack.title}`
                : ""}
            </span>
            <button
              type="button"
              onClick={handleCancelBulkDownload}
              className="shrink-0 rounded-full bg-white/15 dark:bg-zinc-900/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-white/25"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation Bar (4 Tabs) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid h-16 max-w-2xl grid-cols-4">
          {(
            [
              { id: "discover", label: "Discover", Icon: Compass },
              { id: "downloads", label: "Downloads", Icon: Download },
              { id: "likes", label: "Likes", Icon: Heart },
              { id: "playlists", label: "Playlists", Icon: ListMusic },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                  active
                    ? "text-zinc-950 dark:text-white"
                    : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${active ? "stroke-[2.25]" : "stroke-[1.75]"}`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Full-Screen Now Playing Sheet */}
      <NowPlayingSheet
        open={nowPlayingOpen}
        track={currentTrack}
        isPlaying={isPlaying}
        isOfflinePlayback={isOfflinePlayback}
        currentTime={currentTime}
        duration={duration}
        shuffle={shuffle}
        repeatMode={repeatMode}
        isLiked={currentTrack ? likedIdSet.has(currentTrack.id) : false}
        isDownloaded={currentTrack ? offlineIdSet.has(currentTrack.id) : false}
        downloadProgress={
          currentTrack ? downloadProgress[currentTrack.id] : undefined
        }
        queue={queue}
        queueIndex={queueIndex}
        playbackRate={playbackRate}
        sleepTimer={sleepTimer}
        autoPlayRadio={autoPlayRadio}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeek}
        onPrev={handlePrev}
        onNext={handleNext}
        onToggleShuffle={() => setShuffle((prev) => !prev)}
        onCycleRepeat={cycleRepeat}
        onToggleLike={handleToggleLike}
        onDownload={handleDownloadTrack}
        onAddToPlaylist={(t) => {
          setNowPlayingOpen(false);
          setPickerTrack(t);
        }}
        onCyclePlaybackRate={() => {
          const rates = [1, 1.25, 1.5, 2, 0.75];
          setPlaybackRate((prev) => {
            const idx = rates.indexOf(prev);
            return rates[(idx + 1) % rates.length];
          });
        }}
        onSetSleepTimer={(choice) => {
          if (choice === null) {
            setSleepTimer(null);
            showToast("Sleep timer off");
          } else if (choice.mode === "end_of_track") {
            setSleepTimer({ mode: "end_of_track" });
            showToast("Will pause after this track");
          } else {
            setSleepTimer({
              mode: "minutes",
              endsAt: Date.now() + choice.minutes * 60_000,
            });
            showToast(`Sleep timer set for ${choice.minutes}m`);
          }
        }}
        onToggleAutoPlayRadio={() => {
          setAutoPlayRadio((prev) => {
            const next = !prev;
            try {
              window.localStorage.setItem("pulse_autoplay_radio", String(next));
            } catch {
              // Ignore storage error
            }
            return next;
          });
        }}
        onSelectQueueIndex={(idx) => {
          setQueueIndex(idx);
          loadAndPlayIndex(queue, idx);
        }}
      />

      {/* Add-to-Playlist Modal */}
      <PlaylistPickerModal
        track={pickerTrack}
        playlists={activePlaylists}
        onClose={() => setPickerTrack(null)}
        onSelectPlaylist={handleAddTrackToPlaylist}
        onCreatePlaylist={handleCreatePlaylist}
      />

      {/* Import Playlist Modal */}
      <ImportPlaylistModal
        open={importPlaylistOpen}
        onClose={() => setImportPlaylistOpen(false)}
        onSavePlaylist={async (playlistName, tracks) => {
          const playlistId = await handleCreatePlaylist(playlistName);
          if (user && typeof playlistId === "string") {
            for (let i = 0; i < tracks.length; i++) {
              await addCloudPlaylistTrack(user.uid, playlistId, tracks[i], i);
            }
          } else if (typeof playlistId === "number") {
            const now = Date.now();
            for (let i = 0; i < tracks.length; i++) {
              const t = tracks[i];
              await db.playlistTracks.add({
                playlistId,
                id: t.id,
                source: t.source,
                title: t.title,
                artist: t.artist,
                album: t.album,
                image: t.image,
                duration: t.duration,
                addedAt: now + i,
                order: i,
              });
            }
          }
          showToast(`Imported "${playlistName}"`);
        }}
      />

      {/* Account & Cloud Sync Modal */}
      <AccountModal
        open={accountOpen}
        user={user}
        themeMode={themeMode}
        onChangeThemeMode={setThemeMode}
        saavnQuality={saavnQuality}
        onChangeSaavnQuality={setSaavnQuality}
        offlineCount={offlineRecords.length}
        offlineBytes={totalOfflineBytes}
        bulkProgress={bulkProgress}
        onDownloadAllLibrary={() => {
          const allTracks = [
            ...activeLikes,
            ...(user
              ? []
              : allPlaylistTracks.map(toTrack)),
          ];
          void handleDownloadBatch(allTracks);
        }}
        onCancelBulkDownload={handleCancelBulkDownload}
        onExportLibrary={handleExportLibrary}
        onImportLibrary={handleImportLibrary}
        onClose={() => setAccountOpen(false)}
      />

      {/* Hidden in-app YouTube audio fallback player (controlled by Mini-Player) */}
      {ytEmbedTrack && (
        <iframe
          ref={ytIframeRef}
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
            ytEmbedTrack.id
          )}?enablejsapi=1&autoplay=1&playsinline=1&rel=0`}
          title={ytEmbedTrack.title}
          allow="autoplay; encrypted-media"
          onLoad={() => {
            ytIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: "listening" }),
              "*"
            );
          }}
          className="pointer-events-none fixed -left-[9999px] h-1 w-1 opacity-0"
        />
      )}
    </div>
  );
}
