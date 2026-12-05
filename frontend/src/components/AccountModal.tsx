"use client";

import type { User } from "firebase/auth";
import {
  Cloud,
  CloudOff,
  Download,
  Loader2,
  LogOut,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  friendlyAuthError,
  isFirebaseConfigured,
  resetPasswordEmail,
  signInEmail,
  signInPhonePin,
  signOutUser,
  signUpEmail,
  signUpPhonePin,
} from "@/lib/firebase";
import type { BulkDownloadProgress } from "@/lib/bulkDownload";
import { formatBytes } from "@/lib/format";
import type { SaavnQuality, ThemeMode } from "@/lib/types";

interface AccountModalProps {
  open: boolean;
  user: User | null;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  saavnQuality: SaavnQuality;
  onChangeSaavnQuality: (q: SaavnQuality) => void;
  offlineCount: number;
  offlineBytes: number;
  bulkProgress: BulkDownloadProgress | null;
  onDownloadAllLibrary: () => void;
  onCancelBulkDownload: () => void;
  onExportLibrary: () => Promise<void>;
  onImportLibrary: (file: File) => Promise<string>;
  onClose: () => void;
}

export function AccountModal({
  open,
  user,
  themeMode,
  onChangeThemeMode,
  saavnQuality,
  onChangeSaavnQuality,
  offlineCount,
  offlineBytes,
  bulkProgress,
  onDownloadAllLibrary,
  onCancelBulkDownload,
  onExportLibrary,
  onImportLibrary,
  onClose,
}: AccountModalProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [authMethod, setAuthMethod] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (authMethod === "email") {
      if (!email.trim() || password.length < 6) return;
    } else {
      if (!phoneNumber.trim() || !/^\d{4,6}$/.test(pin.trim())) return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (authMethod === "email") {
        if (mode === "signin") {
          await signInEmail(email.trim(), password);
        } else {
          await signUpEmail(email.trim(), password);
        }
        setPassword("");
      } else {
        if (mode === "signin") {
          await signInPhonePin(phoneNumber.trim(), pin.trim());
        } else {
          await signUpPhonePin(phoneNumber.trim(), pin.trim());
        }
        setPin("");
      }
      onClose();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email address above first.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await resetPasswordEmail(trimmed);
      setInfo(`Password reset email sent to ${trimmed}. Check your inbox.`);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account"
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-zinc-900 p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="h-5 w-5 text-emerald-600" />
            ) : (
              <CloudOff className="h-5 w-5 text-zinc-400" />
            )}
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {user ? "Cloud Sync Active" : "Account & Cloud Sync"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!isFirebaseConfigured ? (
          <p className="text-sm text-zinc-500">
            Firebase is not configured in environment variables. The app is
            running in local-only mode.
          </p>
        ) : user ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5">
              <p className="text-xs text-zinc-500">Signed in as</p>
              <p className="truncate text-sm font-semibold text-zinc-900 mt-0.5">
                {user.email || user.phoneNumber || "Phone account"}
              </p>
              <p className="text-xs text-emerald-700 mt-1">
                Likes, playlists, and downloads manifest sync automatically.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await signOutUser();
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-200 bg-white py-2.5 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-50"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <p className="text-xs text-zinc-500">
              Sign in with email or phone + PIN to sync your likes, playlists,
              and downloads manifest across devices.
            </p>

            <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1 w-full">
              <button
                type="button"
                onClick={() => {
                  setAuthMethod("email");
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  authMethod === "email"
                    ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500"
                }`}
              >
                Email
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMethod("phone");
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  authMethod === "phone"
                    ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500"
                }`}
              >
                Phone + PIN
              </button>
            </div>

            <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1 w-full">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  mode === "signin"
                    ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setInfo(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  mode === "signup"
                    ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500"
                }`}
              >
                Create account
              </button>
            </div>

            {authMethod === "email" ? (
              <>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
                />

                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete={
                    mode === "signin" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 6 characters)"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
                />

                {mode === "signin" && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleForgotPassword}
                      className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <input
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="Phone with country code (e.g. +919876543210)"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
                />

                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4,6}"
                  required
                  minLength={4}
                  maxLength={6}
                  autoComplete="off"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="4–6 digit PIN"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 outline-none focus:border-zinc-400 focus:bg-white dark:focus:bg-zinc-900"
                />
              </>
            )}

            {error && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            {info && (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                {info}
              </p>
            )}

            <button
              type="submit"
              disabled={
                busy ||
                (authMethod === "email"
                  ? !email.trim() || password.length < 6
                  : !phoneNumber.trim() || !/^\d{4,6}$/.test(pin.trim()))
              }
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-zinc-900 dark:bg-zinc-100 py-2.5 text-sm font-semibold text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>
        )}

        {/* Theme Setting */}
        <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              Appearance
            </p>
            <p className="text-[11px] text-zinc-400">
              Theme preference
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1">
            {(["system", "light", "dark"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onChangeThemeMode(m)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                  themeMode === m
                    ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Audio Quality */}
        <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              Saavn Audio Quality
            </p>
            <p className="text-[11px] text-zinc-400">
              160kbps starts faster on mobile
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1">
            {(["160kbps", "320kbps"] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChangeSaavnQuality(q)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  saavnQuality === q
                    ? "bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {q === "160kbps" ? "160k" : "320k"}
              </button>
            ))}
          </div>
        </div>

        {/* Offline Library & Bulk Download */}
        <div className="mt-4 pt-4 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Offline Library
              </p>
              <p className="text-[11px] text-zinc-400">
                {offlineCount} {offlineCount === 1 ? "track" : "tracks"} ·{" "}
                {formatBytes(offlineBytes)} used
              </p>
            </div>
            {bulkProgress ? (
              <button
                type="button"
                onClick={onCancelBulkDownload}
                className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100"
              >
                Cancel
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={onDownloadAllLibrary}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-white dark:text-zinc-900 transition hover:bg-zinc-800 dark:hover:bg-zinc-200"
              >
                <Download className="h-3.5 w-3.5" />
                Download all
              </button>
            )}
          </div>
          {bulkProgress && (
            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              Downloading {bulkProgress.completed + bulkProgress.failed}/
              {bulkProgress.total}
              {bulkProgress.currentTrack
                ? ` — ${bulkProgress.currentTrack.title}`
                : ""}
            </p>
          )}
        </div>

        {/* Export / Import Library */}
        <div className="mt-4 pt-4 border-t border-zinc-100 space-y-2">
          <p className="text-xs font-semibold text-zinc-800">Library Backup</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onExportLibrary();
                  setInfo("Exported pulse-library.json");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Export failed");
                } finally {
                  setBusy(false);
                }
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-100"
            >
              <Upload className="h-3.5 w-3.5" />
              Import JSON
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setBusy(true);
                setError(null);
                setInfo(null);
                try {
                  const summary = await onImportLibrary(file);
                  setInfo(summary);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Import failed");
                } finally {
                  setBusy(false);
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
