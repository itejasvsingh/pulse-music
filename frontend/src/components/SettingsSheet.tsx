"use client";

import { ArrowDownToLine, BrushCleaning, ChevronRight, CircleUser, Download, Loader2, RefreshCw, Sparkles, Upload } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { BottomSheet, SheetItem } from "@/components/BottomSheet";
import type { BulkDownloadProgress } from "@/lib/bulkDownload";
import { formatBytes } from "@/lib/format";
import { getNativePlayer } from "@/lib/native-player";
import type { SaavnQuality, ThemeMode } from "@/lib/types";

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  /** Email or phone when signed in. */
  accountName: string | null;
  onOpenAccount: () => void;
  onOpenTaste: () => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  quality: SaavnQuality;
  onChangeQuality: (quality: SaavnQuality) => void;
  gaplessEnabled: boolean;
  onChangeGaplessEnabled: (enabled: boolean) => void;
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
  quality,
  onChangeQuality,
  gaplessEnabled,
  onChangeGaplessEnabled,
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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const native = getNativePlayer();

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
    <div className="space-y-6 pb-2">
      <h1 className="px-4 text-3xl font-bold tracking-[-0.045em]">Settings</h1>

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

      <Group title="For you">
        <SheetItem
          icon={Sparkles}
          label="Languages and artists"
          detail="Changes the mixes and charts on Home"
          onSelect={() => {
            onClose();
            onOpenTaste();
          }}
        />
      </Group>

      <Group title="Look and sound">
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
          label="Sound quality"
          detail="High quality uses about twice the data"
          value={quality}
          options={[
            ["160kbps", "Data saver"],
            ["320kbps", "High"],
          ]}
          onChange={onChangeQuality}
        />
        {/* The Android app's own player has no gaps and no crossfade */}
        {!native && (
          <>
            <label className="flex min-h-[3.25rem] items-center justify-between gap-4 px-4 py-2">
              <span className="text-base font-medium">No gaps between songs</span>
              <input
                type="checkbox"
                role="switch"
                checked={gaplessEnabled}
                onChange={(e) => onChangeGaplessEnabled(e.target.checked)}
                className="relative h-8 w-[3.25rem] shrink-0 cursor-pointer appearance-none rounded-full bg-zinc-300 transition-colors before:absolute before:left-1 before:top-1 before:h-6 before:w-6 before:rounded-full before:bg-white before:transition-transform checked:bg-[var(--accent-primary)] checked:before:translate-x-5 dark:bg-zinc-700"
              />
            </label>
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
          </>
        )}
      </Group>

      <Group title="Downloads" detail={downloadCount > 0 ? `${downloadCount} songs, ${formatBytes(downloadBytes)}` : undefined}>
        {bulkProgress ? (
          <SheetItem
            icon={Loader2}
            label="Stop downloading"
            detail={`${bulkProgress.completed + bulkProgress.failed} of ${bulkProgress.total} done`}
            onSelect={onCancelBulkDownload}
          />
        ) : (
          <SheetItem icon={ArrowDownToLine} label="Download my whole library" detail="Uses a lot of data and space" onSelect={onDownloadLibrary} />
        )}
        {downloadCount > 0 && (
          <SheetItem
            icon={BrushCleaning}
            label="Free up space"
            detail="Deletes downloads that aren’t liked or in a playlist"
            onSelect={() => void run(async () => (await onCleanUpDownloads(), "Done"), "That didn’t work")}
          />
        )}
      </Group>

      <Group title="Library file">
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
      </Group>

      {message && (
        <p
          role="status"
          className={`mx-4 rounded-2xl px-4 py-3 text-[15px] ${
            message.failed ? "bg-rose-500/12 text-rose-800 dark:text-rose-200" : "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200"
          }`}
        >
          {message.text}
        </p>
      )}

      {native?.appVersion && (
        <Group title="About">
          <SheetItem icon={RefreshCw} label="Check for updates" detail={`Pulse for Android ${native.appVersion}`} onSelect={() => native.checkForUpdate()} />
        </Group>
      )}
    </div>
  );
}

function Group({ title, detail, children }: { title: string; detail?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="flex justify-between gap-3 px-4 pb-1 text-sm font-medium text-zinc-600 dark:text-zinc-300">
        {title}
        {detail && <span className="font-normal">{detail}</span>}
      </h2>
      {children}
    </section>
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
            className={`h-11 flex-1 rounded-xl text-[15px] font-semibold ${value === id ? "pulse-accent-btn" : "text-zinc-600 dark:text-zinc-300"}`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
