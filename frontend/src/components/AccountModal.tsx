"use client";

import type { User } from "firebase/auth";
import { Cloud, CloudOff, Loader2, LogOut, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  isFirebaseConfigured,
  signInEmail,
  signOutUser,
  signUpEmail,
} from "@/lib/firebase";

import type { SaavnQuality } from "@/lib/types";

interface AccountModalProps {
  open: boolean;
  user: User | null;
  saavnQuality: SaavnQuality;
  onChangeSaavnQuality: (q: SaavnQuality) => void;
  onClose: () => void;
}

export function AccountModal({
  open,
  user,
  saavnQuality,
  onChangeSaavnQuality,
  onClose,
}: AccountModalProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    if (!email.trim() || password.length < 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        await signInEmail(email.trim(), password);
      } else {
        await signUpEmail(email.trim(), password);
      }
      setPassword("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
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
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl border border-zinc-200 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="h-5 w-5 text-emerald-600" />
            ) : (
              <CloudOff className="h-5 w-5 text-zinc-400" />
            )}
            <h3 className="text-base font-semibold text-zinc-900">
              {user ? "Cloud Sync Active" : "Account & Cloud Sync"}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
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
                {user.email}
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
              Sign in with email and password to sync your likes, playlists, and
              downloads manifest across devices.
            </p>

            <div className="inline-flex rounded-xl bg-zinc-100 p-1 w-full">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  mode === "signin"
                    ? "bg-white text-zinc-900 shadow-xs"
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
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  mode === "signup"
                    ? "bg-white text-zinc-900 shadow-xs"
                    : "text-zinc-500"
                }`}
              >
                Create account
              </button>
            </div>

            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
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
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none focus:border-zinc-400 focus:bg-white"
            />

            {error && (
              <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy || !email.trim() || password.length < 6}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-zinc-900 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>
        )}

        <div className="mt-4 pt-4 border-t border-zinc-100 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-zinc-800">
              Saavn Audio Quality
            </p>
            <p className="text-[11px] text-zinc-400">
              160kbps starts faster on mobile
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-zinc-100 p-1">
            {(["160kbps", "320kbps"] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChangeSaavnQuality(q)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  saavnQuality === q
                    ? "bg-white text-zinc-900 shadow-xs"
                    : "text-zinc-500"
                }`}
              >
                {q === "160kbps" ? "160k" : "320k"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
