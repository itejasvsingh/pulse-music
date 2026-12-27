"use client";

import type { User } from "firebase/auth";
import {
  Download,
  X,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PULSE_SNAPPY_SPRING } from "@/lib/motion";
import { BottomNav, type TabId } from "@/components/BottomNav";
import { DetailView, type DetailTarget } from "@/components/DetailView";
import { ConfirmSheet } from "@/components/Dialogs";
import { HomeHero } from "@/components/HomeHero";
import { HomeTab } from "@/components/HomeTab";
import { SongActionsProvider, type SongActions } from "@/components/SongRow";
import { BottomBar, DOCK_CARD } from "@/components/BottomBar";
import { MiniPlayerBar } from "@/components/MiniPlayerBar";
import type { SleepTimerState } from "@/components/NowPlayingSheet";
import { useBackStack } from "@/hooks/useBackStack";

// Imported directly, not loaded when opened: Library and the rest have to open without a connection.
import { AccountModal } from "@/components/AccountModal";
import { AiPlaylistModal } from "@/components/AiPlaylistModal";
import { DownloadsTab } from "@/components/DownloadsTab";
import { ImportPlaylistModal } from "@/components/ImportPlaylistModal";
import { LibraryTab } from "@/components/LibraryTab";
import { LikesTab } from "@/components/LikesTab";
import { NowPlayingSheet } from "@/components/NowPlayingSheet";
import { PlaylistPickerModal } from "@/components/PlaylistPickerModal";
import { PlaylistView } from "@/components/PlaylistView";
import { SearchTab } from "@/components/SearchTab";
import { SettingsSheet } from "@/components/SettingsSheet";
import { ShareCardModal } from "@/components/ShareCardModal";
import { TastePicker } from "@/components/TastePicker";
import {
  useAudioInterruptionResume,
  useMediaSession,
} from "@/hooks/useMediaSession";
import { PullToRefresh } from "@/components/PullToRefresh";
import { loadChart, refreshHome } from "@/hooks/useHomeFeed";
import { useDownloadUpgrades } from "@/hooks/useDownloadUpgrades";
import { useMixes } from "@/hooks/useMixes";
import { useNativePlayer } from "@/hooks/useNativePlayer";
import { trackEvent } from "@/lib/analytics";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import { useStayAwake } from "@/hooks/useStayAwake";
import { stayAwake } from "@/lib/keep-awake";
import { useSaveForOffline } from "@/hooks/useSaveForOffline";
import { useOfflineDownloads } from "@/hooks/useOfflineDownloads";
import { useSearch } from "@/hooks/useSearch";
import {
  findExistingCloudPlaylistId,
  isPrimarySeedAccount,
  STARTER_PLAYLIST_NAME,
} from "@/lib/account-seed";
import {
  db,
  deleteAccountOwnedCloudPlaylistFromDexie,
  dexieOutboxStore,
  getAccountOwnedPlaylistsFromDexie,
  putAccountOwnedCloudPlaylistInDexie,
  recordPlayHistoryEvent,
  recordRecentlyPlayed,
  toTrack,
  updateCloudPlaylistTracksInDexie,
} from "@/lib/db";
import {
  addCloudPlaylistTrack,
  cleanupProbePlaylist,
  createCloudPlaylist,
  deduplicateSeededCloudPlaylists,
  deleteCloudDownloadManifest,
  deleteCloudPlaylist,
  formatUserIdentifier,
  getCloudLibrarySnapshot,
  getCloudPlayHistory,
  getCloudPlaylistSnapshot,
  getUserProfile,
  importCloudLibrary,
  logCloudPlayHistoryEvent,
  mergeLocalLibraryToFirestore,
  removeCloudPlaylistTrack,
  renameCloudPlaylist,
  reorderCloudPlaylistTracks,
  replaceCloudPlaylistContents,
  subscribeAuth,
  subscribeCloudDownloadsManifest,
  subscribeCloudLibraryMeta,
  subscribeCloudLikes,
  subscribeCloudPlaylistTracks,
  subscribeCloudPlaylists,
  toggleCloudLike,
  updateCloudPlaylistMeta,
  upsertCloudDownloadManifest,
  upsertCloudLibraryMeta,
  upsertSeededCloudPlaylist,
  type CloudDownloadManifest,
  type CloudLikedTrack,
  type CloudPlaylist,
  type CloudPlaylistTrack,
} from "@/lib/firebase";
import {
  computeCrossfadeGains,
  type EqPresetId,
  type LocalAudioEqGraph,
} from "@/lib/audio-eq";
import { isExactTrackMatch } from "@/lib/matcher";
import { computeListeningStats, shouldLogPlayEvent } from "@/lib/listening-stats";
import { smartReorderTracks } from "@/lib/smart-reorder";
import {
  enqueueOutboxOperation,
  replayOutboxOperations,
  type OutboxOperationType,
} from "@/lib/offline-outbox";
import {
  applySaavnReplacementsToLatestPlaylist,
  canMigrateSaavnPlaylistsForAccount,
  deduplicatePlaylistTracksPreferringSaavn,
  migratePlaylistsToSaavn,
  selectTargetSaavnPlaylists,
} from "@/lib/saavn-playlist-migration";
import {
  evictCachedStreamUrl,
  fetchYouTubeRenderStreamUrl,
  getStoragePersistenceStatus,
  requestPersistentStorage,
  resolveDeezerTrack,
  loadSong,
  resolvePlayableAudio,
  saveMissingCovers,
  shouldDeleteOfflineTrack,
  type StoragePersistenceStatus,
} from "@/lib/offline";
import type {
  DeezerTrack,
  LibraryPin,
  PlayHistoryEvent,
  PlaylistFolder,
  RepeatMode,
  ThemeMode,
  Track,
} from "@/lib/types";
import { SPOTIFY_LIKED_SEED_SYNC_KEY } from "@/lib/spotify-liked-seed";
import { useLiveQuery } from "@/lib/useLiveQuery";
import { languageLabel } from "@/lib/languages";
import { summarizePlaylist, type PlaylistSummary } from "@/lib/library-groups";
import { getNativePlayer } from "@/lib/native-player";
import { isAppleMobile, isInstalled } from "@/lib/platform";
import { WhenShown } from "@/components/WhenShown";
import { ProgressBar } from "@/components/DownloadProgress";
import { formatBytes, songTitle } from "@/lib/format";
import { setSavedCovers } from "@/lib/saved-covers";
import { getOpenSheets, subscribeToSheets } from "@/lib/sheet-stack";
import { readTaste, saveTaste, type TastePreferences } from "@/lib/taste";

async function fetchRadioTracks(track: Track): Promise<Track[]> {
  const params = new URLSearchParams({
    id: track.id,
    source: track.source,
    title: track.title,
    artist: track.artist,
  });
  const res = await fetch(`/api/music/related?${params.toString()}`);
  if (!res.ok) throw new Error(`Radio lookup failed (HTTP ${res.status})`);
  const data = (await res.json()) as { tracks?: Track[] };
  return data.tracks ?? [];
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

/** Seconds. Songs fade out or end in silence, so nothing is missed. */
const HANDOFF_BEFORE_END = 0.06;

export default function PulseApp() {
  const [activeTab, setActiveTab] = useState<TabId>("discover");

  const {
    query,
    setQuery,
    searchResults,
    searching,
    searchError,
    submittedQuery,
    suggestions,
    runSearch,
    clearSearch,
  } = useSearch();

  // Discover drill-down navigation stack & Deezer fallback state
  const [discoverViewStack, setDiscoverViewStack] = useState<
    DetailTarget[]
  >([]);
  const discoverView =
    discoverViewStack.length > 0
      ? discoverViewStack[discoverViewStack.length - 1]
      : null;
  const [, setUnavailableDeezerIds] = useState<Set<string>>(
    () => new Set()
  );
  const [, setResolvingDeezerId] = useState<string | null>(
    null
  );
  const deezerMetaByIdRef = useRef<Map<string, DeezerTrack>>(new Map());

  // Playlists tab state
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<
    string | number | null
  >(null);
  const [pickerTrack, setPickerTrack] = useState<Track | null>(null);
  const [importPlaylistOpen, setImportPlaylistOpen] = useState(false);

  // Firebase Auth & Cloud state
  const [user, setUser] = useState<User | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [taste, setTaste] = useState<TastePreferences | null>(null);
  const [tastePicker, setTastePicker] = useState<"closed" | "welcome" | "settings">("closed");
  const closeTastePicker = useCallback(() => {
    setTastePicker("closed");
    try {
      localStorage.setItem("pulse_welcome_seen", "true");
    } catch {
      // Private browsing
    }
  }, []);
  const [deletingPlaylist, setDeletingPlaylist] = useState<PlaylistSummary | null>(null);
  /** History has been read from storage, so having none means it's a new user. */
  const [historyRead, setHistoryRead] = useState(false);
  const [heroVisible, setHeroVisible] = useState(false);
  /** Where Likes or Downloads was opened from, so Back returns there. */
  const [libraryPageFrom, setLibraryPageFrom] = useState<TabId>("playlists");
  const [openSheets, setOpenSheets] = useState(getOpenSheets);
  useEffect(
    () =>
      // Not urgent: drawing this whole page at once would make the sheet that is sliding in stutter
      subscribeToSheets(() => {
        const sheets = getOpenSheets();
        startTransition(() => setOpenSheets(sheets));
      }),
    []
  );
  const [onboardingPrompt, setOnboardingPrompt] = useState(false);
  /** Known to have no account here, rather than still checking. */
  const [signedOut, setSignedOut] = useState(false);
  const authPromptCheckedRef = useRef(false);
  const [cloudLikes, setCloudLikes] = useState<CloudLikedTrack[]>([]);
  const [cloudPlaylists, setCloudPlaylists] = useState<CloudPlaylist[]>([]);
  const [cloudPlaylistTracks, setCloudPlaylistTracks] = useState<
    CloudPlaylistTrack[]
  >([]);
  const [cloudDownloads, setCloudDownloads] = useState<CloudDownloadManifest[]>(
    []
  );
  const [saavnAccountCheck, setSaavnAccountCheck] = useState<{
    uid: string;
    allowed: boolean;
  } | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    "idle" | "syncing" | "synced" | "failed"
  >("idle");
  const [optimisticLikes, setOptimisticLikes] = useState<
    Record<string, boolean>
  >({});
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  // Player state (dual-deck gapless/crossfade + isolated local-only EQ deck)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);
  const localEqAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<"A" | "B" | "EQ">("A");
  const eqGraphRef = useRef<LocalAudioEqGraph | null>(null);
  const preloadedNextRef = useRef<{
    index: number;
    track: Track;
    url: string;
    fallbackUrl?: string;
    isOffline: boolean;
    cleanup: () => void;
    deck: "A" | "B";
  } | null>(null);
  /** Loading the whole next song, so it follows without a gap. */
  const nextSongLoadRef = useRef<AbortController | null>(null);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preloadingIndexRef = useRef<number | null>(null);
  const preloadRetryAtRef = useRef<number>(0);
  const radioExtendedForRef = useRef<string | null>(null);
  const backgroundSkipsRef = useRef<number>(0);
  const linkRefreshRef = useRef<{ id: string; at: number } | null>(null);
  const lastFailureRef = useRef<{
    id: string;
    time: number;
    at: number;
    playedSince: boolean;
  } | null>(null);
  const crossfadeRafRef = useRef<number>(0);
  const isCrossfadingRef = useRef<boolean>(false);
  const [crossfadeSeconds, setCrossfadeSeconds] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const saved = Number(localStorage.getItem("pulse_crossfade_sec") || "0");
    return Number.isFinite(saved) ? Math.min(12, Math.max(0, saved)) : 0;
  });
  const [eqPreset, setEqPreset] = useState<EqPresetId>(() => {
    if (typeof window === "undefined") return "flat";
    const saved = localStorage.getItem("pulse_eq_preset") as EqPresetId | null;
    return saved || "flat";
  });
  const crossfadeSecondsRef = useRef<number>(crossfadeSeconds);
  const eqPresetRef = useRef<EqPresetId>(eqPreset);
  const cleanupRef = useRef<(() => void) | null>(null);
  const playTapTimeRef = useRef<number | null>(null);
  const sessionRestoredRef = useRef<boolean>(false);
  const userPausedRef = useRef<boolean>(false);
  const wasInterruptedRef = useRef<boolean>(false);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const playReqSeqRef = useRef<number>(0);
  const currentTrackRef = useRef<Track | null>(null);
  const currentTimeRef = useRef<number>(0);
  const playbackTimeListenersRef = useRef<Set<(time: number) => void>>(new Set());
  const nowPlayingOpenRef = useRef<boolean>(false);
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const previousQueuesRef = useRef<Array<{ queue: Track[]; queueIndex: number }>>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingTrack, setIsLoadingTrack] = useState(false);
  const [isOfflinePlayback, setIsOfflinePlayback] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>("off");
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [showA2hsHint, setShowA2hsHint] = useState<boolean>(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [aiPlaylistOpen, setAiPlaylistOpen] = useState(false);
  const [shareCardData, setShareCardData] = useState<{
    track: Track;
    lyricLines?: string[];
  } | null>(null);
  const [playerMenuOpen, setPlayerMenuOpen] = useState(false);
  const [nowPlayingInitialView, setNowPlayingInitialView] = useState<
    "player" | "queue" | "lyrics"
  >("player");
  // Android Back button: close the top-most open layer instead of leaving the app.
  // Order matters: top-most layer first.
  const onLibraryPage = activeTab === "likes" || activeTab === "downloads";
  const closeDetail = () => setDiscoverViewStack((stack) => stack.slice(0, -1));
  useBackStack([
    ...[...openSheets].reverse().map((sheet) => ({ active: true, close: sheet.close })),
    { active: shareCardData !== null, close: () => setShareCardData(null) },
    { active: pickerTrack !== null, close: () => setPickerTrack(null) },
    { active: importPlaylistOpen, close: () => setImportPlaylistOpen(false) },
    { active: accountOpen, close: () => setAccountOpen(false) },
    { active: aiPlaylistOpen, close: () => setAiPlaylistOpen(false) },
    { active: nowPlayingOpen && playerMenuOpen, close: () => setPlayerMenuOpen(false) },
    {
      active: nowPlayingOpen && nowPlayingInitialView !== "player",
      close: () => setNowPlayingInitialView("player"),
    },
    { active: nowPlayingOpen, close: () => setNowPlayingOpen(false) },
    ...discoverViewStack.map(() => ({ active: true, close: closeDetail })),
    { active: activeTab === "playlists" && selectedPlaylistId !== null, close: () => setSelectedPlaylistId(null) },
    { active: activeTab === "search" && (submittedQuery !== "" || query !== ""), close: clearSearch },
    { active: onLibraryPage, close: () => setActiveTab(libraryPageFrom) },
    {
      active: activeTab !== "discover" && !(onLibraryPage && libraryPageFrom === "discover"),
      close: () => setActiveTab("discover"),
    },
  ]);
  useScrollMemory(
    [activeTab, activeTab === "playlists" ? selectedPlaylistId ?? "" : "", ...discoverViewStack.map((v) => `${v.type}:${v.id}`)]
      .filter(Boolean)
      .join("/")
  );
  useEffect(() => {
    nowPlayingOpenRef.current = nowPlayingOpen;
  }, [nowPlayingOpen]);
  const [ytEmbedTrack, setYtEmbedTrack] = useState<Track | null>(null);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>(null);
  const [autoPlayRadio, setAutoPlayRadio] = useState<boolean>(true);
  const themeHydratedRef = useRef(false);
  const activeFallbackUrlRef = useRef<string | null>(null);
  const cloudMergePromisesRef = useRef(new Map<string, Promise<boolean>>());
  const saavnMigrationRunningRef = useRef(false);
  const checkedTheOneInSessionRef = useRef(false);
  const selectedPlaylistIdRef = useRef<string | number | null>(null);
  useEffect(() => {
    selectedPlaylistIdRef.current = selectedPlaylistId;
  }, [selectedPlaylistId]);
  const ytRetryStageRef = useRef<Record<string, number>>({});
  const restoredResumePosRef = useRef<number>(0);
  const offlineIdSetRef = useRef<Set<string>>(new Set());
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
    () =>
      db.playlists
        .filter((playlist) => !playlist.accountUid)
        .sortBy("createdAt")
        .then((items) => items.reverse()),
    [],
    []
  );
  const allPlaylistTracks = useLiveQuery(
    () =>
      db.playlistTracks
        .filter((track) => !track.accountUid)
        .sortBy("addedAt")
        .then((items) => items.reverse()),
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

  const [storagePersistence, setStoragePersistence] =
    useState<StoragePersistenceStatus>("best-effort");
  const [libraryPins, setLibraryPins] = useState<LibraryPin[]>([]);
  const [playlistFolders, setPlaylistFolders] = useState<PlaylistFolder[]>([]);
  const [cloudPlayHistory, setCloudPlayHistory] = useState<PlayHistoryEvent[]>(
    []
  );
  const [statsNowMs, setStatsNowMs] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setStatsNowMs(Date.now()), 0);
    return () => clearTimeout(id);
  }, []);
  const localPlayHistory = useLiveQuery(
    () => db.playHistory.orderBy("playedAt").reverse().limit(300).toArray(),
    [],
    []
  );
  const loggedPlayTrackIdRef = useRef<string | null>(null);

  const activeLikes: Track[] = useMemo(
    () => (user ? cloudLikes : likedRecords.map(toTrack)),
    [user, cloudLikes, likedRecords]
  );

  const activePlaylists = useMemo(
    () => (user ? cloudPlaylists : playlists),
    [user, cloudPlaylists, playlists]
  );
  const canMigrateSaavnPlaylists = Boolean(
    user &&
      saavnAccountCheck?.uid === user.uid &&
      saavnAccountCheck.allowed
  );

  const likedIdSet = useMemo(() => {
    const next = new Set(activeLikes.map((r) => r.id));
    for (const [id, liked] of Object.entries(optimisticLikes)) {
      if (liked) next.add(id);
      else next.delete(id);
    }
    return next;
  }, [activeLikes, optimisticLikes]);
  const offlineIdSet = useMemo(
    () => new Set(offlineRecords.map((r) => r.id)),
    [offlineRecords]
  );
  useEffect(() => setSavedCovers(offlineRecords), [offlineRecords]);
  useEffect(() => {
    if (!isOnline) return;
    // Once things have settled, and only for what an earlier download left out
    const timer = setTimeout(() => {
      saveMissingCovers().catch((error: unknown) => console.warn("Saving missing covers failed", error));
    }, 8000);
    return () => clearTimeout(timer);
  }, [isOnline]);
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
    sleepTimer,
    playbackRate,
    autoPlayRadio,
    queue,
    queueIndex,
    repeatMode,
    shuffle,
  ]);

  useEffect(() => {
    if (audioARef.current && !audioRef.current) {
      audioRef.current = audioARef.current;
    }
  }, []);

  useEffect(() => {
    crossfadeSecondsRef.current = crossfadeSeconds;
    if (typeof window !== "undefined") {
      localStorage.setItem("pulse_crossfade_sec", String(crossfadeSeconds));
    }
  }, [crossfadeSeconds]);

  useEffect(() => {
    eqPresetRef.current = eqPreset;
    if (typeof window !== "undefined") {
      localStorage.setItem("pulse_eq_preset", eqPreset);
    }
    if (eqGraphRef.current) {
      eqGraphRef.current.applyPreset(eqPreset);
    }
  }, [eqPreset]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const showToast = useCallback(
    (msg: string, action?: { label: string; onAction: () => void }) => {
      setToast({
        message: msg,
        actionLabel: action?.label,
        onAction: action?.onAction,
      });
    },
    []
  );

  const emitPlaybackTime = useCallback(
    (time: number) => {
      currentTimeRef.current = time;
      for (const listener of playbackTimeListenersRef.current) {
        listener(time);
      }
      const active = currentTrackRef.current;
      if (
        active &&
        shouldLogPlayEvent(time, loggedPlayTrackIdRef.current === active.id)
      ) {
        loggedPlayTrackIdRef.current = active.id;
        void recordPlayHistoryEvent(active)
          .then((event) => {
            if (!event || !user?.uid) return;
            const isOffline =
              typeof navigator !== "undefined" && navigator.onLine === false;
            if (isOffline) {
              return enqueueOutboxOperation(
                dexieOutboxStore,
                user.uid,
                "log_play_event",
                { event }
              );
            }
            return logCloudPlayHistoryEvent(user.uid, event).catch(() =>
              enqueueOutboxOperation(
                dexieOutboxStore,
                user.uid,
                "log_play_event",
                { event }
              )
            );
          })
          .catch(() => {});
      }
    },
    [user]
  );

  const subscribePlaybackTime = useCallback(
    (listener: (time: number) => void) => {
      playbackTimeListenersRef.current.add(listener);
      listener(currentTimeRef.current);
      return () => {
        playbackTimeListenersRef.current.delete(listener);
      };
    },
    []
  );

  // Storage persistence status check + request helper
  useEffect(() => {
    void getStoragePersistenceStatus().then(setStoragePersistence);
  }, [offlineRecords.length]);

  const handleRequestPersistence = useCallback(async () => {
    const status = await requestPersistentStorage();
    setStoragePersistence(status);
    showToast(
      status === "persistent"
        ? "Persistent storage enabled"
        : "Browser kept Best-Effort storage — add Pulse to Home Screen on iOS"
    );
  }, [showToast]);

  // Library Pins & Folders sync + Cloud Play History + Outbox Replay
  useEffect(() => {
    if (!user?.uid) {
      let cancelled = false;
      void db.syncMeta
        .get("library_meta:local")
        .then((rec) => {
          if (cancelled || !rec?.value) return;
          try {
            const parsed = JSON.parse(rec.value) as {
              pins?: LibraryPin[];
              folders?: PlaylistFolder[];
            };
            setLibraryPins(Array.isArray(parsed.pins) ? parsed.pins : []);
            setPlaylistFolders(
              Array.isArray(parsed.folders) ? parsed.folders : []
            );
          } catch {
            // Ignore malformed local meta
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    const unsubMeta = subscribeCloudLibraryMeta(user.uid, (meta) => {
      setLibraryPins(meta.pins);
      setPlaylistFolders(meta.folders);
    });
    void getCloudPlayHistory(user.uid, 300)
      .then(setCloudPlayHistory)
      .catch(() => {});

    const flushOutbox = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        return;
      }
      void replayOutboxOperations(dexieOutboxStore, user.uid, async (entry) => {
        const p = entry.payload;
        switch (entry.op) {
          case "toggle_like":
            await toggleCloudLike(
              user.uid,
              p.track as Track,
              Boolean(p.currentlyLiked)
            );
            break;
          case "create_playlist":
            await createCloudPlaylist(user.uid, String(p.name || "Playlist"));
            break;
          case "rename_playlist":
            await renameCloudPlaylist(
              user.uid,
              String(p.playlistId),
              String(p.name)
            );
            break;
          case "delete_playlist":
            await deleteCloudPlaylist(user.uid, String(p.playlistId));
            break;
          case "add_playlist_track":
            await addCloudPlaylistTrack(
              user.uid,
              String(p.playlistId),
              p.track as Track
            );
            break;
          case "remove_playlist_track":
            await removeCloudPlaylistTrack(
              user.uid,
              String(p.playlistId),
              String(p.trackId)
            );
            break;
          case "reorder_playlist_tracks":
            await reorderCloudPlaylistTracks(
              user.uid,
              String(p.playlistId),
              (p.orderedTrackIds as string[]) || []
            );
            break;
          case "update_playlist_meta":
            await updateCloudPlaylistMeta(
              user.uid,
              String(p.playlistId),
              (p.meta as { folderId?: string; excludeFromTaste?: boolean }) || {}
            );
            break;
          case "upsert_library_meta":
            await upsertCloudLibraryMeta(
              user.uid,
              p.meta as { pins?: LibraryPin[]; folders?: PlaylistFolder[] }
            );
            break;
          case "upsert_download_manifest":
            await upsertCloudDownloadManifest(user.uid, p.track as Track);
            break;
          case "delete_download_manifest":
            await deleteCloudDownloadManifest(user.uid, String(p.trackId));
            break;
          case "log_play_event":
            await logCloudPlayHistoryEvent(
              user.uid,
              p.event as PlayHistoryEvent
            );
            break;
        }
      });
    };

    flushOutbox();
    window.addEventListener("online", flushOutbox);
    return () => {
      unsubMeta();
      window.removeEventListener("online", flushOutbox);
    };
  }, [user?.uid]);

  const syncOrEnqueue = useCallback(
    async (
      op: OutboxOperationType,
      payload: Record<string, unknown>,
      onlineAction: () => Promise<unknown>
    ) => {
      if (!user?.uid) return;
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      if (isOffline) {
        await enqueueOutboxOperation(dexieOutboxStore, user.uid, op, payload);
        return;
      }
      try {
        await onlineAction();
      } catch {
        await enqueueOutboxOperation(dexieOutboxStore, user.uid, op, payload);
      }
    },
    [user]
  );

  const listeningStats = useMemo(() => {
    const excludedIds = new Set<string>();
    const excludedPlaylistIds = new Set(
      activePlaylists
        .filter((pl) => pl.excludeFromTaste && pl.id !== undefined)
        .map((pl) => String(pl.id))
    );
    if (excludedPlaylistIds.size > 0 && !user) {
      for (const pt of allPlaylistTracks) {
        if (excludedPlaylistIds.has(String(pt.playlistId))) {
          excludedIds.add(pt.id);
        }
      }
    }
    const mergedEvents = [...localPlayHistory, ...cloudPlayHistory];
    const dedup = new Map<string, PlayHistoryEvent>();
    for (const ev of mergedEvents) {
      dedup.set(`${ev.playedAt}:${ev.trackId}`, ev);
    }
    return computeListeningStats([...dedup.values()], excludedIds, statsNowMs);
  }, [
    activePlaylists,
    allPlaylistTracks,
    cloudPlayHistory,
    localPlayHistory,
    statsNowMs,
    user,
  ]);

  const reportPlayRejection = useCallback(
    (error: unknown, trackId?: string) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (process.env.NODE_ENV === "development") {
        console.warn("[Pulse] Audio play() was rejected", { trackId, error });
      }
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        showToast("Playback was blocked. Tap Play to try again.");
      } else {
        showToast("Playback could not start. Tap Play to retry.");
      }
    },
    [showToast]
  );

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      trackEvent("pwa_installed", { platform: navigator.platform });
      setInstallPrompt(null);
      setShowA2hsHint(false);
      try {
        localStorage.setItem("pulse_a2hs_dismissed", "1");
      } catch {
        // Installation should still complete if storage is unavailable.
      }
    };

    window.addEventListener(
      "beforeinstallprompt",
      handleBeforeInstallPrompt as EventListener
    );
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt as EventListener
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (!installPrompt) {
      showToast(
        isAppleMobile()
          ? "Tap Share, then Add to Home Screen"
          : "Open your browser menu and choose Install app or Add to Home screen"
      );
      return;
    }

    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      trackEvent("pwa_install_prompt", { outcome: choice.outcome, platform: navigator.platform });
      if (choice.outcome === "accepted") {
        showToast("Installing Pulse...");
      }
    } catch (error) {
      console.warn("[Pulse] PWA install prompt failed", error);
      showToast("Could not open the install prompt. Use your browser menu.");
    } finally {
      setInstallPrompt(null);
    }
  }, [installPrompt, showToast]);

  const {
    restoringDownloads,
    downloadProgress,
    downloadStatus,
    downloadErrors,
    bulkProgress,
    downloadingSongs,
    handleDownloadTrack,
    handleCancelBulkDownload,
    handleDownloadBatch,
    handleCancelDownload,
    handleClearAllDownloads,
    handleRestoreDownloads,
    handleDeleteOffline,
    handleCleanupOrphanedDownloads,
  } = useOfflineDownloads({
    user,
    offlineIdSet,
    offlineIdSetRef,
    missingManifestTracks,
    showToast,
  });

  const upgrades = useDownloadUpgrades({ downloads: offlineRecords, currentTrackRef, showToast });

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.actionLabel ? 4200 : 2800);
    return () => clearTimeout(timer);
  }, [toast]);

  const darkTop = (nowPlayingOpen && currentTrack !== null) || heroVisible;
  // Apply dark class on <html> and update theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = () => {
      const isDark =
        themeMode === "dark" || (themeMode === "system" && mq.matches);
      root.classList.toggle("dark", isDark);
      // The player and the top of Home are always dark. These match them and --background.
      const barColor = darkTop ? "#14121f" : isDark ? "#0c0b12" : "#f7f5fa";
      const metas = document.querySelectorAll('meta[name="theme-color"]');
      metas.forEach((m) =>
        m.setAttribute("content", barColor)
      );
      getNativePlayer()?.setBars(barColor, isDark || darkTop);
    };

    apply();
    if (themeHydratedRef.current) {
      try {
        localStorage.setItem("pulse_theme", themeMode);
      } catch {
        // Ignore storage errors
      }
    }
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [themeMode, darkTop]);

  // Hydrate client-only browser preferences after mount to prevent hydration mismatch (#418)
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedTheme = localStorage.getItem("pulse_theme");
        if (
          savedTheme === "light" ||
          savedTheme === "dark" ||
          savedTheme === "system"
        ) {
          setThemeMode(savedTheme);
        }
        const savedAutoPlay = window.localStorage.getItem(
          "pulse_autoplay_radio"
        );
        if (savedAutoPlay !== null) {
          setAutoPlayRadio(savedAutoPlay === "true");
        }
        if (localStorage.getItem("pulse_a2hs_dismissed") !== "1") {
          const isMobile = /Android/i.test(navigator.userAgent) || isAppleMobile();
          setShowA2hsHint(isMobile && !isInstalled() && !getNativePlayer());
        }
      } catch {
        // Ignore storage errors
      } finally {
        themeHydratedRef.current = true;
      }
      setIsOnline(navigator.onLine);
    });
    return () => {
      cancelled = true;
    };
  }, []);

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

  // Taste, history and the welcome questions for someone new
  useEffect(() => {
    let cancelled = false;
    Promise.all([db.recentlyPlayed.count(), db.likedTracks.count(), db.playlists.count()])
      .then((counts) => {
        if (cancelled) return;
        const saved = readTaste();
        setTaste(saved);
        setHistoryRead(true);
        const isNew = counts.every((count) => count === 0) && !saved;
        if (signedOut && isNew && localStorage.getItem("pulse_welcome_seen") !== "true") setTastePicker("welcome");
      })
      .catch(() => setHistoryRead(true));
    return () => {
      cancelled = true;
    };
  }, [signedOut]);

  // Subscribe to Firebase Auth
  useEffect(() => {
    let uid: string | null = null;
    return subscribeAuth((fbUser) => {
      setUser(fbUser);
      // The answer comes a moment after the app opens: don't close a playlist opened meanwhile
      if ((fbUser?.uid ?? null) !== uid) setSelectedPlaylistId(null);
      uid = fbUser?.uid ?? null;
      if (!authPromptCheckedRef.current) {
        authPromptCheckedRef.current = true;
        if (!fbUser && typeof window !== "undefined") {
          setSignedOut(true);
        }
      }
      if (fbUser && typeof window !== "undefined") {
        window.localStorage.setItem("pulse_account_prompt_seen", "true");
        setOnboardingPrompt(false);
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!user) return;

    void getUserProfile(user.uid).then((profile) => {
      if (!cancelled) {
        setSaavnAccountCheck({
          uid: user.uid,
          allowed: canMigrateSaavnPlaylistsForAccount(
            user,
            profile?.phoneNumber
          ),
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [user]);

  // On sign-in: merge local Dexie library once (persisted in IndexedDB), then listen to Firestore
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;

    const mergePromise = mergeLocalLibraryToFirestore(uid);
    cloudMergePromisesRef.current.set(uid, mergePromise);
    mergePromise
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
    const activePlId = selectedPlaylistId;
    return subscribeCloudPlaylistTracks(
      user.uid,
      activePlId,
      (incoming) => {
        setCloudPlaylistTracks((prev) => {
          if (
            prev.length === 0 ||
            prev[0]?.playlistId !== activePlId ||
            prev.length !== incoming.length
          ) {
            return incoming;
          }
          return incoming.map((inc, idx) => {
            if (inc.source === "saavn") return inc;
            const prevAtIdx = prev[idx];
            if (
              prevAtIdx &&
              prevAtIdx.source === "saavn" &&
              (prevAtIdx.id === inc.id ||
                prevAtIdx.title.trim().toLowerCase() ===
                  inc.title.trim().toLowerCase())
            ) {
              return prevAtIdx;
            }
            return inc;
          });
        });
        // Update local Dexie cache to keep playlist metadata in sync
        updateCloudPlaylistTracksInDexie(user.uid, activePlId, incoming).catch(
          (err) => {
            console.warn(
              "[Pulse] Failed to update local playlist cache:",
              err
            );
          }
        );
      }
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

  const SILENT_WAV =
    "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

  const unlockAudio = useCallback(() => {
    if (getNativePlayer()) return;
    stayAwake();
    // The second player is only for blending songs
    const players = crossfadeSecondsRef.current > 0 ? [audioARef.current, audioBRef.current] : [audioARef.current];
    for (const el of players) {
      if (el && !el.src) {
        el.src = SILENT_WAV;
        el.play().catch(() => {});
      }
    }
  }, []);

  const cancelPreloadAndCrossfade = useCallback(() => {
    if (crossfadeRafRef.current) {
      cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = 0;
    }
    isCrossfadingRef.current = false;
    preloadingIndexRef.current = null;
    nextSongLoadRef.current?.abort();
    nextSongLoadRef.current = null;
    if (handoffTimerRef.current) clearTimeout(handoffTimerRef.current);
    handoffTimerRef.current = null;
    if (preloadedNextRef.current) {
      const pre = preloadedNextRef.current;
      preloadedNextRef.current = null;
      const standby = pre.deck === "A" ? audioARef.current : audioBRef.current;
      if (standby && standby !== audioRef.current && standby.getAttribute("src")) {
        standby.pause();
        standby.volume = 1;
        standby.removeAttribute("src");
        standby.load();
      }
      pre.cleanup();
    }
    if (audioRef.current) {
      audioRef.current.volume = 1;
    }
  }, []);

  const computeNextQueueIndex = useCallback(
    (
      curQueue: Track[],
      curIdx: number,
      curRepeat: RepeatMode,
      curShuffle: boolean
    ): number | null => {
      if (curQueue.length === 0 || curRepeat === "one") return null;
      if (curShuffle && curQueue.length > 1) {
        let nextIdx = curIdx;
        let guard = 0;
        while (nextIdx === curIdx && guard < 8) {
          nextIdx = Math.floor(Math.random() * curQueue.length);
          guard++;
        }
        return nextIdx === curIdx ? (curIdx + 1) % curQueue.length : nextIdx;
      }
      const nextIdx = curIdx + 1;
      if (nextIdx >= curQueue.length) {
        return curRepeat === "all" ? 0 : null;
      }
      return nextIdx;
    },
    []
  );

  const loadAndPlayIndexRef = useRef<
    (list: Track[], index: number, resumeAtSeconds?: number) => Promise<void>
  >(async () => {});

  // While the app is hidden, a silent page gets suspended and the YouTube iframe cannot
  // start, so move on to the next track instead. Capped so a dead network cannot loop.
  const skipFailedTrackInBackground = useCallback(
    (list: Track[], index: number): boolean => {
      if (document.visibilityState !== "hidden") return false;
      if (backgroundSkipsRef.current >= 3) return false;
      const nextIdx = computeNextQueueIndex(
        list,
        index,
        repeatModeRef.current,
        shuffleRef.current
      );
      if (nextIdx === null || nextIdx === index) return false;
      backgroundSkipsRef.current += 1;
      void loadAndPlayIndexRef.current(list, nextIdx);
      return true;
    },
    [computeNextQueueIndex]
  );

  // The song that is ready to follow is no longer the next one: let go of it, and the right one is loaded
  useEffect(() => {
    const pre = preloadedNextRef.current;
    if (!pre || isCrossfadingRef.current) return;
    const next = computeNextQueueIndex(queue, queueIndex, repeatMode, shuffle);
    const stillNext = queue[pre.index]?.id === pre.track.id && next !== null && (shuffle ? pre.index !== queueIndex : pre.index === next);
    if (!stillNext) cancelPreloadAndCrossfade();
  }, [cancelPreloadAndCrossfade, computeNextQueueIndex, queue, queueIndex, repeatMode, shuffle]);

  // Core audio loader with sequence counter to prevent track-switch races and blob leaks
  const loadAndPlayIndex = useCallback(
    async (list: Track[], index: number, resumeAtSeconds?: number) => {
      let track = list[index];
      const primaryDeckEl = audioARef.current ?? audioRef.current;
      if (!track || !primaryDeckEl) return;

      cancelPreloadAndCrossfade();
      const reqId = ++playReqSeqRef.current;
      restoredResumePosRef.current = 0;

      const native = getNativePlayer();
      if (native) {
        loggedPlayTrackIdRef.current = null;
        setQueueIndex(index);
        setIsLoadingTrack(true);
        setCurrentTime(resumeAtSeconds ?? 0);
        setDuration(track.duration || 0);
        native.play(list, index, resumeAtSeconds);
        return;
      }

      userPausedRef.current = false;
      const currentActiveEl = audioRef.current;
      for (const el of [audioARef.current, audioBRef.current]) {
        if (el && el !== currentActiveEl) {
          el.pause();
          el.volume = 1;
        }
      }
      if ("mediaSession" in navigator) {
        navigator.mediaSession.playbackState = "playing";
      }
      if (playTapTimeRef.current === null) {
        playTapTimeRef.current = performance.now();
      }
      loggedPlayTrackIdRef.current = null;
      setQueueIndex(index);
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
      let targetAudio: HTMLAudioElement = primaryDeckEl;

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

        const resolved = await resolvePlayableAudio(track);
        if (reqId !== playReqSeqRef.current) {
          resolved.cleanup();
          return;
        }
        cleanupRef.current = resolved.cleanup;
        activeFallbackUrlRef.current = resolved.fallbackUrl ?? null;
        ytRetryStageRef.current[track.id] = 0;
        setIsOfflinePlayback(resolved.isOffline);

        const nextDeck: "A" | "B" = activeDeckRef.current === "B" ? "B" : "A";
        targetAudio = (nextDeck === "B" ? audioBRef.current : audioARef.current) ?? primaryDeckEl;
        activeDeckRef.current = nextDeck;
        audioRef.current = targetAudio;
        targetAudio.volume = 1;
        targetAudio.src = resolved.url;
        // A position set before any audio loaded (session restore) carries over to the next src
        targetAudio.currentTime = 0;
        targetAudio.playbackRate = playbackRateRef.current;
        if (resumeAtSeconds && resumeAtSeconds > 0) {
          const applyResumeSeek = () => {
            if (reqId !== playReqSeqRef.current) return;
            const dur = targetAudio.duration;
            const target =
              Number.isFinite(dur) && dur > 0
                ? Math.min(resumeAtSeconds, dur)
                : resumeAtSeconds;
            targetAudio.currentTime = target;
          };
          if (targetAudio.readyState >= 1) {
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
              targetAudio.removeEventListener("loadedmetadata", onLoaded);
              targetAudio.removeEventListener("error", onErr);
              resumeCleanup = null;
            };
            targetAudio.addEventListener("loadedmetadata", onLoaded, { once: true });
            targetAudio.addEventListener("error", onErr, { once: true });
          }
        }
        await targetAudio.play();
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
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          // Blocked in the background: resume as soon as the app is opened again
          wasInterruptedRef.current = document.visibilityState === "hidden";
          setIsPlaying(false);
          reportPlayRejection(err, track.id);
          return;
        }
        if (track.fallbackTrack) {
          const fallback = track.fallbackTrack;
          setQueue((prev) => {
            const next = [...prev];
            if (next[index]?.id === track.id) {
              next[index] = fallback;
            }
            return next;
          });
          showToast(`Switched to ${fallback.source === "youtube" ? "YouTube" : "Saavn"} stream`);
          void loadAndPlayIndexRef.current(
            list.map((item, i) => (i === index ? fallback : item)),
            index
          );
          return;
        }
        if (skipFailedTrackInBackground(list, index)) return;
        if (track.source === "youtube" && !track.id.startsWith("dz:")) {
          userPausedRef.current = true;
          wasInterruptedRef.current = false;
          targetAudio.pause();
          targetAudio.removeAttribute("src");
          targetAudio.load();
          setYtEmbedTrack(track);
          setIsPlaying(true);
          showToast("Playing in YouTube player: works only while the screen is on.");
        } else {
          setIsPlaying(false);
          const msg =
            err instanceof Error ? err.message : "Unable to play this track";
          if (process.env.NODE_ENV === "development") {
            console.warn("[Pulse] Audio playback failed", {
              trackId: track.id,
              source: track.source,
              error: err,
            });
          }
          showToast(msg);
        }
      } finally {
        if (reqId === playReqSeqRef.current) {
          setIsLoadingTrack(false);
        }
      }
    },
    [cancelPreloadAndCrossfade, findOfflineMatchForDeezer, reportPlayRejection, showToast, skipFailedTrackInBackground]
  );

  useEffect(() => {
    loadAndPlayIndexRef.current = loadAndPlayIndex;
  }, [loadAndPlayIndex]);

  const [playbackOrigin, setPlaybackOrigin] = useState<{
    tab: TabId;
    playlistId?: string | number | null;
    /** A mix, chart, album or artist. */
    label?: string;
  }>({ tab: "discover" });

  const originLabel =
    playbackOrigin.label ??
    (    playbackOrigin.tab === "likes"
      ? "Liked songs"
      : playbackOrigin.tab === "downloads"
        ? "Downloads"
        : playbackOrigin.tab === "playlists"
          ? [...playlists, ...cloudPlaylists].find((p) => p.id === playbackOrigin.playlistId)?.name ?? "Library"
          : playbackOrigin.tab === "search"
            ? "Search"
            : "Home");

  const handlePlayDiscoverList = useCallback(
    (tracks: Track[], index: number, doShuffle = false, label?: string) => {
      if (tracks.length === 0) return;
      setPlaybackOrigin({ tab: activeTab, label });
      playTapTimeRef.current = performance.now();
      unlockAudio();
      const ordered = [...tracks];
      let startIdx = index;
      if (doShuffle) {
        for (let i = ordered.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
        }
        startIdx = 0;
        setShuffle(true);
      }
      setQueue(ordered);
      setQueueIndex(startIdx);
      setIsLoadingTrack(true);
      void loadAndPlayIndex(ordered, startIdx);
    },
    [activeTab, loadAndPlayIndex, unlockAudio]
  );

  // Play single track (optimistic mini-player + background radio fetch)
  const playTrackWithRadio = useCallback(
    async (track: Track) => {
      setPlaybackOrigin({
        tab: activeTab,
        playlistId: activeTab === "playlists" ? selectedPlaylistId : null,
      });
      playTapTimeRef.current = performance.now();
      unlockAudio();
      const hadActiveQueue = queueRef.current.length > 1;
      if (hadActiveQueue) {
        previousQueuesRef.current = [
          ...previousQueuesRef.current.slice(-2),
          { queue: queueRef.current, queueIndex: queueIndexRef.current },
        ];
      }
      const initialQueue = [track];
      setQueue(initialQueue);
      setQueueIndex(0);
      setIsLoadingTrack(true);
      await loadAndPlayIndex(initialQueue, 0);
      if (hadActiveQueue) {
        showToast(`Playing "${track.title}"`, {
          label: "Restore queue",
          onAction: () => {
            const prev = previousQueuesRef.current.pop();
            if (!prev || prev.queue.length === 0) return;
            setQueue(prev.queue);
            setQueueIndex(prev.queueIndex);
            void loadAndPlayIndex(prev.queue, prev.queueIndex);
          },
        });
      }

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
    [activeTab, loadAndPlayIndex, selectedPlaylistId, showToast, unlockAudio]
  );

  // Play an explicit list (Likes, Downloads, Playlist)
  const playTrackList = useCallback(
    async (tracks: Track[], startIndex = 0) => {
      if (tracks.length === 0) return;
      setPlaybackOrigin({
        tab: activeTab,
        playlistId: activeTab === "playlists" ? selectedPlaylistId : null,
      });
      playTapTimeRef.current = performance.now();
      unlockAudio();
      if (queueRef.current.length > 1) {
        previousQueuesRef.current = [
          ...previousQueuesRef.current.slice(-2),
          { queue: queueRef.current, queueIndex: queueIndexRef.current },
        ];
      }
      setQueue(tracks);
      setQueueIndex(startIndex);
      setIsLoadingTrack(true);
      await loadAndPlayIndex(tracks, startIndex);
    },
    [activeTab, loadAndPlayIndex, selectedPlaylistId, unlockAudio]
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
    const native = getNativePlayer();
    if (native) {
      if (isPlaying) {
        native.pause();
      } else if (native.loaded) {
        native.resume();
      } else {
        await loadAndPlayIndex(queue, queueIndex, restoredResumePosRef.current);
      }
      return;
    }
    if (audio.paused) {
      stayAwake();
      userPausedRef.current = false;
      wasInterruptedRef.current = false;
      if (!audio.src) {
        const resumeAt = restoredResumePosRef.current;
        restoredResumePosRef.current = 0;
        await loadAndPlayIndex(queue, queueIndex, resumeAt);
        return;
      }
      try {
        const playing = audio.play();
        setIsPlaying(true);
        await playing;
      } catch (error) {
        setIsPlaying(!audio.paused);
        reportPlayRejection(error, currentTrack.id);
      }
    } else {
      userPausedRef.current = true;
      wasInterruptedRef.current = false;
      // Silence first, tidy up afterwards
      audio.pause();
      setIsPlaying(false);
      if (isCrossfadingRef.current) cancelPreloadAndCrossfade();
    }
  }, [
    cancelPreloadAndCrossfade,
    currentTrack,
    isPlaying,
    loadAndPlayIndex,
    queue,
    queueIndex,
    sendYtCommand,
    reportPlayRejection,
    ytEmbedTrack,
  ]);

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    const native = getNativePlayer();
    if (native?.loaded) {
      native.next();
      return;
    }
    if (repeatMode === "one") {
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        audio.play().catch((error: unknown) => {
          reportPlayRejection(error, currentTrackRef.current?.id);
        });
      }
      return;
    }

    let nextIndex: number;
    const preloaded = preloadedNextRef.current;
    if (shuffle && preloaded && queue[preloaded.index]?.id === preloaded.track.id) {
      // Use the shuffled track that is already loaded so lock screen Next is instant
      nextIndex = preloaded.index;
    } else if (shuffle && queue.length > 1) {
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

    const pre = preloadedNextRef.current;
    const activeAudio = audioRef.current;
    if (pre && pre.index === nextIndex && activeAudio) {
      if (crossfadeRafRef.current) {
        cancelAnimationFrame(crossfadeRafRef.current);
        crossfadeRafRef.current = 0;
      }
      isCrossfadingRef.current = false;
      preloadedNextRef.current = null;
      preloadingIndexRef.current = null;
      nextSongLoadRef.current?.abort();
      nextSongLoadRef.current = null;

      const prevCleanup = cleanupRef.current;
      cleanupRef.current = pre.cleanup;
      activeFallbackUrlRef.current = pre.fallbackUrl ?? null;
      ytRetryStageRef.current[pre.track.id] = 0;
      loggedPlayTrackIdRef.current = null;
      userPausedRef.current = false;
      wasInterruptedRef.current = false;
      activeAudio.volume = 1;
      activeAudio.src = pre.url;
      activeAudio.playbackRate = playbackRateRef.current;
      if ("mediaSession" in navigator) {
        navigator.mediaSession.playbackState = "playing";
      }
      activeAudio.play().catch((error: unknown) => {
        reportPlayRejection(error, pre.track.id);
      });
      if (prevCleanup) prevCleanup();

      setQueueIndex(pre.index);
      setIsOfflinePlayback(pre.isOffline);
      setCurrentTime(0);
      setDuration(pre.track.duration || 0);
      setIsPlaying(true);
      recordRecentlyPlayed(pre.track).catch(() => {});
      return;
    }

    setQueueIndex(nextIndex);
    loadAndPlayIndex(queue, nextIndex);
  }, [queue, queueIndex, repeatMode, shuffle, loadAndPlayIndex, reportPlayRejection]);

  const handlePrev = useCallback(() => {
    const native = getNativePlayer();
    if (native?.loaded) {
      native.previous();
      return;
    }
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

  const neighbour = (step: 1 | -1) =>
    queue.length > 1 && queueIndex >= 0 ? queue[(queueIndex + step + queue.length) % queue.length] : null;

  /** A swipe always goes to the previous song; the button first restarts one that has been playing. */
  const handleSwipePrev = () => {
    if (queue.length < 2) return handlePrev();
    const index = (queueIndex - 1 + queue.length) % queue.length;
    setQueueIndex(index);
    loadAndPlayIndex(queue, index);
  };

  const handleSeek = useCallback(
    (time: number) => {
      // The next song stays the next song
      if (isCrossfadingRef.current) cancelPreloadAndCrossfade();
      if (ytEmbedTrack) {
        sendYtCommand("seekTo", [time, true]);
        emitPlaybackTime(time);
        setCurrentTime(time);
        return;
      }
      const audio = audioRef.current;
      if (!audio) return;
      const native = getNativePlayer();
      if (native?.loaded) {
        native.seek(time);
        emitPlaybackTime(time);
        setCurrentTime(time);
        return;
      }
      if (!audio.src) {
        restoredResumePosRef.current = time;
        emitPlaybackTime(time);
        setCurrentTime(time);
        return;
      }
      audio.currentTime = time;
      emitPlaybackTime(time);
      setCurrentTime(time);
    },
    [cancelPreloadAndCrossfade, emitPlaybackTime, sendYtCommand, ytEmbedTrack]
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
            emitPlaybackTime(msg.info.currentTime);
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
  }, [emitPlaybackTime, ytEmbedTrack, handleNext]);

  // Audio element event listeners (dual-deck gapless/crossfade + isolated local EQ)
  useEffect(() => {
    const decks: Array<{ deck: "A" | "B" | "EQ"; audio: HTMLAudioElement }> = [];
    if (audioARef.current) decks.push({ deck: "A", audio: audioARef.current });
    if (audioBRef.current) decks.push({ deck: "B", audio: audioBRef.current });
    if (localEqAudioRef.current) decks.push({ deck: "EQ", audio: localEqAudioRef.current });
    if (decks.length === 0) return;

    const completeStandbyHandoff = (outgoingAudio: HTMLAudioElement) => {
      const pre = preloadedNextRef.current;
      if (!pre) return false;

      const incoming = pre.deck === "A" ? audioARef.current : audioBRef.current;
      // A crossfade that was already audible when the app got hidden keeps its deck
      const alreadyFadingIn =
        isCrossfadingRef.current && Boolean(incoming && !incoming.paused);
      const preferSameElement =
        crossfadeSecondsRef.current <= 0 ||
        (!alreadyFadingIn &&
          typeof document !== "undefined" &&
          document.visibilityState === "hidden");

      const targetAudio =
        preferSameElement || !incoming ? outgoingAudio : incoming;

      if (crossfadeRafRef.current) {
        cancelAnimationFrame(crossfadeRafRef.current);
        crossfadeRafRef.current = 0;
      }
      isCrossfadingRef.current = false;
      preloadedNextRef.current = null;
      preloadingIndexRef.current = null;
      nextSongLoadRef.current?.abort();
      nextSongLoadRef.current = null;

      if (targetAudio === outgoingAudio) {
        // Reuse the already-unlocked active <audio> element so iOS background/lockscreen playback never loses its audio session
        if (incoming && incoming !== outgoingAudio) {
          incoming.pause();
          incoming.removeAttribute("src");
          incoming.load();
        }
        const prevCleanup = cleanupRef.current;
        cleanupRef.current = pre.cleanup;
        activeFallbackUrlRef.current = pre.fallbackUrl ?? null;
        ytRetryStageRef.current[pre.track.id] = 0;
        loggedPlayTrackIdRef.current = null;
        audioRef.current = outgoingAudio;
        outgoingAudio.volume = 1;
        outgoingAudio.src = pre.url;
        outgoingAudio.playbackRate = playbackRateRef.current;
        outgoingAudio.play().catch((error: unknown) => {
          reportPlayRejection(error, pre.track.id);
        });
        if (prevCleanup) prevCleanup();
      } else {
        outgoingAudio.pause();
        outgoingAudio.volume = 1;
        outgoingAudio.removeAttribute("src");
        outgoingAudio.load();
        const prevCleanup = cleanupRef.current;
        activeDeckRef.current = pre.deck;
        audioRef.current = targetAudio;
        cleanupRef.current = pre.cleanup;
        activeFallbackUrlRef.current = pre.fallbackUrl ?? null;
        ytRetryStageRef.current[pre.track.id] = 0;
        loggedPlayTrackIdRef.current = null;
        targetAudio.volume = 1;
        targetAudio.playbackRate = playbackRateRef.current;
        if (targetAudio.paused) {
          targetAudio.play().catch((error: unknown) => {
            // Fall back to the already-unlocked outgoingAudio if standby deck play is blocked
            activeDeckRef.current = pre.deck === "A" ? "B" : "A";
            audioRef.current = outgoingAudio;
            outgoingAudio.volume = 1;
            outgoingAudio.src = pre.url;
            outgoingAudio.playbackRate = playbackRateRef.current;
            outgoingAudio.play().catch(() => {
              reportPlayRejection(error, pre.track.id);
            });
          });
        }
        if (prevCleanup) prevCleanup();
      }

      setQueueIndex(pre.index);
      setIsOfflinePlayback(pre.isOffline);
      setCurrentTime(targetAudio.currentTime || 0);
      setDuration(
        Number.isFinite(targetAudio.duration) && targetAudio.duration > 0
          ? targetAudio.duration
          : pre.track.duration || 0
      );
      setIsPlaying(true);
      recordRecentlyPlayed(pre.track).catch(() => {});
      return true;
    };

    const maybePreloadNextDeck = (curAudio: HTMLAudioElement, currentSec: number) => {
      if (repeatModeRef.current === "one") return;
      if (preloadedNextRef.current || preloadingIndexRef.current !== null) return;
      if (currentSec < 2) return;
      if (performance.now() < preloadRetryAtRef.current) return;

      const curQueue = queueRef.current;
      const nextIdx = computeNextQueueIndex(
        curQueue,
        queueIndexRef.current,
        repeatModeRef.current,
        shuffleRef.current
      );
      if (nextIdx === null) return;
      const nextTrack = curQueue[nextIdx];
      if (!nextTrack || nextTrack.id.startsWith("dz:")) return;

      const standbyDeck: "A" | "B" = activeDeckRef.current === "B" ? "A" : "B";
      const standbyEl = standbyDeck === "A" ? audioARef.current : audioBRef.current;
      if (!standbyEl || standbyEl === curAudio) return;

      preloadingIndexRef.current = nextIdx;
      void resolvePlayableAudio(nextTrack)
        .then((resolved) => {
          if (
            preloadingIndexRef.current !== nextIdx ||
            queueRef.current[nextIdx]?.id !== nextTrack.id
          ) {
            resolved.cleanup();
            return;
          }
          // If local EQ is active and next track is also offline, skip standby preload so EQ deck handles it
          if (resolved.isOffline && eqPresetRef.current !== "flat") {
            resolved.cleanup();
            preloadingIndexRef.current = null;
            return;
          }
          // Only a blend needs a second player. Without one it would sit there paused, and iPhones
          // may show that one on the lock screen.
          const loadStandbyElement =
            crossfadeSecondsRef.current > 0 &&
            (typeof document === "undefined" ||
              document.visibilityState === "visible");
          if (loadStandbyElement) {
            standbyEl.preload = "auto";
            standbyEl.volume = 1;
            standbyEl.src = resolved.url;
            standbyEl.load();
          }
          preloadedNextRef.current = {
            index: nextIdx,
            track: nextTrack,
            url: resolved.url,
            fallbackUrl: resolved.fallbackUrl,
            isOffline: resolved.isOffline,
            cleanup: resolved.cleanup,
            deck: standbyDeck,
          };
          preloadingIndexRef.current = null;
        })
        .catch(() => {
          // timeupdate fires ~4x a second: back off instead of hammering the API
          preloadRetryAtRef.current = performance.now() + 15_000;
          preloadingIndexRef.current = null;
        });
    };

    /** Once this song has arrived completely, or is nearly over, the next one gets the connection. */
    const maybeLoadNextSong = (audio: HTMLAudioElement, remaining: number) => {
      const pre = preloadedNextRef.current;
      if (!pre || nextSongLoadRef.current || crossfadeSecondsRef.current > 0) return;
      if (pre.url.startsWith("blob:") || navigator.onLine === false) return;
      if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
      const { buffered, duration } = audio;
      const complete = buffered.length > 0 && buffered.end(buffered.length - 1) >= duration - 1;
      if (!complete && remaining > 45) return;
      const load = new AbortController();
      nextSongLoadRef.current = load;
      loadSong(pre, load.signal).then(
        (song) => {
          if (load.signal.aborted || preloadedNextRef.current !== pre) return song.cleanup();
          const before = pre.cleanup;
          pre.url = song.url;
          pre.cleanup = () => {
            song.cleanup();
            before();
          };
        },
        (error: unknown) => {
          // It still plays, from the network, as before
          if (!load.signal.aborted) console.warn(`Loading "${pre.track.title}" early failed`, error);
        }
      );
    };

    /** "ended" arrives late, which would be heard as silence, so switch right at the end instead. */
    const maybePlanHandoff = (audio: HTMLAudioElement, remaining: number) => {
      if (handoffTimerRef.current || remaining > 1.2 || crossfadeSecondsRef.current > 0) return;
      const src = audio.src;
      const wait = ((remaining - HANDOFF_BEFORE_END) * 1000) / (audio.playbackRate || 1);
      handoffTimerRef.current = setTimeout(() => {
        handoffTimerRef.current = null;
        const left = audio.duration - audio.currentTime;
        if (audio.paused || audio.src !== src || left > 0.3) return;
        if (repeatModeRef.current === "one" || sleepTimerRef.current?.mode === "end_of_track") return;
        if (preloadedNextRef.current?.url.startsWith("blob:")) completeStandbyHandoff(audio);
      }, Math.max(0, wait));
    };

    // Add radio tracks while the last song is still playing. Fetching after it ends leaves
    // the page silent, and phones suspend silent background pages.
    const maybeExtendQueueWithRadio = (currentSec: number) => {
      if (currentSec < 10 || !autoPlayRadioRef.current) return;
      if (repeatModeRef.current !== "off" || shuffleRef.current) return;
      const active = currentTrackRef.current;
      const curQueue = queueRef.current;
      if (!active || active.id.startsWith("dz:") || navigator.onLine === false) return;
      if (curQueue.length === 0 || queueIndexRef.current < curQueue.length - 1) return;
      if (radioExtendedForRef.current === active.id) return;
      radioExtendedForRef.current = active.id;
      void fetchRadioTracks(active)
        .then((tracks) => {
          setQueue((prev) => {
            if (prev[prev.length - 1]?.id !== active.id) return prev;
            const existingIds = new Set(prev.map((t) => t.id));
            const added = tracks.filter((t) => t?.id && !existingIds.has(t.id));
            return added.length > 0 ? [...prev, ...added] : prev;
          });
        })
        .catch(() => {
          // onEnded tries once more
        });
    };

    const maybeStartCrossfade = (outgoingAudio: HTMLAudioElement, remainingSec: number) => {
      const cf = crossfadeSecondsRef.current;
      if (cf <= 0 || repeatModeRef.current === "one") return;
      if (isCrossfadingRef.current || !preloadedNextRef.current) return;
      // requestAnimationFrame does not run while hidden, so the fade would never progress
      if (document.visibilityState === "hidden") return;
      if (remainingSec > cf || remainingSec <= 0.25) return;

      const pre = preloadedNextRef.current;
      const incoming = pre.deck === "A" ? audioARef.current : audioBRef.current;
      if (!incoming || incoming.readyState < 2) return;

      isCrossfadingRef.current = true;
      const startTimeMs = performance.now();
      const fadeDurationMs = Math.max(400, remainingSec * 1000);
      incoming.volume = 0;
      incoming.playbackRate = playbackRateRef.current;
      incoming.play().catch(() => {
        isCrossfadingRef.current = false;
      });

      const step = () => {
        if (!isCrossfadingRef.current) return;
        const elapsed = performance.now() - startTimeMs;
        const progress = Math.min(1, elapsed / fadeDurationMs);
        const { outgoing, incoming: incomingGain } = computeCrossfadeGains(progress);
        try {
          outgoingAudio.volume = outgoing;
          incoming.volume = incomingGain;
        } catch {
          // iOS Safari treats HTMLAudioElement.volume as read-only
        }
        if (progress >= 1) {
          completeStandbyHandoff(outgoingAudio);
          return;
        }
        crossfadeRafRef.current = requestAnimationFrame(step);
      };
      crossfadeRafRef.current = requestAnimationFrame(step);
    };

    const syncMediaSessionPosition = (audio: HTMLAudioElement) => {
      if (
        !("mediaSession" in navigator) ||
        typeof navigator.mediaSession.setPositionState !== "function"
      ) {
        return;
      }
      const dur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : currentTrackRef.current?.duration || 0;
      if (dur <= 0) return;
      const pos = Math.min(dur, Math.max(0, audio.currentTime || 0));
      try {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: audio.playbackRate || playbackRateRef.current || 1,
          position: pos,
        });
      } catch {
        // Ignore transient MediaSession position errors
      }
    };

    const cleanups = decks.map(({ deck, audio }) => {
      const isActiveDeck = () => activeDeckRef.current === deck;
      const isSilentUnlock = () =>
        audio.src.startsWith("data:audio/wav") ||
        audio.currentSrc.startsWith("data:audio/wav");
      let lastPosSyncMs = 0;

      const onTimeUpdate = () => {
        if (isSilentUnlock() || !isActiveDeck()) return;
        const cur = audio.currentTime || 0;
        emitPlaybackTime(cur);
        const now = performance.now();
        if (now - lastPosSyncMs >= 4000 && !audio.paused) {
          lastPosSyncMs = now;
          syncMediaSessionPosition(audio);
        }
        const dur = audio.duration;
        if (Number.isFinite(dur) && dur > 5 && !audio.paused) {
          const remaining = dur - cur;
          maybeExtendQueueWithRadio(cur);
          maybePreloadNextDeck(audio, cur);
          maybeStartCrossfade(audio, remaining);
          maybeLoadNextSong(audio, remaining);
          maybePlanHandoff(audio, remaining);
        }
      };
      const onLoadedMetadata = () => {
        if (isSilentUnlock() || !isActiveDeck()) return;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
        syncMediaSessionPosition(audio);
      };
      const onPlay = () => {
        if (isSilentUnlock() || !isActiveDeck()) return;
        wasInterruptedRef.current = false;
        setIsPlaying(true);
        syncMediaSessionPosition(audio);
      };
      const onSeeked = () => {
        if (isSilentUnlock() || !isActiveDeck()) return;
        syncMediaSessionPosition(audio);
      };
      const onPlaying = () => {
        if (isSilentUnlock() || !isActiveDeck()) return;
        backgroundSkipsRef.current = 0;
        // Set here as well as after rendering, which phones can put off while locked
        if ("mediaSession" in navigator) {
          navigator.mediaSession.playbackState = "playing";
        }
        if (lastFailureRef.current) lastFailureRef.current.playedSince = true;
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
        if (isSilentUnlock() || !isActiveDeck()) return;
        if (isCrossfadingRef.current) return;
        // Every song "pauses" as it ends, on iPhones just before it counts as ended. The next one
        // follows, or onEnded says it's over.
        const atEnd = audio.ended || (audio.duration > 0 && audio.duration - audio.currentTime < 0.4);
        if (atEnd && !userPausedRef.current) return;
        if (!userPausedRef.current) wasInterruptedRef.current = true;
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
        setIsPlaying(false);
      };
      const onEnded = () => {
        if (isSilentUnlock() || !isActiveDeck()) return;
        wasInterruptedRef.current = false;
        if (sleepTimerRef.current?.mode === "end_of_track") {
          cancelPreloadAndCrossfade();
          setSleepTimer(null);
          setIsPlaying(false);
          showToast("Sleep timer paused playback");
          return;
        }

        if (
          repeatModeRef.current !== "one" &&
          preloadedNextRef.current
        ) {
          if (completeStandbyHandoff(audio)) {
            return;
          }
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
          void fetchRadioTracks(active)
            .then((tracks) => {
              const existingIds = new Set(curQueue.map((t) => t.id));
              const newTracks = tracks.filter(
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
      let stallTimer: ReturnType<typeof setTimeout> | null = null;
      const clearStallTimer = () => {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
      };
      const onStalled = () => {
        if (isSilentUnlock() || !isActiveDeck() || userPausedRef.current || audio.ended || !audio.src) {
          return;
        }
        clearStallTimer();
        stallTimer = setTimeout(() => {
          if (userPausedRef.current || audio.ended || !audio.src || isSilentUnlock()) {
            return;
          }
          if (audio.paused) {
            audio.play().catch(() => {});
          }
        }, 450);
      };
      const onError = () => {
        clearStallTimer();
        if (isSilentUnlock() || !isActiveDeck()) return;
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
        // Links expire during long pauses: continue from the same spot on the new link
        // (kept across retries, because a replacement that also fails reports position 0).
        const failed =
          lastFailureRef.current?.id === active.id ? lastFailureRef.current : null;
        const resumeAt =
          audio.currentTime || (failed && !failed.playedSince ? failed.time : 0);
        if (failed?.playedSince && Date.now() - failed.at > 30_000) {
          // The last replacement worked, so this is a new expiry: allow a full recovery again
          ytRetryStageRef.current[active.id] = 0;
        }
        lastFailureRef.current = {
          id: active.id,
          time: resumeAt,
          at: Date.now(),
          playedSince: false,
        };
        const playReplacement = (url: string) => {
          audio.src = url;
          if (resumeAt > 1) {
            audio.addEventListener(
              "loadedmetadata",
              () => {
                if (audio.src === new URL(url, location.href).href) {
                  audio.currentTime = resumeAt;
                }
              },
              { once: true }
            );
          }
          return audio.play();
        };
        const stage = ytRetryStageRef.current[active.id] ?? 0;
        if (stage < 1 && activeFallbackUrlRef.current) {
          ytRetryStageRef.current[active.id] = 1;
          const fallbackUrl = activeFallbackUrlRef.current;
          activeFallbackUrlRef.current = null;
          void playReplacement(fallbackUrl).catch((error: unknown) => {
            reportPlayRejection(error, active.id);
          });
          return;
        }

        if (active.source === "youtube") {
          evictCachedStreamUrl(active);

          if (stage < 2) {
            ytRetryStageRef.current[active.id] = 2;
            void fetchYouTubeRenderStreamUrl(active).then(
              (renderUrl) => {
                if (renderUrl && currentTrackRef.current?.id === active.id) {
                  void playReplacement(renderUrl).catch((error: unknown) => {
                    if (error instanceof DOMException && error.name === "AbortError") return;
                    if (audio.error) return; // onError already handles this failure
                    reportPlayRejection(error, active.id);
                    if (document.visibilityState === "hidden") return;
                    showToast("Playing in YouTube player: works only while the screen is on.");
                    stopForYtEmbed(active);
                  });
                  return;
                }
                if (currentTrackRef.current?.id !== active.id) return;
                if (skipFailedTrackInBackground(queueRef.current, queueIndexRef.current)) return;
                showToast("Playing in YouTube player: works only while the screen is on.");
                stopForYtEmbed(active);
              }
            );
            return;
          }

          if (skipFailedTrackInBackground(queueRef.current, queueIndexRef.current)) return;
          showToast("Playing in YouTube player: works only while the screen is on.");
          stopForYtEmbed(active);
        } else {
          evictCachedStreamUrl(active);
          const last = linkRefreshRef.current;
          if (last?.id !== active.id || Date.now() - last.at > 60_000) {
            linkRefreshRef.current = { id: active.id, at: Date.now() };
            void loadAndPlayIndexRef.current(
              queueRef.current,
              queueIndexRef.current,
              resumeAt
            );
            return;
          }
          if (skipFailedTrackInBackground(queueRef.current, queueIndexRef.current)) return;
          setIsPlaying(false);
          showToast(
            active.source === "saavn"
              ? "Saavn stream failed. Try playing again to refresh it."
              : "Audio stream failed to load"
          );
        }
      };

      audio.addEventListener("timeupdate", onTimeUpdate);
      audio.addEventListener("loadedmetadata", onLoadedMetadata);
      audio.addEventListener("play", onPlay);
      audio.addEventListener("playing", onPlaying);
      audio.addEventListener("pause", onPause);
      audio.addEventListener("ended", onEnded);
      audio.addEventListener("seeked", onSeeked);
      audio.addEventListener("stalled", onStalled);
      audio.addEventListener("error", onError);

      return () => {
        clearStallTimer();
        audio.removeEventListener("timeupdate", onTimeUpdate);
        audio.removeEventListener("loadedmetadata", onLoadedMetadata);
        audio.removeEventListener("play", onPlay);
        audio.removeEventListener("playing", onPlaying);
        audio.removeEventListener("pause", onPause);
        audio.removeEventListener("ended", onEnded);
        audio.removeEventListener("seeked", onSeeked);
        audio.removeEventListener("stalled", onStalled);
        audio.removeEventListener("error", onError);
      };
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [
    cancelPreloadAndCrossfade,
    computeNextQueueIndex,
    emitPlaybackTime,
    handleNext,
    loadAndPlayIndex,
    reportPlayRejection,
    showToast,
    skipFailedTrackInBackground,
  ]);

  // Restore last playback session paused on app open
  useEffect(() => {
    let cancelled = false;
    const native = getNativePlayer();
    Promise.all([db.playbackSession.get("last"), native?.hello()])
      .then(async ([session, playing]) => {
        // The Android app is already playing: useNativePlayer shows that instead
        if (playing?.queue?.length) {
          sessionRestoredRef.current = true;
          return;
        }
        if (cancelled || !session || session.queue.length === 0) {
          sessionRestoredRef.current = true;
          return;
        }
        setQueue(session.queue);
        setQueueIndex(session.queueIndex);
        setShuffle(session.shuffle);
        setRepeatMode(session.repeatMode);
        setCurrentTime(session.position || 0);

        const track = session.queue[session.queueIndex];
        const audio = audioRef.current;
        if (native) {
          restoredResumePosRef.current = session.position || 0;
        } else if (track && audio) {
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
              const resolved = await resolvePlayableAudio(track);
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

  const deduplicateAccountPlaylists = useCallback(
    async (activeUid: string) => {
      try {
        const removedCloud = await deduplicateSeededCloudPlaylists(activeUid);
        for (const item of removedCloud) {
          await deleteAccountOwnedCloudPlaylistFromDexie(
            activeUid,
            item.removedId
          ).catch(() => {});
          if (selectedPlaylistIdRef.current === item.removedId) {
            setSelectedPlaylistId(item.keptId);
          }
        }
        const [cloudNow, dexieNow] = await Promise.all([
          getCloudPlaylistSnapshot(activeUid).catch(() => []),
          getAccountOwnedPlaylistsFromDexie(activeUid).catch(() => []),
        ]);
        const cloudIds = new Set(cloudNow.map((p) => p.id));
        const seededNames = new Set([
          "the one",
          "gym",
          "gym mix",
          "gym playlist",
          "spotify liked songs",
        ]);
        const dexieByName = new Map<string, typeof dexieNow>();
        for (const pl of dexieNow) {
          const norm = pl.name.trim().toLowerCase();
          if (!seededNames.has(norm)) continue;
          const list = dexieByName.get(norm) ?? [];
          list.push(pl);
          dexieByName.set(norm, list);
        }
        for (const [, group] of dexieByName) {
          if (group.length <= 1) continue;
          const sorted = [...group].sort((a, b) => {
            const aInCloud = cloudIds.has(a.id) ? 1 : 0;
            const bInCloud = cloudIds.has(b.id) ? 1 : 0;
            if (bInCloud !== aInCloud) return bInCloud - aInCloud;
            const aSaavn = a.tracks.filter((t) => t.source === "saavn").length;
            const bSaavn = b.tracks.filter((t) => t.source === "saavn").length;
            if (bSaavn !== aSaavn) return bSaavn - aSaavn;
            return b.tracks.length - a.tracks.length;
          });
          const winner = sorted[0];
          for (const loser of sorted.slice(1)) {
            await deleteAccountOwnedCloudPlaylistFromDexie(
              activeUid,
              loser.id
            ).catch(() => {});
            if (selectedPlaylistIdRef.current === loser.id) {
              setSelectedPlaylistId(winner.id);
            }
          }
        }
      } catch (err) {
        console.warn("[Pulse] Playlist deduplication skipped:", err);
      }
    },
    []
  );

  const ensurePrimarySeedPlaylists = useCallback(async (activeUid: string): Promise<boolean> => {
    await deduplicateAccountPlaylists(activeUid);
    const defaultIds = ["7m28QleWQtDVWWJ0t9QzRJ", "3iAkQBNdvmvmXJ5ppEoRYY"];
    const [dexiePlaylists, existingCloud] = await Promise.all([
      getAccountOwnedPlaylistsFromDexie(activeUid).catch(() => []),
      getCloudPlaylistSnapshot(activeUid).catch(() => []),
    ]);
    const combinedPlaylists = [...dexiePlaylists, ...existingCloud];
    const hasAnyPlaylist = combinedPlaylists.length > 0;

    const missingIds: string[] = [];
    const nonEmptyCount = existingCloud.filter((pl) => pl.tracks.length > 0).length;
    const hasTheOne = combinedPlaylists.some(
      (pl) => pl.name.trim().toLowerCase() === "the one" && pl.tracks.length > 0
    );
    const hasGym = combinedPlaylists.some(
      (pl) =>
        ["gym", "gym mix", "gym playlist"].includes(
          pl.name.trim().toLowerCase()
        ) && pl.tracks.length > 0
    );
    if (nonEmptyCount < 3 && !(hasTheOne && hasGym)) {
      for (const id of defaultIds) {
        const metaKey = `spotify_${id}:${activeUid}`;
        const existsInCloud = existingCloud.some(
          (pl) => pl.id === `spotify_${id}` || pl.id === `playlist_spotify_${id}`
        );
        const existsInLocal = dexiePlaylists.some(
          (pl) => pl.id === `spotify_${id}` || pl.id === `playlist_spotify_${id}`
        );
        const already =
          hasAnyPlaylist && existsInCloud && existsInLocal
            ? await db.syncMeta.get(metaKey).catch(() => undefined)
            : undefined;
        if (!already) missingIds.push(id);
      }
    }

    const likedCloud = existingCloud.find(
      (pl) =>
        pl.id === "spotify_liked_12052026" ||
        pl.id === "playlist_spotify_liked_12052026" ||
        pl.name.trim().toLowerCase() === "spotify liked songs"
    );
    const likedNeedsCloudExpansion = !likedCloud || likedCloud.tracks.length <= 58;
    const likedMetaKey = `${SPOTIFY_LIKED_SEED_SYNC_KEY}:${activeUid}`;
    const likedAlready =
      hasAnyPlaylist && !likedNeedsCloudExpansion
        ? await db.syncMeta.get(likedMetaKey).catch(() => undefined)
        : undefined;

    if (missingIds.length === 0 && likedAlready) return true;

    const removedMeta = await db.syncMeta
      .get(`removed_seed_tracks:${activeUid}`)
      .catch(() => undefined);
    let excludedTrackIds = new Set<string>();
    if (removedMeta?.value) {
      try {
        const arr = JSON.parse(removedMeta.value) as unknown;
        if (Array.isArray(arr)) {
          excludedTrackIds = new Set(
            arr.filter((v): v is string => typeof v === "string")
          );
        }
      } catch {
        // Ignore malformed syncMeta
      }
    }

    const resolvedLists: Array<{
      id: string;
      playlistKey: string;
      title: string;
      tracks: Track[];
    }> = [];

    if (missingIds.length > 0) {
      const res = await fetch(
        `/api/music/import-spotify?ids=${encodeURIComponent(missingIds.join(","))}`
      );
      if (res.ok) {
        const data = (await res.json()) as {
          playlists?: Array<{
            id: string;
            playlistKey: string;
            title: string;
            tracks: Track[];
          }>;
        };
        resolvedLists.push(...(data.playlists ?? []));
      }
    }

    if (!likedAlready) {
      const likedRes = await fetch("/api/music/seed-liked");
      if (likedRes.ok) {
        const likedData = (await likedRes.json()) as {
          playlistKey: string;
          title: string;
          tracks: Track[];
        };
        if (likedData?.tracks?.length > 0) {
          resolvedLists.push({
            id: likedData.playlistKey,
            playlistKey: SPOTIFY_LIKED_SEED_SYNC_KEY,
            title: likedData.title,
            tracks: likedData.tracks,
          });
        }
      }
    }

    let allSynced = true;
    setCloudSyncStatus("syncing");
    for (const pl of resolvedLists) {
      if (pl.tracks.length === 0) continue;
      const metaKey = `${pl.playlistKey}:${activeUid}`;
      const cloudKey =
        pl.playlistKey === SPOTIFY_LIKED_SEED_SYNC_KEY
          ? "spotify_liked_12052026"
          : pl.playlistKey;
      const dexieTargetId =
        findExistingCloudPlaylistId(existingCloud, cloudKey, pl.title) ??
        cloudKey;
      const eligibleTracks = pl.tracks.filter(
        (t) => !excludedTrackIds.has(t.id)
      );
      if (eligibleTracks.length === 0) continue;

      // Persist to Dexie first so Firestore transport errors never block local expansion
      await putAccountOwnedCloudPlaylistInDexie(
        activeUid,
        { id: dexieTargetId, name: pl.title, createdAt: Date.now() },
        eligibleTracks.map((track, order) => ({
          ...track,
          addedAt: Date.now() + order,
          order,
        }))
      ).catch((err) => {
        console.error(
          `[Pulse] Failed to save seeded playlist "${pl.title}" to Dexie:`,
          err
        );
      });

      try {
        const syncedId = await upsertSeededCloudPlaylist(
          activeUid,
          cloudKey,
          pl.title,
          eligibleTracks,
          excludedTrackIds
        );
        if (syncedId) {
          await db.syncMeta
            .put({ key: metaKey, value: "1", updatedAt: Date.now() })
            .catch(() => {});
        } else {
          allSynced = false;
        }
      } catch (err) {
        allSynced = false;
        console.error(
          `[Pulse Firebase] Failed to sync seeded playlist "${pl.title}" to Firestore:`,
          err
        );
      }
    }
    setCloudSyncStatus(allSynced ? "synced" : "failed");
    return allSynced;
  }, [deduplicateAccountPlaylists]);

  // Seed featured Spotify playlists for the 8130595547 account, or a starter playlist for other users.
  useEffect(() => {
    if (!user?.uid) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    let cancelled = false;
    const activeUser = user;
    const activeUid = user.uid;

    async function seedPlaylistsForAccount() {
      // Remove any leftover _probe / "Pulse Sync Probe" test playlist from Dexie & Firestore
      await db.playlists
        .filter(
          (p) =>
            p.cloudPlaylistId === "_probe" ||
            p.name.trim() === "Pulse Sync Probe"
        )
        .delete()
        .catch(() => {});
      void cleanupProbePlaylist(activeUid);

      const profile = await getUserProfile(activeUid).catch(() => null);
      if (cancelled) return;

      const isTargetAccount = isPrimarySeedAccount(
        activeUser,
        profile?.phoneNumber
      );

      if (!isTargetAccount) {
        const starterInitKey = `starter_playlist_init_v1:${activeUid}`;
        const initialized = await db.syncMeta
          .get(starterInitKey)
          .catch(() => undefined);
        if (!initialized && !cancelled) {
          const [existingCloud, localCount] = await Promise.all([
            getCloudPlaylistSnapshot(activeUid).catch(() => []),
            db.playlists.count().catch(() => 0),
          ]);
          if (existingCloud.length === 0 && localCount === 0 && !cancelled) {
            const now = Date.now();
            await db.playlists
              .add({ name: STARTER_PLAYLIST_NAME, createdAt: now })
              .catch((err) => {
                console.error("[Pulse] Failed to create local starter playlist:", err);
              });
            await createCloudPlaylist(activeUid, STARTER_PLAYLIST_NAME).catch(
              (err) => {
                console.error(
                  `[Pulse Firebase] Failed to create starter playlist for uid=${activeUid}:`,
                  err
                );
              }
            );
          }
          await db.syncMeta
            .put({ key: starterInitKey, value: "1", updatedAt: Date.now() })
            .catch(() => {});
        }
        return;
      }

      await ensurePrimarySeedPlaylists(activeUid);
    }

    void seedPlaylistsForAccount().catch((err) => {
      console.warn("Failed to seed playlists", err);
    });
    return () => {
      cancelled = true;
    };
  }, [ensurePrimarySeedPlaylists, user]);

  // Persist playback session to IndexedDB (without re-running on every currentTime tick)
  useEffect(() => {
    if (!sessionRestoredRef.current) return;
    const persistSession = () => {
      db.playbackSession
        .put({
          key: "last",
          queue,
          queueIndex,
          position: currentTimeRef.current,
          shuffle,
          repeatMode,
          updatedAt: Date.now(),
        })
        .catch(() => {});
    };

    const timer = setTimeout(persistSession, 800);
    const onHidden = () => {
      if (document.visibilityState === "hidden") persistSession();
    };
    const interval = isPlaying ? setInterval(persistSession, 5000) : null;

    window.addEventListener("pagehide", persistSession);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearTimeout(timer);
      if (interval) clearInterval(interval);
      window.removeEventListener("pagehide", persistSession);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [queue, queueIndex, shuffle, repeatMode, isPlaying]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (cleanupRef.current) cleanupRef.current();
    };
  }, []);

  useStayAwake(audioRef);

  useAudioInterruptionResume({
    audioRef,
    wasInterruptedRef,
    userPausedRef,
    setIsPlaying,
  });

  useSaveForOffline();

  useNativePlayer({
    queue,
    queueIndex,
    options: {
      repeat: repeatMode,
      shuffle,
      rate: playbackRate,
      radio: autoPlayRadio,
      sleep: sleepTimer,
    },
    downloadedIds: offlineIdSet,
    currentTrackRef,
    setQueue,
    setQueueIndex,
    setIsPlaying,
    setIsLoadingTrack,
    setIsOfflinePlayback,
    setCurrentTime,
    setDuration,
    setShuffle,
    setRepeatMode,
    setPlaybackRate,
    setSleepTimer,
    emitPlaybackTime,
    showToast,
  });

  useMediaSession({
    currentTrack,
    currentTrackRef,
    isPlaying,
    duration,
    currentTimeRef,
    playbackRate,
    ytEmbedTrack,
    audioRef,
    userPausedRef,
    wasInterruptedRef,
    setIsPlaying,
    sendYtCommand,
    handleNext,
    handlePrev,
    handleSeek,
    handleTogglePlay,
    cancelPreloadAndCrossfade,
    reportPlayRejection,
  });

  // Library actions (optimistic UI with quiet rollback on failure)
  /** Once, after something worth keeping is saved without an account. */
  const suggestAccount = useCallback((): boolean => {
    if (user || !signedOut) return false;
    try {
      if (localStorage.getItem("pulse_account_prompt_seen") === "true") return false;
      localStorage.setItem("pulse_account_prompt_seen", "true");
    } catch {
      return false;
    }
    showToast("Saved on this device only", {
      label: "Back it up",
      onAction: () => {
        setOnboardingPrompt(true);
        setAccountOpen(true);
      },
    });
    return true;
  }, [showToast, signedOut, user]);

  /** Resolves to true when the account suggestion was shown, so callers don't replace it. */
  const handleToggleLike = useCallback(
    async (track: Track): Promise<boolean> => {
      const currentlyLiked = likedIdSet.has(track.id);
      const nextLiked = !currentlyLiked;
      setOptimisticLikes((prev) => ({ ...prev, [track.id]: nextLiked }));
      const suggested = nextLiked && suggestAccount();
      if (!suggested) showToast(currentlyLiked ? "Removed from Liked songs" : "Added to Liked songs");

      try {
        if (user) {
          await syncOrEnqueue(
            "toggle_like",
            { track, currentlyLiked },
            () => toggleCloudLike(user.uid, track, currentlyLiked)
          );
        } else if (currentlyLiked) {
          await db.likedTracks.delete(track.id);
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
        }
      } catch {
        showToast("That song couldn't be saved. Try again.");
      } finally {
        setOptimisticLikes((prev) => {
          const copy = { ...prev };
          delete copy[track.id];
          return copy;
        });
      }
      return suggested;
    },
    [likedIdSet, showToast, suggestAccount, syncOrEnqueue, user]
  );

  const handleSwipeLike = useCallback(
    async (track: Track) => {
      if (likedIdSet.has(track.id)) {
        showToast(`"${track.title}" is already in Liked songs`, {
          label: "Add to playlist",
          onAction: () => setPickerTrack(track),
        });
        return;
      }
      if (await handleToggleLike(track)) return;
      showToast(`Added "${track.title}" to Liked songs`, {
        label: "Add to playlist",
        onAction: () => setPickerTrack(track),
      });
    },
    [handleToggleLike, likedIdSet, showToast]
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
        const isOffline =
          typeof navigator !== "undefined" && navigator.onLine === false;
        if (isOffline) {
          await enqueueOutboxOperation(
            dexieOutboxStore,
            user.uid,
            "add_playlist_track",
            { playlistId, track }
          );
          showToast("Queued for sync when online");
          return;
        }
        try {
          const added = await addCloudPlaylistTrack(user.uid, playlistId, track);
          showToast(added ? "Added to playlist" : "Already in playlist");
        } catch {
          await enqueueOutboxOperation(
            dexieOutboxStore,
            user.uid,
            "add_playlist_track",
            { playlistId, track }
          );
          showToast("Saved offline — will sync when online");
        }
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
        await syncOrEnqueue(
          "delete_playlist",
          { playlistId },
          () => deleteCloudPlaylist(user.uid, playlistId)
        );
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
    [selectedPlaylistId, showToast, syncOrEnqueue, user]
  );

  const persistLibraryMeta = useCallback(
    async (nextPins: LibraryPin[], nextFolders: PlaylistFolder[]) => {
      setLibraryPins(nextPins);
      setPlaylistFolders(nextFolders);
      if (user?.uid) {
        await syncOrEnqueue(
          "upsert_library_meta",
          { meta: { pins: nextPins, folders: nextFolders } },
          () =>
            upsertCloudLibraryMeta(user.uid, {
              pins: nextPins,
              folders: nextFolders,
            })
        );
      } else {
        await db.syncMeta
          .put({
            key: "library_meta:local",
            value: JSON.stringify({ pins: nextPins, folders: nextFolders }),
            updatedAt: Date.now(),
          })
          .catch(() => {});
      }
    },
    [syncOrEnqueue, user]
  );

  const handleTogglePin = useCallback(
    (pinInput: Omit<LibraryPin, "pinnedAt">) => {
      const exists = libraryPins.some(
        (p) => p.type === pinInput.type && p.id === pinInput.id
      );
      if (exists) {
        const next = libraryPins.filter(
          (p) => !(p.type === pinInput.type && p.id === pinInput.id)
        );
        void persistLibraryMeta(next, playlistFolders);
        showToast(`Unpinned "${pinInput.title}"`);
        return;
      }
      if (libraryPins.length >= 6) {
        showToast("You can pin up to 6 items");
        return;
      }
      const next: LibraryPin[] = [
        { ...pinInput, pinnedAt: Date.now() },
        ...libraryPins,
      ];
      void persistLibraryMeta(next, playlistFolders);
      showToast(`Pinned "${pinInput.title}"`);
    },
    [libraryPins, persistLibraryMeta, playlistFolders, showToast]
  );

  const handleCreateFolder = useCallback(
    (name: string) => {
      const folder: PlaylistFolder = {
        id: `fld_${Date.now()}`,
        name: name.trim().slice(0, 60),
        createdAt: Date.now(),
      };
      const next = [...playlistFolders, folder];
      void persistLibraryMeta(libraryPins, next);
      showToast(`Created folder "${folder.name}"`);
    },
    [libraryPins, persistLibraryMeta, playlistFolders, showToast]
  );

  const handleDeleteFolder = useCallback(
    (folderId: string) => {
      const next = playlistFolders.filter((f) => f.id !== folderId);
      void persistLibraryMeta(libraryPins, next);
      showToast("Deleted folder");
    },
    [libraryPins, persistLibraryMeta, playlistFolders, showToast]
  );

  const handleAssignPlaylistFolder = useCallback(
    async (playlistId: string | number, folderId: string) => {
      if (user && typeof playlistId === "string") {
        await syncOrEnqueue(
          "update_playlist_meta",
          { playlistId, meta: { folderId } },
          () => updateCloudPlaylistMeta(user.uid, playlistId, { folderId })
        );
      } else if (typeof playlistId === "number") {
        await db.playlists.update(playlistId, { folderId });
      }
      showToast(folderId ? "Moved to folder" : "Removed from folder");
    },
    [showToast, syncOrEnqueue, user]
  );

  const handleToggleExcludeFromTaste = useCallback(
    async (playlistId: string | number, exclude: boolean) => {
      if (user && typeof playlistId === "string") {
        await syncOrEnqueue(
          "update_playlist_meta",
          { playlistId, meta: { excludeFromTaste: exclude } },
          () =>
            updateCloudPlaylistMeta(user.uid, playlistId, {
              excludeFromTaste: exclude,
            })
        );
      } else if (typeof playlistId === "number") {
        await db.playlists.update(playlistId, { excludeFromTaste: exclude });
      }
      showToast(
        exclude
          ? "Excluded from Taste & On Repeat"
          : "Included in Taste & On Repeat"
      );
    },
    [showToast, syncOrEnqueue, user]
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
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const native = getNativePlayer();
    if (native) {
      await native.saveFile("pulse-library.json", blob);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pulse-library.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [user]);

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
        return;
      }
      if (user && typeof selectedPlaylistId === "string") {
        await renameCloudPlaylist(user.uid, selectedPlaylistId, trimmed);
      } else if (typeof selectedPlaylistId === "number") {
        await db.playlists.update(selectedPlaylistId, { name: trimmed });
      }
      showToast("Playlist renamed");
    },
    [selectedPlaylistId, showToast, user]
  );

  const handleSmartReorderPlaylist = useCallback(async () => {
    if (!selectedPlaylistId || selectedPlaylistTracks.length <= 2) return;
    const prevTracks = [...selectedPlaylistTracks];
    const reordered = smartReorderTracks(prevTracks);

    if (user && typeof selectedPlaylistId === "string") {
      const prevCloud = cloudPlaylistTracks;
      const byId = new Map(prevCloud.map((t) => [t.id, t]));
      const nextCloud: CloudPlaylistTrack[] = [];
      for (let i = 0; i < reordered.length; i++) {
        const match = byId.get(reordered[i].id);
        if (match) nextCloud.push({ ...match, order: i });
      }
      setCloudPlaylistTracks(nextCloud);
      try {
        await reorderCloudPlaylistTracks(
          user.uid,
          selectedPlaylistId,
          reordered.map((t) => t.id)
        );
        showToast("Reordered by BPM & key", {
          label: "Undo",
          onAction: () => {
            setCloudPlaylistTracks(prevCloud);
            void reorderCloudPlaylistTracks(
              user.uid,
              selectedPlaylistId,
              prevTracks.map((t) => t.id)
            );
          },
        });
      } catch {
        setCloudPlaylistTracks(prevCloud);
        showToast("Could not smart reorder playlist");
      }
    } else if (typeof selectedPlaylistId === "number") {
      const numericId = selectedPlaylistId;
      try {
        await db.transaction("rw", db.playlistTracks, async () => {
          for (let i = 0; i < reordered.length; i++) {
            await db.playlistTracks
              .where("[playlistId+id]")
              .equals([numericId, reordered[i].id])
              .modify({ order: i });
          }
        });
        showToast("Reordered by BPM & key");
      } catch {
        showToast("Could not smart reorder playlist");
      }
    }
  }, [
    cloudPlaylistTracks,
    selectedPlaylistId,
    selectedPlaylistTracks,
    showToast,
    user,
  ]);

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
        const prevCloud = cloudPlaylistTracks;
        const nextCloud = [...prevCloud];
        const [movedCloud] = nextCloud.splice(idx, 1);
        if (movedCloud) {
          nextCloud.splice(targetIdx, 0, movedCloud);
          setCloudPlaylistTracks(
            nextCloud.map((t, i) => ({ ...t, order: i }))
          );
        }
        try {
          await reorderCloudPlaylistTracks(
            user.uid,
            selectedPlaylistId,
            reordered.map((t) => t.id)
          );
        } catch {
          setCloudPlaylistTracks(prevCloud);
          showToast("Could not reorder playlist");
        }
      } else if (typeof selectedPlaylistId === "number") {
        const numericId = selectedPlaylistId;
        try {
          await db.transaction("rw", db.playlistTracks, async () => {
            for (let i = 0; i < reordered.length; i++) {
              await db.playlistTracks
                .where("[playlistId+id]")
                .equals([numericId, reordered[i].id])
                .modify({ order: i });
            }
          });
        } catch {
          showToast("Could not reorder playlist");
        }
      }
    },
    [cloudPlaylistTracks, selectedPlaylistId, selectedPlaylistTracks, showToast, user]
  );

  const handleMigrateSaavnPlaylists = useCallback(
    async (forceRecheck = false): Promise<boolean> => {
    const migrationUser = user;
    if (
      !migrationUser ||
      !canMigrateSaavnPlaylists ||
      saavnMigrationRunningRef.current
    ) {
      return false;
    }

    saavnMigrationRunningRef.current = true;
    setCloudSyncStatus("syncing");
    try {
      const profile = await getUserProfile(migrationUser.uid).catch(() => null);
      if (
        !canMigrateSaavnPlaylistsForAccount(
          migrationUser,
          profile?.phoneNumber
        )
      ) {
        setSaavnAccountCheck({ uid: migrationUser.uid, allowed: false });
        return false;
      }

      const pendingMerge =
        cloudMergePromisesRef.current.get(migrationUser.uid);
      if (pendingMerge) {
        await pendingMerge.catch(() => false);
      } else {
        await mergeLocalLibraryToFirestore(migrationUser.uid).catch(() => false);
      }

      const seedOk = await ensurePrimarySeedPlaylists(migrationUser.uid);

      const migrationMetaKey = `saavn_migration_v4:${migrationUser.uid}`;
      const attemptedIds = new Set<string>();
      if (!forceRecheck) {
        const meta = await db.syncMeta.get(migrationMetaKey).catch(() => undefined);
        if (meta?.value) {
          try {
            const parsed = JSON.parse(meta.value) as unknown;
            if (Array.isArray(parsed)) {
              for (const id of parsed) {
                if (typeof id === "string") attemptedIds.add(id);
              }
            }
          } catch {
            // Ignore malformed syncMeta
          }
        }
      }

      const [dexieOwned, cloudSnapshot] = await Promise.all([
        getAccountOwnedPlaylistsFromDexie(migrationUser.uid).catch(() => []),
        getCloudPlaylistSnapshot(migrationUser.uid).catch(() => []),
      ]);
      const mergedMap = new Map<string, (typeof dexieOwned)[number]>();
      for (const pl of [...dexieOwned, ...cloudSnapshot]) {
        const existing = mergedMap.get(pl.id);
        if (!existing || pl.tracks.length > existing.tracks.length) {
          mergedMap.set(pl.id, pl);
        }
      }
      const getPriority = (name: string): number => {
        const norm = name.trim().toLowerCase();
        if (norm === "the one") return 0;
        if (norm === "gym" || norm === "gym mix" || norm === "gym playlist") return 1;
        return 2;
      };
      const targetPlaylists = selectTargetSaavnPlaylists(
        Array.from(mergedMap.values())
      ).sort((a, b) => {
        const diff = getPriority(a.name) - getPriority(b.name);
        return diff !== 0 ? diff : a.tracks.length - b.tracks.length;
      });
      console.log(
        "[Pulse Saavn] Selected playlists:",
        targetPlaylists.map((pl) => ({
          id: pl.id,
          name: pl.name,
          total: pl.tracks.length,
          nonSaavn: pl.tracks.filter((t) => t.source !== "saavn").length,
          unattemptedNonSaavn: pl.tracks.filter(
            (t) => t.source !== "saavn" && !attemptedIds.has(t.id)
          ).length,
        }))
      );
      if (targetPlaylists.length === 0) {
        setCloudSyncStatus(seedOk ? "synced" : "failed");
        return seedOk;
      }

      const searchSaavnViaApi = async (
        query: string,
        limit: number
      ): Promise<Track[]> => {
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent(query)}&source=saavn`
        );
        if (!res.ok) {
          const err = new Error(`Saavn search failed (${res.status})`) as Error & {
            status?: number;
          };
          err.status = res.status;
          throw err;
        }
        const data = (await res.json()) as { tracks?: Track[] };
        return (data.tracks ?? []).slice(0, limit);
      };

      let allCloudSynced = seedOk;
      for (const targetPl of targetPlaylists) {
        const isTheOne = targetPl.name.trim().toLowerCase() === "the one";
        if (isTheOne) checkedTheOneInSessionRef.current = true;
        const dedupedInputTracks = deduplicatePlaylistTracksPreferringSaavn(
          targetPl.tracks
        );
        const unattemptedTracks = dedupedInputTracks.filter(
          (t) =>
            t.source !== "saavn" &&
            (forceRecheck || !attemptedIds.has(t.id))
        );
        const hadDuplicates =
          dedupedInputTracks.length !== targetPl.tracks.length;
        if (unattemptedTracks.length === 0 && !hadDuplicates) {
          console.log(
            `[Pulse Saavn] "${targetPl.name}" has 0 unattempted non-Saavn tracks (${dedupedInputTracks.length} total)`
          );
          continue;
        }

        const [migratedPlaylist] =
          unattemptedTracks.length > 0
            ? await migratePlaylistsToSaavn(
                [{ ...targetPl, tracks: unattemptedTracks }],
                searchSaavnViaApi,
                {
                  onSearchError: (query, err) => {
                    console.warn(
                      `[Pulse Saavn] Search failed for "${query}", keeping original track:`,
                      err
                    );
                  },
                }
              )
            : [undefined];
        const latestCloudPlaylists = selectTargetSaavnPlaylists(
          await getCloudPlaylistSnapshot(migrationUser.uid).catch(() => [])
        );
        const latestMatch = latestCloudPlaylists.find(
          (p) => p.id === targetPl.id
        );
        const latestBase = latestMatch ?? targetPl;
        const replaced = migratedPlaylist
          ? applySaavnReplacementsToLatestPlaylist(latestBase, migratedPlaylist)
          : { ...latestBase, replacements: [] };
        const finalTracks = deduplicatePlaylistTracksPreferringSaavn(
          replaced.tracks
        );
        const playlist = { ...replaced, tracks: finalTracks };

        const tracks = playlist.tracks.map((track, order) => ({
          id: track.id,
          source: track.source,
          title: track.title,
          artist: track.artist,
          album: track.album,
          image: track.image,
          duration: track.duration,
          addedAt: track.addedAt ?? Date.now() + order,
          order,
        }));

        // Persist to Dexie and refresh open playlist state immediately so UI flips from YT to Saavn live
        await putAccountOwnedCloudPlaylistInDexie(
          migrationUser.uid,
          {
            id: playlist.id,
            name: playlist.name,
            createdAt: playlist.createdAt,
          },
          tracks
        ).catch((err) => {
          console.error(
            `[Pulse] Failed to save Saavn-upgraded playlist "${playlist.name}" to Dexie:`,
            err
          );
        });
        if (selectedPlaylistIdRef.current === playlist.id) {
          setCloudPlaylistTracks(
            tracks.map((t) => ({ ...t, playlistId: playlist.id }))
          );
        }

        try {
          await replaceCloudPlaylistContents(migrationUser.uid, {
            id: playlist.id,
            name: playlist.name,
            createdAt: playlist.createdAt,
            tracks: playlist.tracks.map((track, order) => ({
              ...track,
              order,
            })),
          });
          for (const t of unattemptedTracks) {
            attemptedIds.add(t.id);
          }
          await db.syncMeta
            .put({
              key: migrationMetaKey,
              value: JSON.stringify(Array.from(attemptedIds)),
              updatedAt: Date.now(),
            })
            .catch(() => {});
        } catch (err) {
          allCloudSynced = false;
          console.error(
            `[Pulse Firebase] Failed to sync Saavn-upgraded playlist "${playlist.name}" to Firestore:`,
            err
          );
        }
      }
      setCloudSyncStatus(allCloudSynced ? "synced" : "failed");
      return allCloudSynced;
    } catch (error) {
      console.error("[Pulse] Automatic Saavn playlist migration failed:", error);
      setCloudSyncStatus("failed");
      return false;
    } finally {
      saavnMigrationRunningRef.current = false;
    }
  }, [canMigrateSaavnPlaylists, ensurePrimarySeedPlaylists, user]);

  const handleRetryCloudSync = useCallback(async () => {
    if (!user?.uid) return;
    setCloudSyncStatus("syncing");
    if (canMigrateSaavnPlaylists) {
      const ok = await handleMigrateSaavnPlaylists(true);
      if (ok) {
        showToast("Synced playlists to cloud");
      } else {
        showToast("Cloud sync failed; tap Retry to try again");
      }
      return;
    }

    try {
      const dexieOwned = await getAccountOwnedPlaylistsFromDexie(user.uid);
      for (const pl of dexieOwned) {
        await replaceCloudPlaylistContents(user.uid, pl);
      }
      setCloudSyncStatus("synced");
      showToast("Synced playlists to cloud");
    } catch (err) {
      console.error("[Pulse Firebase] Cloud sync retry failed:", err);
      setCloudSyncStatus("failed");
      showToast("Cloud sync failed; tap Retry to try again");
    }
  }, [canMigrateSaavnPlaylists, handleMigrateSaavnPlaylists, showToast, user]);

  // Auto-run Saavn playlist migration on sign-in for 8130595547 whenever unattempted non-Saavn tracks exist
  useEffect(() => {
    if (!user?.uid || !canMigrateSaavnPlaylists) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    let cancelled = false;
    const activeUid = user.uid;
    const migrationMetaKey = `saavn_migration_v4:${activeUid}`;

    void db.syncMeta
      .get(migrationMetaKey)
      .then(async (meta) => {
        const attemptedIds = new Set<string>();
        if (meta?.value) {
          try {
            const parsed = JSON.parse(meta.value) as unknown;
            if (Array.isArray(parsed)) {
              for (const id of parsed) {
                if (typeof id === "string") attemptedIds.add(id);
              }
            }
          } catch {
            // Ignore malformed syncMeta
          }
        }
        const [cloud, dexieOwned] = await Promise.all([
          getCloudPlaylistSnapshot(activeUid).catch(() => []),
          getAccountOwnedPlaylistsFromDexie(activeUid).catch(() => []),
        ]);
        const targetCombined = selectTargetSaavnPlaylists([
          ...dexieOwned,
          ...cloud,
        ]);
        const seededNames = new Set([
          "the one",
          "gym",
          "gym mix",
          "gym playlist",
          "spotify liked songs",
        ]);
        const hasDuplicateSeeded = (() => {
          for (const list of [cloud, dexieOwned]) {
            const names = new Set<string>();
            for (const pl of list) {
              const norm = pl.name.trim().toLowerCase();
              if (!seededNames.has(norm)) continue;
              if (names.has(norm)) return true;
              names.add(norm);
            }
          }
          return false;
        })();
        if (hasDuplicateSeeded) {
          await deduplicateAccountPlaylists(activeUid);
        }
        const hasUnattemptedNonSaavn = targetCombined.some((pl) =>
          pl.tracks.some((t) => t.source !== "saavn" && !attemptedIds.has(t.id))
        );
        const cloudLiked = cloud.find(
          (pl) =>
            pl.id === "spotify_liked_12052026" ||
            pl.id === "playlist_spotify_liked_12052026" ||
            pl.name.trim().toLowerCase() === "spotify liked songs"
        );
        const needsExpansionOrCloudSync =
          cloud.length < 3 || !cloudLiked || cloudLiked.tracks.length <= 58;
        console.log("[Pulse Saavn] Guard check:", {
          migrationMetaKey,
          attemptedTrackCount: attemptedIds.size,
          hasUnattemptedNonSaavn,
          needsExpansionOrCloudSync,
          running: saavnMigrationRunningRef.current,
        });
        if (!needsExpansionOrCloudSync && !hasUnattemptedNonSaavn) {
          if (!cancelled) {
            setCloudSyncStatus((prev) => (prev === "idle" ? "synced" : prev));
          }
          return;
        }
        if (cancelled) return;
        await ensurePrimarySeedPlaylists(activeUid);
        if (cancelled) return;
        await handleMigrateSaavnPlaylists(false);
      })
      .catch(() => {
        if (!cancelled) setCloudSyncStatus("failed");
      });

    return () => {
      cancelled = true;
    };
  }, [
    canMigrateSaavnPlaylists,
    deduplicateAccountPlaylists,
    ensurePrimarySeedPlaylists,
    handleMigrateSaavnPlaylists,
    user,
  ]);

  const cycleRepeat = () => {
    setRepeatMode((prev) =>
      prev === "off" ? "all" : prev === "all" ? "one" : "off"
    );
  };

  const openTab = (tab: TabId) => {
    setActiveTab(tab);
    setDiscoverViewStack([]);
  };

  const handleSelectTab = (tab: TabId) => {
    const atRoot =
      discoverViewStack.length === 0 && !(tab === "playlists" && (selectedPlaylistId !== null || onLibraryPage));
    if (tab !== activeTab || !atRoot) {
      openTab(tab);
      if (tab === "playlists" && (tab === activeTab || onLibraryPage)) setSelectedPlaylistId(null);
      return;
    }
    if (tab === "search") {
      if (submittedQuery) clearSearch();
      document.getElementById("search-input")?.focus();
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openLibraryPage = (page: "likes" | "downloads") => {
    setLibraryPageFrom(activeTab === "discover" ? "discover" : "playlists");
    openTab(page);
  };

  const openDetail = (target: DetailTarget) => setDiscoverViewStack((stack) => [...stack, target]);

  /** Artists and albums on a song are only names, so look them up. */
  const searchFor = (text: string) => {
    openTab("search");
    setQuery(text);
    void runSearch(text);
  };

  const dexieOwnedPlaylists = useLiveQuery(
    async () => {
      if (!user?.uid) return [];
      return getAccountOwnedPlaylistsFromDexie(user.uid);
    },
    [user?.uid],
    []
  );

  const currentTrackPlaylists = useMemo(() => {
    if (!currentTrack) return [] as Array<{ id: string | number; name: string }>;
    if (user) {
      const fromDexie = dexieOwnedPlaylists
        .filter((pl) => pl.tracks.some((t) => t.id === currentTrack.id))
        .map((pl) => ({ id: pl.id as string | number, name: pl.name }));
      if (
        selectedPlaylist &&
        selectedPlaylist.id !== undefined &&
        selectedPlaylistTracks.some((t) => t.id === currentTrack.id) &&
        !fromDexie.some((p) => p.id === selectedPlaylist.id)
      ) {
        fromDexie.unshift({
          id: selectedPlaylist.id,
          name: selectedPlaylist.name,
        });
      }
      return fromDexie;
    }
    const matchingIds = new Set(
      allPlaylistTracks
        .filter((pt) => pt.id === currentTrack.id)
        .map((pt) => pt.playlistId)
    );
    return playlists
      .filter((pl) => pl.id !== undefined && matchingIds.has(pl.id))
      .map((pl) => ({ id: pl.id!, name: pl.name }));
  }, [
    currentTrack,
    user,
    dexieOwnedPlaylists,
    selectedPlaylist,
    selectedPlaylistTracks,
    playlists,
    allPlaylistTracks,
  ]);

  const handleRemoveTrackFromPlaylistById = async (
    targetPlaylistId: string | number | null,
    track: Track
  ) => {
    if (targetPlaylistId === null) return;
    const removedKey = user?.uid
      ? `removed_seed_tracks:${user.uid}`
      : "removed_seed_tracks:local";
    void db.syncMeta
      .get(removedKey)
      .then((rec) => {
        let list: string[] = [];
        try {
          const parsed = rec?.value ? JSON.parse(rec.value) : [];
          if (Array.isArray(parsed)) {
            list = parsed.filter((v): v is string => typeof v === "string");
          }
        } catch {
          list = [];
        }
        if (!list.includes(track.id)) {
          list.push(track.id);
          return db.syncMeta.put({
            key: removedKey,
            value: JSON.stringify(list),
            updatedAt: Date.now(),
          });
        }
        return undefined;
      })
      .catch(() => {});
    const wasOffline = offlineIdSet.has(track.id);
    if (user && typeof targetPlaylistId === "string") {
      await syncOrEnqueue(
        "remove_playlist_track",
        { playlistId: targetPlaylistId, trackId: track.id },
        () =>
          removeCloudPlaylistTrack(user.uid, targetPlaylistId, track.id)
      );
    } else if (typeof targetPlaylistId === "number") {
      await db.playlistTracks
        .where("[playlistId+id]")
        .equals([targetPlaylistId, track.id])
        .delete();
    }
    if (wasOffline) {
      const remainingPlaylistTrackIds = new Set<string>();
      if (user?.uid) {
        const owned = await getAccountOwnedPlaylistsFromDexie(user.uid).catch(
          () => []
        );
        for (const pl of owned) {
          if (pl.id === targetPlaylistId) continue;
          for (const pt of pl.tracks) remainingPlaylistTrackIds.add(pt.id);
        }
      } else {
        for (const pt of allPlaylistTracks) {
          if (pt.playlistId !== targetPlaylistId) {
            remainingPlaylistTrackIds.add(pt.id);
          }
        }
      }
      if (
        shouldDeleteOfflineTrack(track.id, {
          likedIds: likedIdSet,
          remainingPlaylistTrackIds,
        })
      ) {
        await handleDeleteOffline(track).catch(() => {});
        showToast("Removed from playlist & downloads");
      } else {
        showToast("Removed from playlist (kept offline for other saved lists)");
      }
    } else {
      if (
        shouldDeleteOfflineTrack(track.id, {
          likedIds: likedIdSet,
          remainingPlaylistTrackIds: new Set(),
        })
      ) {
        void db.streamCache.delete(track.id).catch(() => {});
      }
      showToast("Removed from playlist");
    }
  };

  // Everything saved, for Library
  const playlistTracksById = useMemo(() => {
    const byId = new Map<string, Track[]>();
    if (user) {
      for (const playlist of dexieOwnedPlaylists) byId.set(String(playlist.id), playlist.tracks.map(toTrack));
      if (selectedPlaylistId !== null && cloudPlaylistTracks.length > 0) {
        byId.set(String(selectedPlaylistId), cloudPlaylistTracks.map(toTrack));
      }
    } else {
      for (const playlist of playlists) byId.set(String(playlist.id), []);
      for (const track of allPlaylistTracks) byId.get(String(track.playlistId))?.push(toTrack(track));
    }
    return byId;
  }, [allPlaylistTracks, cloudPlaylistTracks, dexieOwnedPlaylists, playlists, selectedPlaylistId, user]);
  const playlistSummaries = useMemo(
    () =>
      activePlaylists.flatMap((playlist) =>
        playlist.id === undefined
          ? []
          : [summarizePlaylist({ ...playlist, id: playlist.id }, playlistTracksById.get(String(playlist.id)) ?? null, offlineIdSet)]
      ),
    [activePlaylists, offlineIdSet, playlistTracksById]
  );
  const savedTracks = useMemo(
    () => [...activeLikes, ...[...playlistTracksById.values()].flat(), ...offlineRecords.map(toTrack)],
    [activeLikes, offlineRecords, playlistTracksById]
  );
  const playlistActions = {
    folders: playlistFolders,
    pinnedIds: new Set(libraryPins.filter((pin) => pin.type === "playlist").map((pin) => pin.id)),
    onTogglePin: (playlist: PlaylistSummary) =>
      handleTogglePin({ id: String(playlist.id), type: "playlist", title: playlist.name, image: playlist.images[0] }),
    onSetFolder: handleAssignPlaylistFolder,
    onToggleExcludeFromTaste: handleToggleExcludeFromTaste,
    onDelete: setDeletingPlaylist,
  };
  const selectedSummary = playlistSummaries.find((playlist) => playlist.id === selectedPlaylistId) ?? null;

  const forYou = useMixes({
    stats: listeningStats,
    likes: activeLikes,
    recent: recentlyPlayed,
    taste,
    ready: historyRead,
    isOnline,
  });
  const hour = statsNowMs ? new Date(statsNowMs).getHours() : null;
  const greeting =
    hour === null ? "Welcome back" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const heroTrack = currentTrack ?? recentlyPlayed[0] ?? null;

  const songActions: SongActions = {
    currentTrackId: currentTrack?.id,
    isPlaying,
    likedIdSet,
    offlineIdSet,
    downloadProgress,
    downloadStatus,
    downloadErrors,
    onPlayNext: handlePlayNext,
    onAddToQueue: handleAddToQueue,
    onToggleLike: (track) => void handleToggleLike(track),
    onSwipeLike: (track) => void handleSwipeLike(track),
    onDownload: handleDownloadTrack,
    onCancelDownload: handleCancelDownload,
    onAddToPlaylist: setPickerTrack,
    onGoToArtist: (track) => searchFor(track.artist.split(",")[0].trim()),
    onGoToAlbum: (track) => searchFor(track.album),
  };

  const openLanguageChart = (language: string) => {
    const title = `Top songs in ${languageLabel(language)}`;
    loadChart(language).then(
      ({ tracks }) => openDetail({ type: "songs", id: `chart:${language}`, title, subtitle: "Updated daily", tracks, numbered: true }),
      () => showToast(`${title} couldn't be loaded`)
    );
  };

  const miniPlayerShown = currentTrack !== null && !heroVisible;
  const showsTab = (tab: TabId) => activeTab === tab && !discoverView;

  const canRefresh = showsTab("discover") || (showsTab("search") && submittedQuery !== "");
  const handleRefresh = async () => {
    try {
      if (activeTab === "search") await runSearch(submittedQuery, undefined, true);
      else await refreshHome();
    } catch {
      showToast("Couldn’t refresh. Check your connection.");
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-dvh overflow-x-hidden bg-background text-zinc-900 dark:text-zinc-100 flex flex-col">
      {/* Hidden native audio elements (dual deck for gapless/crossfade + isolated local EQ deck) */}
      <audio ref={audioARef} playsInline preload="none" />
      <audio ref={audioBRef} playsInline preload="none" />
      <audio ref={localEqAudioRef} playsInline preload="none" />

      <PullToRefresh enabled={canRefresh} onRefresh={handleRefresh} />
      <SongActionsProvider value={songActions}>
        <main
          className={`mx-auto w-full max-w-2xl flex-1 px-4 pt-[var(--screen-top)] ${miniPlayerShown ? "pb-52" : "pb-32"}`}
        >
          {discoverView && (
            <DetailView
              target={discoverView}
              onOpen={openDetail}
              onBack={closeDetail}
              onPlayAll={(tracks, index, shuffled) =>
                handlePlayDiscoverList(tracks, index, shuffled, "title" in discoverView ? discoverView.title : undefined)
              }
              onDownloadBatch={handleDownloadBatch}
            />
          )}

          {/* Home stays in place while hidden, so coming back is instant */}
          <WhenShown shown={showsTab("discover")}>
            <HomeTab
              greeting={greeting}
              forYou={forYou}
              languages={taste?.languages ?? []}
              recentlyPlayed={recentlyPlayed}
              offlineIdSet={offlineIdSet}
              isOnline={isOnline}
              onOpen={openDetail}
              onOpenDownloads={() => openLibraryPage("downloads")}
              onOpenSettings={() => setSettingsOpen(true)}
              onPlayAll={handlePlayDiscoverList}
              onClearRecent={async () => {
                await db.recentlyPlayed.clear();
                showToast("Cleared recently played");
              }}
              hero={
                heroTrack && (
                  <HomeHero
                    track={heroTrack}
                    greeting={greeting}
                    loaded={currentTrack !== null}
                    isPlaying={isPlaying}
                    isLoading={isLoadingTrack}
                    isLiked={likedIdSet.has(heroTrack.id)}
                    isDownloaded={offlineIdSet.has(heroTrack.id)}
                    currentTime={currentTime}
                    duration={duration}
                    subscribePlaybackTime={subscribePlaybackTime}
                    onPlayPause={() => (currentTrack ? void handleTogglePlay() : void playTrackWithRadio(heroTrack))}
                    prevTrack={neighbour(-1)}
                    nextTrack={queueIndex + 1 < queue.length || shuffle || repeatMode === "all" ? neighbour(1) : null}
                    onPrev={handleSwipePrev}
                    onNext={handleNext}
                    onSeek={handleSeek}
                    onToggleLike={() => void handleToggleLike(heroTrack)}
                    onOpenPlayer={() => {
                      setNowPlayingInitialView("player");
                      setNowPlayingOpen(true);
                    }}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onVisibleChange={setHeroVisible}
                  />
                )
              }
              installHint={
                (showA2hsHint || installPrompt) && (
                  <div className="flex items-center gap-1 rounded-2xl bg-zinc-200/70 pl-4 pr-1 dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={handleInstallApp}
                      className="flex min-h-13 flex-1 items-center gap-3 text-left text-[0.94rem] font-medium"
                    >
                      <Download className="h-5 w-5 shrink-0" />
                      Add Pulse to your home screen
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss install hint"
                      onClick={() => {
                        setShowA2hsHint(false);
                        setInstallPrompt(null);
                        trackEvent("pwa_install_dismissed", { platform: navigator.platform });
                        try {
                          localStorage.setItem("pulse_a2hs_dismissed", "1");
                        } catch {
                          // Ignore storage errors
                        }
                      }}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-500 dark:text-zinc-400"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                )
              }
            />
          </WhenShown>

          {showsTab("search") && (
            <SearchTab
              query={query}
              submittedQuery={submittedQuery}
              suggestions={suggestions}
              searching={searching}
              error={searchError}
              results={searchResultsView}
              onQueryChange={setQuery}
              onSearch={(text) => void runSearch(text)}
              onClear={clearSearch}
              onOpen={openDetail}
              onOpenLanguage={openLanguageChart}
              onPlaySong={playTrackWithRadio}
              onPlayAll={handlePlayDiscoverList}
            />
          )}

          {showsTab("playlists") &&
            (selectedSummary ? (
              <PlaylistView
                key={selectedSummary.id}
                playlist={selectedSummary}
                tracks={selectedPlaylistTracks}
                actions={playlistActions}
                onBack={() => setSelectedPlaylistId(null)}
                onPlayAll={playTrackList}
                onDownloadBatch={handleDownloadBatch}
                onRename={(name) => void handleRenamePlaylist(name)}
                onSmartReorder={() => void handleSmartReorderPlaylist()}
                onMoveTrack={(index, delta) => void handleMovePlaylistTrack(index, delta)}
                onRemoveTrack={(track) => void handleRemoveTrackFromPlaylistById(selectedPlaylistId, track)}
              />
            ) : (
              <LibraryTab
                likes={activeLikes}
                downloadCount={offlineRecords.length}
                downloadBytes={totalOfflineBytes}
                onRepeat={listeningStats.onRepeatTracks}
                playlists={playlistSummaries}
                savedTracks={savedTracks}
                actions={playlistActions}
                syncStatus={user ? cloudSyncStatus : "off"}
                onRetrySync={() => void handleRetryCloudSync()}
                onOpenLikes={() => openLibraryPage("likes")}
                onOpenDownloads={() => openLibraryPage("downloads")}
                onOpenPlaylist={setSelectedPlaylistId}
                onOpen={openDetail}
                onOpenSettings={() => setSettingsOpen(true)}
                onCreatePlaylist={(name) =>
                  void handleCreatePlaylist(name).then((id) => {
                    setSelectedPlaylistId(id);
                    if (!suggestAccount()) showToast("Playlist created");
                  })
                }
                onImportPlaylist={() => setImportPlaylistOpen(true)}
                onCreateAiPlaylist={() => setAiPlaylistOpen(true)}
                onCreateFolder={handleCreateFolder}
                onDeleteFolder={handleDeleteFolder}
              />
            ))}

          {showsTab("likes") && (
            <LikesTab
              likes={activeLikes}
              onBack={() => setActiveTab(libraryPageFrom)}
              onPlayAll={playTrackList}
              onDownloadBatch={handleDownloadBatch}
            />
          )}

          {showsTab("downloads") && (
            <DownloadsTab
              downloadingSongs={downloadingSongs}
              bulkProgress={bulkProgress}
              onCancelBulkDownload={handleCancelBulkDownload}
              upgrade={upgrades.progress}
              onStopUpgrade={upgrades.stop}
              offlineRecords={offlineRecords}
              totalOfflineBytes={totalOfflineBytes}
              storagePersistence={storagePersistence}
              onRequestPersistence={() => void handleRequestPersistence()}
              missingManifestTracksCount={missingManifestTracks.length}
              restoringDownloads={restoringDownloads}
              onRestoreDownloads={handleRestoreDownloads}
              onClearAllDownloads={handleClearAllDownloads}
              onBack={() => setActiveTab(libraryPageFrom)}
              onPlayAll={playTrackList}
              onDeleteOffline={handleDeleteOffline}
            />
          )}
        </main>
      </SongActionsProvider>

      {/* Toast Notification (non-blocking unless interactive action) */}
      {/* The region is always there, so screen readers announce what appears in it */}
      <div role="status" className="pointer-events-none fixed inset-x-4 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[70] flex justify-center">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.message}
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={PULSE_SNAPPY_SPRING}
            className={`${
              toast.actionLabel ? "pointer-events-auto" : "pointer-events-none"
            } flex items-center gap-3 rounded-2xl bg-zinc-900 dark:bg-zinc-100 px-4 py-3 text-[0.94rem] font-medium text-white dark:text-zinc-900 shadow-lg`}
          >
            <span className="min-w-0 text-balance">{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  const fn = toast.onAction;
                  setToast(null);
                  fn?.();
                }}
                className="-my-1.5 min-h-11 shrink-0 rounded-xl px-2 text-[0.94rem] font-semibold text-violet-300 dark:text-violet-700"
              >
                {toast.actionLabel}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* Compact Bulk Download Progress Bar */}
      {bulkProgress && bulkProgress.total > 0 && activeTab !== "downloads" && (
        <div
          className={`fixed inset-x-0 z-30 mx-auto max-w-2xl px-2.5 ${
            miniPlayerShown
              ? "bottom-[calc(9.9rem+env(safe-area-inset-bottom))]"
              : "bottom-[calc(5.2rem+env(safe-area-inset-bottom))]"
          }`}
        >
          <div className={`flex items-center gap-2 rounded-2xl py-1 pl-4 pr-2 ${DOCK_CARD}`}>
            <button type="button" onClick={() => openLibraryPage("downloads")} className="min-w-0 flex-1 py-2 text-left">
              <span className="mb-1.5 block truncate text-sm font-medium">
                Downloading {bulkProgress.completed + bulkProgress.failed} of {bulkProgress.total}
                {bulkProgress.currentTrack ? ` · ${songTitle(bulkProgress.currentTrack.title)}` : ""}
              </span>
              <ProgressBar
                percent={((bulkProgress.completed + bulkProgress.failed) / bulkProgress.total) * 100}
                label="Downloads"
              />
            </button>
            <button type="button" onClick={handleCancelBulkDownload} className="h-11 shrink-0 px-3 text-sm font-semibold">
              Stop
            </button>
          </div>
        </div>
      )}

      <BottomBar>
        {currentTrack && miniPlayerShown && (
          <MiniPlayerBar
            track={currentTrack}
            isPlaying={isPlaying}
            isLoadingTrack={isLoadingTrack}
            currentTime={currentTime}
            subscribePlaybackTime={subscribePlaybackTime}
            duration={duration}
            onOpenNowPlaying={() => {
              setNowPlayingInitialView("player");
              setNowPlayingOpen(true);
            }}
            onTogglePlay={handleTogglePlay}
            onPrev={handlePrev}
            onSwipePrev={handleSwipePrev}
            onNext={handleNext}
          />
        )}
        <BottomNav activeTab={activeTab} onSelectTab={handleSelectTab} />
      </BottomBar>

      {/* Full-Screen Now Playing Sheet */}
      <NowPlayingSheet
        open={nowPlayingOpen}
        view={nowPlayingInitialView}
        onViewChange={setNowPlayingInitialView}
        track={currentTrack}
        isPlaying={isPlaying}
        isOfflinePlayback={isOfflinePlayback}
        currentTime={currentTime}
        subscribePlaybackTime={subscribePlaybackTime}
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
        onSwipePrev={handleSwipePrev}
        onNext={handleNext}
        onToggleShuffle={() => setShuffle((prev) => !prev)}
        onCycleRepeat={cycleRepeat}
        onToggleLike={handleToggleLike}
        onDownload={handleDownloadTrack}
        onDeleteDownload={(t) => void handleDeleteOffline(t)}
        onAddToPlaylist={(t) => {
          setNowPlayingOpen(false);
          setPickerTrack(t);
        }}
        containingPlaylists={currentTrackPlaylists}
        onRemoveFromPlaylist={(playlistId, t) =>
          void handleRemoveTrackFromPlaylistById(playlistId, t)
        }
        onNavigateToOrigin={() => {
          setNowPlayingOpen(false);
          openTab(playbackOrigin.tab);
          if (playbackOrigin.tab === "playlists") setSelectedPlaylistId(playbackOrigin.playlistId ?? null);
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
        onReorderQueue={(nextQueue) => {
          const activeId = currentTrack?.id;
          setQueue(nextQueue);
          if (activeId) {
            const nextIdx = nextQueue.findIndex((t) => t.id === activeId);
            if (nextIdx >= 0) setQueueIndex(nextIdx);
          }
        }}
        onRemoveFromQueue={(removeIdx) => {
          setQueue((prev) => {
            if (removeIdx < 0 || removeIdx >= prev.length || removeIdx === queueIndex) {
              return prev;
            }
            const next = prev.filter((_, i) => i !== removeIdx);
            if (removeIdx < queueIndex) {
              setQueueIndex((qi) => Math.max(0, qi - 1));
            }
            return next;
          });
          showToast("Removed from queue");
        }}
        eqPreset={eqPreset}
        onChangeEqPreset={setEqPreset}
        onNavigateToArtist={(artistName) => {
          setNowPlayingOpen(false);
          searchFor(artistName.split(",")[0].trim());
        }}
        onNavigateToAlbum={(albumName) => {
          setNowPlayingOpen(false);
          searchFor(albumName);
        }}
        onOpenShareCard={(t, lines) => {
          setShareCardData({ track: t, lyricLines: lines });
        }}
        originLabel={originLabel}
        menuOpen={playerMenuOpen}
        onMenuOpenChange={setPlayerMenuOpen}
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
        onboardingPrompt={onboardingPrompt}
        onClose={() => {
          setAccountOpen(false);
          setOnboardingPrompt(false);
        }}
      />

      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        accountName={user ? formatUserIdentifier(user) : null}
        onOpenAccount={() => setAccountOpen(true)}
        onOpenTaste={() => setTastePicker("settings")}
        themeMode={themeMode}
        onChangeThemeMode={setThemeMode}
        crossfadeSeconds={crossfadeSeconds}
        onChangeCrossfadeSeconds={setCrossfadeSeconds}
        downloadCount={offlineRecords.length}
        downloadBytes={totalOfflineBytes}
        bulkProgress={bulkProgress}
        onDownloadLibrary={() =>
          void handleDownloadBatch([...activeLikes, ...[...playlistTracksById.values()].flat()])
        }
        onCancelBulkDownload={handleCancelBulkDownload}
        onCleanUpDownloads={() =>
          handleCleanupOrphanedDownloads([...activeLikes, ...[...playlistTracksById.values()].flat()].map((t) => t.id))
        }
        onExportLibrary={handleExportLibrary}
        onImportLibrary={handleImportLibrary}
      />

      {tastePicker !== "closed" && (
        <TastePicker
          initial={taste}
          welcome={tastePicker === "welcome"}
          onDone={(next) => {
            saveTaste(next);
            setTaste(next);
            closeTastePicker();
          }}
          onSkip={closeTastePicker}
        />
      )}

      <ConfirmSheet
        open={deletingPlaylist !== null}
        title={`Delete “${deletingPlaylist?.name ?? ""}”?`}
        text="The songs stay in your likes and downloads."
        confirmLabel="Delete playlist"
        onConfirm={() => {
          if (deletingPlaylist) void handleDeletePlaylist(deletingPlaylist.id);
        }}
        onClose={() => setDeletingPlaylist(null)}
      />

      <ConfirmSheet
        open={upgrades.question !== null && !nowPlayingOpen && openSheets.length <= 1}
        title={`Better sound for ${upgrades.question?.count === 1 ? "1 download" : `${upgrades.question?.count ?? 0} downloads`}?`}
        text={`Replaces them with 320 kbps versions while Pulse is open. About ${formatBytes(upgrades.question?.bytes ?? 0)}, so best on Wi‑Fi.`}
        confirmLabel="Upgrade"
        cancelLabel="Not now"
        danger={false}
        onConfirm={upgrades.accept}
        onClose={upgrades.close}
      />

      {/* AI Prompted Playlist Modal */}
      <AiPlaylistModal
        open={aiPlaylistOpen}
        onClose={() => setAiPlaylistOpen(false)}
        onPlayTracks={(tracks) => {
          if (tracks.length > 0) playTrackList(tracks, 0);
        }}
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
          showToast(`Saved "${playlistName}"`);
        }}
      />

      {/* Shareable Lyric / Stat Card Modal */}
      <ShareCardModal
        open={shareCardData !== null}
        onClose={() => setShareCardData(null)}
        track={shareCardData?.track ?? null}
        lyricLines={shareCardData?.lyricLines}
        stats={listeningStats}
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
    </MotionConfig>
  );
}
