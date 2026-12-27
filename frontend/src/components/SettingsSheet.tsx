"use client";

import { ArrowDownToLine, BrushCleaning, ChevronDown, ClipboardList, ChevronRight, CircleUser, Download, Loader2, RefreshCw, Sparkles, Upload } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { BottomSheet, SheetItem } from "@/components/BottomSheet";
import type { BulkDownloadProgress } from "@/lib/bulkDownload";
import { formatBytes } from "@/lib/format";
import { getDownloadQuality, setDownloadQuality, subscribeToDownloadQuality } from "@/lib/download-quality";
import { lockScreenReport } from "@/lib/lock-screen-report";
import { getNativePlayer } from "@/lib/native-player";
import { isAppleMobile } from "@/lib/platform";
import type { ThemeMode } from "@/lib/types";

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  /** Email or phone when signed in. */
  accountName: string | null;
  onOpenAccount: () => void;
  onOpenTaste: () => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  crossfadeSeconds: number;
  onChangeCrossfadeSeconds: (seconds: number) => void;
  downloadCount: number;
  downloadBytes: number;
  bulkProgress: BulkDownloadProgress | null;
  onDownloadLibrary: () => void;
  onCancelBulkDownload: () => void;
  onCleanUpDownloads: () => Promise<void>;
  onExportLibrary: () => Promise<void>;
  onImportLibrary: (file: File) => Promise<string>;
}

export function SettingsSheet({ open, onClose, ...props }: SettingsSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} label="Settings">
      <Settings {...props} onClose={onClose} />
    </BottomSheet>
  );
}

function Settings({
  onClose,
  accountName,
  onOpenAccount,
  onOpenTaste,
  themeMode,
  onChangeThemeMode,
  crossfadeSeconds,
  onChangeCrossfadeSeconds,
  downloadCount,
  downloadBytes,
  bulkProgress,
  onDownloadLibrary,
  onCancelBulkDownload,
  onCleanUpDownloads,
  onExportLibrary,
  onImportLibrary,
}: Omit<SettingsSheetProps, "open">) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const native = getNativePlayer();
  const downloadQuality = useSyncExternalStore(subscribeToDownloadQuality, getDownloadQuality, () => "high" as const);

  const run = async (work: () => Promise<string>, failure: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ text: await work(), failed: false });
    } catch (error) {
      setMessage({ text: error instanceof Error && error.message ? error.message : failure, failed: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-2">
      <h1 className="px-4 text-2xl font-bold tracking-[-0.045em]">Settings</h1>

      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenAccount();
        }}
        className="mx-2 flex w-[calc(100%-1rem)] items-center gap-4 rounded-[1.35rem] bg-zinc-100 p-4 text-left active:bg-zinc-200 dark:bg-zinc-800 dark:active:bg-zinc-700"
      >
        <CircleUser className="h-10 w-10 shrink-0" strokeWidth={1.5} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-semibold tracking-tight">{accountName ?? "Sign in or sign up"}</span>
          <span className="block text-sm text-zinc-600 dark:text-zinc-300">
            {accountName ? "Your library is backed up" : "Back up your music and use it on every device"}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-zinc-500 dark:text-zinc-400" />
      </button>

      <div>
        <SheetItem
          icon={Sparkles}
          label="Languages and artists"
          onSelect={() => {
            onClose();
            onOpenTaste();
          }}
        />
        <Choice
          label="Theme"
          value={themeMode}
          options={[
            ["system", "Automatic"],
            ["light", "Light"],
            ["dark", "Dark"],
          ]}
          onChange={onChangeThemeMode}
        />
        <Choice
          label="Download quality"
          detail={downloadQuality === "high" ? "Best sound" : "Half the size, for new downloads"}
          value={downloadQuality}
          options={[
            ["high", "High"],
            ["saver", "Data saver"],
          ]}
          onChange={setDownloadQuality}
        />
        {bulkProgress && (
          <SheetItem
            icon={Loader2}
            label="Stop downloading"
            detail={`${bulkProgress.completed + bulkProgress.failed} of ${bulkProgress.total} done`}
            onSelect={onCancelBulkDownload}
          />
        )}

        <button
          type="button"
          aria-expanded={showMore}
          onClick={() => setShowMore((shown) => !shown)}
          className="flex min-h-[3.25rem] w-full items-center justify-between rounded-2xl px-4 py-2 text-left text-base font-medium active:bg-zinc-100 dark:active:bg-zinc-800"
        >
          More
          <ChevronDown className={`h-5 w-5 text-zinc-500 transition-transform dark:text-zinc-400 ${showMore ? "rotate-180" : ""}`} />
        </button>
        {showMore && (
          <>
            {/* The Android app's own player has no crossfade */}
            {!native && (
              <label className="block px-4 py-2">
                <span className="flex justify-between text-base font-medium">
                  Blend songs together
                  <span className="tabular-nums text-zinc-600 dark:text-zinc-300">{crossfadeSeconds === 0 ? "Off" : `${crossfadeSeconds} sec`}</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={12}
                  value={crossfadeSeconds}
                  onChange={(e) => onChangeCrossfadeSeconds(Number(e.target.value))}
                  className="pulse-slider mt-2 h-11 w-full"
                />
              </label>
            )}
            {!bulkProgress && (
              <SheetItem icon={ArrowDownToLine} label="Download my whole library" detail="Uses a lot of data and space" onSelect={onDownloadLibrary} />
            )}
            {downloadCount > 0 && (
              <SheetItem
                icon={BrushCleaning}
                label="Free up space"
                detail={`Deletes downloads that aren’t liked or in a playlist. Using ${formatBytes(downloadBytes)}.`}
                onSelect={() => void run(async () => (await onCleanUpDownloads(), "Done"), "That didn’t work")}
              />
            )}
            <SheetItem
              icon={Download}
              label="Save a copy of my library"
              onSelect={() => void run(async () => (await onExportLibrary(), "Saved as pulse-library.json"), "The copy couldn’t be saved")}
            />
            <SheetItem icon={Upload} label="Bring in a saved copy" onSelect={() => fileRef.current?.click()} />
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              aria-label="Library file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void run(() => onImportLibrary(file), "That file couldn’t be read");
              }}
            />
            {isAppleMobile() && (
              <SheetItem
                icon={ClipboardList}
                label="Copy lock screen report"
                detail={`Version ${process.env.NEXT_PUBLIC_VERSION}. Has no song names.`}
                onSelect={() =>
                  void run(
                    async () => (await navigator.clipboard.writeText(lockScreenReport()), "Copied. Paste it where you need it."),
                    "It couldn’t be copied"
                  )
                }
              />
            )}
            {native?.appVersion && (
              <SheetItem icon={RefreshCw} label="Check for updates" detail={`Pulse for Android ${native.appVersion}`} onSelect={() => native.checkForUpdate()} />
            )}
          </>
        )}
      </div>

      {message && (
        <p
          role="status"
          className={`mx-4 rounded-2xl px-4 py-3 text-[0.94rem] ${
            message.failed ? "bg-rose-500/12 text-rose-800 dark:text-rose-200" : "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
          }`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

function Choice<T extends string>({
  label,
  detail,
  value,
  options,
  onChange,
}: {
  label: string;
  detail?: string;
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="px-4 py-2">
      <p className="text-base font-medium">{label}</p>
      {detail && <p className="text-sm text-zinc-600 dark:text-zinc-300">{detail}</p>}
      <div className="mt-2 flex gap-1 rounded-2xl bg-zinc-100 p-1 dark:bg-zinc-800">
        {options.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={value === id}
            onClick={() => onChange(id)}
            className={`h-11 flex-1 rounded-xl text-[0.94rem] font-semibold ${value === id ? "pulse-accent-btn" : "text-zinc-600 dark:text-zinc-300"}`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
