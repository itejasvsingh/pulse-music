"use client";

import {
  Check,
  Copy,
  Loader2,
  Plus,
  QrCode,
  Radio,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  addTrackToJamQueue,
  createJamRoom,
  removeTrackFromJamQueue,
  subscribeJamQueue,
  subscribeJamRoom,
  updateJamPlaybackState,
} from "@/lib/firebase";
import { formatDuration } from "@/lib/format";
import { generateQrMatrix } from "@/lib/qr";
import type { JamQueueItem, JamRoomState, Track } from "@/lib/types";

interface LiveJamModalProps {
  open: boolean;
  onClose: () => void;
  userUid: string | null;
  userName: string;
  initialRoomCode?: string | null;
  currentTrack: Track | null;
  onPlayTrack: (track: Track) => void;
}

export function LiveJamModal({
  open,
  onClose,
  userUid,
  userName,
  initialRoomCode,
  currentTrack,
  onPlayTrack,
}: LiveJamModalProps) {
  const [roomCodeOverride, setRoomCodeOverride] = useState<string | null>(null);
  const roomCode =
    roomCodeOverride !== null
      ? roomCodeOverride
      : initialRoomCode
      ? initialRoomCode.toUpperCase()
      : "";
  const [joinInput, setJoinInput] = useState<string>("");
  const [roomNameInput, setRoomNameInput] = useState<string>("Pulse Live Jam");
  const [room, setRoom] = useState<JamRoomState | null>(null);
  const [queueItems, setQueueItems] = useState<JamQueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);

  // Subscribe to Firestore Live Jam Room and Queue; cleanly unsubscribe on exit/close
  useEffect(() => {
    if (!open || !roomCode) return;

    const unsubRoom = subscribeJamRoom(
      roomCode,
      (nextRoom) => {
        setRoom(nextRoom);
        if (!nextRoom) {
          setError("Jam room ended or not found");
        } else {
          setError(null);
        }
      },
      (err) => setError(err.message)
    );
    const unsubQueue = subscribeJamQueue(
      roomCode,
      (items) => setQueueItems(items),
      (err) => setError(err.message)
    );

    return () => {
      unsubRoom();
      unsubQueue();
    };
  }, [open, roomCode]);

  const shareUrl = useMemo(() => {
    if (!roomCode) return "";
    if (typeof window === "undefined") return `?jam=${roomCode}`;
    const url = new URL(window.location.href);
    url.searchParams.set("jam", roomCode);
    return url.toString();
  }, [roomCode]);

  const qrMatrix = useMemo(() => {
    if (!showQr || !shareUrl) return null;
    return generateQrMatrix(shareUrl);
  }, [showQr, shareUrl]);

  if (!open) return null;

  const handleCreateRoom = async () => {
    if (!userUid) {
      setError("Sign in to host a Live Jam Room");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const code = await createJamRoom(
        userUid,
        userName,
        roomNameInput,
        currentTrack
      );
      setRoomCodeOverride(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create room");
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = () => {
    const cleaned = joinInput
      .trim()
      .replace(/^.*jam=/i, "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase();
    if (!cleaned) return;
    setError(null);
    setRoomCodeOverride(cleaned);
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await fetch(
        `/api/music/search?q=${encodeURIComponent(q)}&source=all`
      );
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        setSearchResults(data.tracks ?? []);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleAddTrack = async (track: Track) => {
    if (!userUid || !roomCode) return;
    const nextOrder =
      queueItems.length > 0
        ? Math.max(...queueItems.map((i) => i.order)) + 1
        : 0;
    await addTrackToJamQueue(roomCode, track, userUid, userName, nextOrder);
    if (room?.hostUid === userUid && !room.currentTrack) {
      await updateJamPlaybackState(roomCode, {
        currentTrack: track,
        isPlaying: true,
        positionSec: 0,
      });
      onPlayTrack(track);
    }
  };

  const handleCopyLink = () => {
    if (!shareUrl || typeof navigator === "undefined") return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-cyan-500" />
            <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              Live Jam Room
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live Jam"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!userUid ? (
            <p className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
              Sign in from your Account menu to host or add songs to a Live Jam Room.
            </p>
          ) : null}

          {error && (
            <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}

          {!roomCode ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Start a Jam
                </p>
                <input
                  type="text"
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                  placeholder="Room name"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-base text-zinc-900 dark:text-zinc-100 outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !userUid}
                  onClick={handleCreateRoom}
                  className="pulse-accent-btn w-full rounded-xl py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {busy ? "Creating..." : "Create Live Jam Room"}
                </button>
              </div>

              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Join with Code or Link
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value)}
                    placeholder="Enter room code (e.g. A1B2C3)"
                    className="flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-base text-zinc-900 dark:text-zinc-100 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleJoinRoom}
                    className="rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2 text-xs font-semibold text-white dark:text-zinc-900"
                  >
                    Join
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-800/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                      {room?.name || "Connecting..."}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      Code: <span className="font-mono font-bold">{roomCode}</span>
                      {room?.hostName ? ` · Host: ${room.hostName}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRoomCodeOverride("");
                      setRoom(null);
                      setQueueItems([]);
                    }}
                    className="rounded-lg bg-zinc-200/80 dark:bg-zinc-700 px-2.5 py-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200"
                  >
                    Leave
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? "Copied Link" : "Copy Invite Link"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowQr((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    QR
                  </button>
                </div>

                {showQr && qrMatrix && (
                  <div className="flex flex-col items-center rounded-xl bg-white p-3">
                    <svg
                      width={168}
                      height={168}
                      viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                      role="img"
                      aria-label="Live Jam QR code"
                    >
                      <rect
                        width={qrMatrix.length}
                        height={qrMatrix.length}
                        fill="#ffffff"
                      />
                      {qrMatrix.map((row, r) =>
                        row.map((dark, c) =>
                          dark ? (
                            <rect
                              key={`${r}-${c}`}
                              x={c}
                              y={r}
                              width={1}
                              height={1}
                              fill="#09090b"
                            />
                          ) : null
                        )
                      )}
                    </svg>
                    <p className="mt-1.5 text-[10px] text-zinc-500">
                      Scan to join {roomCode}
                    </p>
                  </div>
                )}
              </div>

              {/* Search & add to shared queue */}
              <div className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleSearch();
                      }}
                      placeholder="Add Saavn or YouTube track..."
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 pl-9 pr-3 py-2 text-base text-zinc-900 dark:text-zinc-100 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSearch}
                    disabled={searching}
                    className="rounded-xl bg-zinc-900 dark:bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-white dark:text-zinc-900"
                  >
                    {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Find"}
                  </button>
                </div>

                {searchResults.length > 0 && (
                  <div className="max-h-44 overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800">
                    {searchResults.slice(0, 6).map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                            {t.title}
                          </p>
                          <p className="truncate text-[11px] text-zinc-500">
                            {t.artist} · {t.source === "youtube" ? "YouTube" : "Saavn"}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddTrack(t)}
                          className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300"
                        >
                          <Plus className="h-3 w-3" />
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Shared Queue */}
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Shared Queue ({queueItems.length})
                </p>
                {queueItems.length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-400">
                    Queue is empty — add tracks above!
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {queueItems.map((item) => {
                      const canRemove =
                        userUid === item.addedByUid ||
                        userUid === room?.hostUid;
                      return (
                        <div
                          key={item.itemId}
                          className="flex items-center gap-2.5 rounded-xl border border-zinc-200/70 dark:border-zinc-800 px-3 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onPlayTrack(item);
                              if (userUid === room?.hostUid) {
                                void updateJamPlaybackState(roomCode, {
                                  currentTrack: item,
                                  isPlaying: true,
                                  positionSec: 0,
                                });
                              }
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                              {item.title}
                            </p>
                            <p className="truncate text-[11px] text-zinc-500">
                              {item.artist} · added by {item.addedByName || "Guest"}
                            </p>
                          </button>
                          <span className="text-[11px] text-zinc-400 tabular-nums">
                            {formatDuration(item.duration)}
                          </span>
                          {canRemove && (
                            <button
                              type="button"
                              onClick={() =>
                                void removeTrackFromJamQueue(
                                  roomCode,
                                  item.itemId
                                )
                              }
                              aria-label="Remove from jam queue"
                              className="p-1 text-zinc-400 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
