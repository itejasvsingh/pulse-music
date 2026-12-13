"use client";

import type { User } from "firebase/auth";
import {
  Cloud,
  CloudOff,
  Download,
  Loader2,
  LogOut,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  extractPhoneFromSyntheticEmail,
  friendlyAuthError,
  getUserProfile,
  isFirebaseConfigured,
  linkAccountCredentials,
  linkEmailToCurrentUser,
  sendAccountPasswordReset,
  signInPinAccount,
  signOutUser,
  signUpPinAccount,
} from "@/lib/firebase";
import type { BulkDownloadProgress } from "@/lib/bulkDownload";
import { formatBytes } from "@/lib/format";
import type { PlaylistOfflineBreakdownItem } from "@/lib/offline-storage";
import type { SaavnQuality, ThemeMode } from "@/lib/types";

interface AccountModalProps {
  open: boolean;
  user: User | null;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  saavnQuality: SaavnQuality;
  onChangeSaavnQuality: (q: SaavnQuality) => void;
  crossfadeSeconds: number;
  onChangeCrossfadeSeconds: (sec: number) => void;
  gaplessEnabled: boolean;
  onChangeGaplessEnabled: (enabled: boolean) => void;
  offlineCount: number;
  offlineBytes: number;
  bulkProgress: BulkDownloadProgress | null;
  onDownloadAllLibrary: () => void;
  onCancelBulkDownload: () => void;
  onCleanupOrphanedDownloads?: () => Promise<void>;
  playlistOfflineBreakdown?: PlaylistOfflineBreakdownItem[];
  onRemovePlaylistOffline?: (item: PlaylistOfflineBreakdownItem) => Promise<void>;
  onExportLibrary: () => Promise<void>;
  onImportLibrary: (file: File) => Promise<string>;
  onboardingPrompt?: boolean;
  onClose: () => void;
  storageEstimate?: { usage: number; quota: number } | null;
  persistentStorage?: boolean;
}

export function AccountModal({
  open,
  user,
  themeMode,
  onChangeThemeMode,
  saavnQuality,
  onChangeSaavnQuality,
  crossfadeSeconds,
  onChangeCrossfadeSeconds,
  gaplessEnabled,
  onChangeGaplessEnabled,
  offlineCount,
  offlineBytes,
  bulkProgress,
  onDownloadAllLibrary,
  onCancelBulkDownload,
  onCleanupOrphanedDownloads,
  playlistOfflineBreakdown = [],
  onRemovePlaylistOffline,
  onExportLibrary,
  onImportLibrary,
  onboardingPrompt = false,
  onClose,
  storageEstimate,
  persistentStorage,
}: AccountModalProps) {
  const [modalTab, setModalTab] = useState<"account" | "settings">("account");
  const [modeChoice, setMode] = useState<"signin" | "signup" | null>(null);
  const mode = modeChoice ?? (onboardingPrompt ? "signup" : "signin");
  const [signupUsePassword, setSignupUsePassword] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [pin, setPin] = useState("");
  const [securityOpen, setSecurityOpen] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [linkPhone, setLinkPhone] = useState("");
  const [securityType, setSecurityType] = useState<"pin" | "password">("pin");
  const [newPin, setNewPin] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [profileState, setProfileState] = useState<{
    uid: string;
    email?: string | null;
    phoneNumber?: string | null;
  } | null>(null);
  const [attachEmail, setAttachEmail] = useState("");
  const [attachEmailSecret, setAttachEmailSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !user?.uid) return;
    const targetUid = user.uid;
    let cancelled = false;
    getUserProfile(targetUid).then((profile) => {
      if (cancelled || !profile) return;
      setProfileState((prev) => ({
        uid: targetUid,
        email: (prev?.uid === targetUid ? prev.email : null) || profile.email || null,
        phoneNumber:
          (prev?.uid === targetUid ? prev.phoneNumber : null) ||
          profile.phoneNumber ||
          null,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [open, user?.uid]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const syntheticPhone = extractPhoneFromSyntheticEmail(user?.email);
  const activeProfile =
    user?.uid && profileState?.uid === user.uid ? profileState : null;
  const displayEmail =
    activeProfile?.email || (syntheticPhone ? null : user?.email) || null;
  const displayPhone =
    activeProfile?.phoneNumber || user?.phoneNumber || syntheticPhone || null;

  const handleLinkEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !attachEmail.trim() || !attachEmailSecret.trim()) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await linkEmailToCurrentUser(attachEmail, attachEmailSecret);
      setProfileState((prev) => ({
        uid: res.uid,
        email: res.email,
        phoneNumber:
          res.phoneNumber ||
          (prev?.uid === res.uid ? prev.phoneNumber : null) ||
          displayPhone,
      }));
      setAttachEmail("");
      setAttachEmailSecret("");
      setInfo("Email address linked to your account.");
    } catch (err) {
      console.error("[AccountModal] Link email error:", err);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const isSigninValid =
    Boolean(identifier.trim()) &&
    (/^\d{4,6}$/.test(secret.trim()) || secret.length >= 6);
  const isSignupCredentialValid = signupUsePassword
    ? password.length >= 6
    : /^\d{4,6}$/.test(pin.trim());
  const isFormValid =
    mode === "signin"
      ? isSigninValid
      : (Boolean(email.trim()) || Boolean(phoneNumber.trim())) &&
        isSignupCredentialValid;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !isFormValid) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "signin") {
        await signInPinAccount({
          identifier: identifier.trim(),
          secret,
        });
      } else {
        await signUpPinAccount({
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
          ...(signupUsePassword ? { password } : { pin: pin.trim() }),
        });
      }
      setSecret("");
      setPassword("");
      setPin("");
      onClose();
    } catch (err) {
      console.error("[AccountModal] Auth error:", err);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (targetEmail?: string) => {
    const trimmed = (targetEmail ?? identifier).trim();
    if (!trimmed || !trimmed.includes("@")) {
      setError("Enter a valid email address first.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await sendAccountPasswordReset(trimmed);
      setInfo(
        `Reset email sent to ${trimmed}. Check your inbox — note that Firebase email resets set a password (6+ characters), whereas 4–6 digit PINs can be updated directly in Account settings.`
      );
    } catch (err) {
      console.error("[AccountModal] Auth error:", err);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateAccountSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const nextEmail = linkEmail.trim();
    const nextPhone = linkPhone.trim();
    const nextPinVal = securityType === "pin" ? newPin.trim() : "";
    const nextPasswordVal = securityType === "password" ? newPassword : "";

    if (!nextEmail && !nextPhone && !nextPinVal && !nextPasswordVal) return;

    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const updated = await linkAccountCredentials({
        ...(nextEmail ? { email: nextEmail } : {}),
        ...(nextPhone ? { phoneNumber: nextPhone } : {}),
        ...(nextPinVal ? { pin: nextPinVal } : {}),
        ...(nextPasswordVal ? { password: nextPasswordVal } : {}),
      });
      setProfileState((prev) => ({
        uid: updated.uid,
        email: updated.email ?? (prev?.uid === updated.uid ? prev.email : null),
        phoneNumber:
          updated.phoneNumber ??
          (prev?.uid === updated.uid ? prev.phoneNumber : null),
      }));
      setLinkEmail("");
      setLinkPhone("");
      setNewPin("");
      setNewPassword("");
      setInfo("Account details updated.");
    } catch (err) {
      console.error("[AccountModal] Auth error:", err);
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
        className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-zinc-900 p-5 shadow-2xl border border-zinc-200 dark:border-zinc-800 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            {user ? (
              <Cloud className="h-5 w-5 text-emerald-600" />
            ) : (
              <CloudOff className="h-5 w-5 text-zinc-400" />
            )}
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {user ? "Account & Settings" : "Account & Settings"}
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

        <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1 w-full mb-4">
          <button
            type="button"
            onClick={() => setModalTab("account")}
            className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              modalTab === "account"
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                : "text-zinc-500"
            }`}
          >
            Account
          </button>
          <button
            type="button"
            onClick={() => setModalTab("settings")}
            className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              modalTab === "settings"
                ? "bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs"
                : "text-zinc-500"
            }`}
          >
            Settings
          </button>
        </div>

        {modalTab === "account" && (
          !isFirebaseConfigured ? (
          <p className="text-sm text-zinc-500">
            Firebase is not configured in environment variables. The app is
            running in local-only mode.
          </p>
        ) : user ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 p-3.5 space-y-1">
              <p className="text-xs text-zinc-500">Signed in as</p>
              <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {displayEmail || displayPhone || "Pulse account"}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-zinc-500 pt-0.5">
                <span>Email: {displayEmail || "Not linked"}</span>
                <span>Mobile: {displayPhone || "Not linked"}</span>
              </div>
              <p className="text-xs text-emerald-700 dark:text-emerald-400 pt-0.5">
                Likes, playlists, and downloads manifest sync automatically.
              </p>
            </div>

            {!displayEmail && (
              <form
                onSubmit={handleLinkEmail}
                className="rounded-2xl border border-cyan-200/80 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-cyan-950/20 p-3.5 space-y-2.5"
              >
                <div>
                  <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Link Email Address
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Attach an email to this mobile account so both stay under one library.
                  </p>
                </div>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={attachEmail}
                  onChange={(e) => setAttachEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-base sm:text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-cyan-500/60"
                />
                <input
                  type="password"
                  required
                  minLength={4}
                  autoComplete="new-password"
                  value={attachEmailSecret}
                  onChange={(e) => setAttachEmailSecret(e.target.value)}
                  placeholder="Your PIN (4–6 digits) or password"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-base sm:text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-cyan-500/60"
                />
                {error && (
                  <p className="rounded-xl bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </p>
                )}
                {info && (
                  <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                    {info}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={
                    busy || !attachEmail.trim() || attachEmailSecret.trim().length < 4
                  }
                  className="pulse-accent-btn flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold transition disabled:opacity-40"
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Link Email
                </button>
                {onboardingPrompt && (
              <button
                type="button"
                onClick={onClose}
                className="w-full py-1.5 text-center text-xs font-medium text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                Continue without account
              </button>
            )}
          </form>
            )}

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setSecurityOpen((prev) => !prev)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100/70 dark:hover:bg-zinc-800"
              >
                <span>Link email / mobile or change PIN</span>
                <span className="text-[11px] font-medium text-[var(--accent-primary)]">
                  {securityOpen ? "Hide" : "Edit"}
                </span>
              </button>

              {securityOpen && (
                <form
                  onSubmit={handleUpdateAccountSecurity}
                  className="border-t border-zinc-200 dark:border-zinc-700 p-3.5 space-y-2.5 bg-white dark:bg-zinc-900"
                >
                  {!displayEmail && (
                    <input
                      type="email"
                      autoComplete="email"
                      value={linkEmail}
                      onChange={(e) => setLinkEmail(e.target.value)}
                      placeholder="Link email address"
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-base sm:text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-cyan-500/60"
                    />
                  )}

                  {!displayPhone && (
                    <input
                      type="tel"
                      autoComplete="tel"
                      value={linkPhone}
                      onChange={(e) => setLinkPhone(e.target.value)}
                      placeholder="Link mobile (e.g. +919876543210)"
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-base sm:text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-cyan-500/60"
                    />
                  )}

                  {securityType === "pin" ? (
                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{4,6}"
                      maxLength={6}
                      autoComplete="off"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="New 4–6 digit PIN (optional)"
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-base sm:text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-cyan-500/60"
                    />
                  ) : (
                    <input
                      type="password"
                      minLength={6}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password (min 6 chars, optional)"
                      className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3 py-2 text-base sm:text-xs text-zinc-900 dark:text-zinc-100 outline-none focus:border-cyan-500/60"
                    />
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setSecurityType((prev) =>
                          prev === "pin" ? "password" : "pin"
                        )
                      }
                      className="text-[11px] font-medium text-zinc-500 hover:text-[var(--accent-primary)]"
                    >
                      {securityType === "pin"
                        ? "Set/change password instead"
                        : "Set/change 4–6 digit PIN instead"}
                    </button>
                  </div>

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
                      (!linkEmail.trim() &&
                        !linkPhone.trim() &&
                        (securityType === "pin"
                          ? !/^\d{4,6}$/.test(newPin.trim())
                          : newPassword.length < 6))
                    }
                    className="pulse-accent-btn flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-semibold transition disabled:opacity-40"
                  >
                    {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Save changes
                  </button>
                  {displayEmail && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleForgotPassword(displayEmail)}
                      className="w-full text-center text-[11px] font-medium text-zinc-500 hover:text-[var(--accent-primary)] pt-1"
                    >
                      Send password / PIN reset email to {displayEmail}
                    </button>
                  )}
                  {onboardingPrompt && (
              <button
                type="button"
                onClick={onClose}
                className="w-full py-1.5 text-center text-xs font-medium text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                Continue without account
              </button>
            )}
          </form>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await signOutUser();
                  setProfileState(null);
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-2.5 text-sm font-semibold text-zinc-800 dark:text-zinc-200 transition hover:bg-zinc-50 dark:hover:bg-zinc-800"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {onboardingPrompt && (
              <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-2.5 text-xs text-cyan-900 dark:text-cyan-100">
                <p className="font-semibold">Sync all your music across devices</p>
                <p className="mt-0.5 text-[11px] opacity-85">
                  Create an account first to save your likes, playlists, pins, and listening stats to the cloud.
                </p>
              </div>
            )}
            <p className="text-xs text-zinc-500">
              {mode === "signin"
                ? "Sign in with your email or mobile number and your PIN or password."
                : "Create an account with email, mobile, or both — a 4–6 digit PIN is all you need."}
            </p>

            {mode === "signin" ? (
              <>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Email or mobile (e.g. +919876543210)"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
                />
                <div className="relative">
                  <input
                    type={showSecret ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    placeholder="PIN (4–6 digits) or password"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 pr-14 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    {showSecret ? "Hide" : "Show"}
                  </button>
                </div>
                {identifier.includes("@") && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleForgotPassword()}
                      className="text-xs font-medium text-zinc-500 hover:text-[var(--accent-primary)]"
                    >
                      Forgot PIN or password?
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address (optional if mobile entered)"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
                />
                <input
                  type="tel"
                  autoComplete="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="Mobile (e.g. +919876543210)"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
                />
                {!signupUsePassword ? (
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
                    placeholder="Choose a 4–6 digit PIN"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
                  />
                ) : (
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a password (min 6 characters)"
                    className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 px-3.5 py-2.5 text-base sm:text-sm text-zinc-900 dark:text-zinc-100 outline-none transition focus:border-cyan-500/60 focus:ring-2 focus:ring-cyan-500/15 focus:bg-white dark:focus:bg-zinc-900"
                  />
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setSignupUsePassword((prev) => !prev);
                      setError(null);
                    }}
                    className="text-xs font-medium text-zinc-500 hover:text-[var(--accent-primary)]"
                  >
                    {signupUsePassword
                      ? "Use a 4–6 digit PIN instead"
                      : "Prefer a password instead?"}
                  </button>
                </div>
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
              disabled={busy || !isFormValid}
              className="pulse-accent-btn flex w-full items-center justify-center gap-2 rounded-2xl py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-40"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "signin" ? "Sign in" : "Create account"}
            </button>

            <p className="text-center text-xs text-zinc-500 pt-1">
              {mode === "signin" ? "New to Pulse? " : "Already have an account? "}
              <button
                type="button"
                onClick={() => {
                  setMode((prev) => (prev === "signin" ? "signup" : "signin"));
                  setError(null);
                  setInfo(null);
                }}
                className="font-semibold text-[var(--accent-primary)] hover:underline"
              >
                {mode === "signin" ? "Create account" : "Sign in"}
              </button>
            </p>
            {onboardingPrompt && (
              <button
                type="button"
                onClick={onClose}
                className="w-full py-1.5 text-center text-xs font-medium text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
              >
                Continue without account
              </button>
            )}
          </form>
        )
        )}

        {modalTab === "settings" && (
          <div className="space-y-4">
            {/* Theme Setting */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5">
              <div>
                <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Appearance
                </p>
                <p className="text-[11px] text-zinc-400">
                  Theme preference
                </p>
              </div>
              <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800 p-1">
                {(["system", "light", "dark"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChangeThemeMode(m)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                      themeMode === m
                        ? "pulse-accent-btn shadow-xs"
                        : "text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Audio Quality */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5">
              <div>
                <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Saavn Audio Quality
                </p>
                <p className="text-[11px] text-zinc-400">
                  160kbps starts faster on mobile
                </p>
              </div>
              <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800 p-1">
                {(["160kbps", "320kbps"] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onChangeSaavnQuality(q)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      saavnQuality === q
                        ? "pulse-accent-btn shadow-xs"
                        : "text-zinc-500 dark:text-zinc-400"
                    }`}
                  >
                    {q === "160kbps" ? "160k" : "320k"}
                  </button>
                ))}
              </div>
            </div>

            {/* Gapless & Crossfade */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Gapless Playback
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Preload next track for zero silence between songs
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={gaplessEnabled}
                  onClick={() => onChangeGaplessEnabled(!gaplessEnabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                    gaplessEnabled
                      ? "bg-cyan-500"
                      : "bg-zinc-300 dark:bg-zinc-700"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                      gaplessEnabled ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-1.5 border-t border-zinc-200/70 dark:border-zinc-800 pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Crossfade
                  </span>
                  <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 tabular-nums">
                    {crossfadeSeconds === 0 ? "Off" : `${crossfadeSeconds}s`}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Crossfade duration in seconds"
                  min={0}
                  max={12}
                  step={1}
                  value={crossfadeSeconds}
                  onChange={(e) => onChangeCrossfadeSeconds(Number(e.target.value))}
                  className="pulse-slider w-full"
                />
                <p className="text-[10px] text-zinc-400">
                  Smoothly blends between tracks (disabled when Repeat One is active)
                </p>
              </div>
            </div>

            {/* Offline Library & Bulk Download */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Offline Library
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {offlineCount} {offlineCount === 1 ? "track" : "tracks"} ·{" "}
                    {formatBytes(offlineBytes)} used
                  </p>
                  {storageEstimate && storageEstimate.quota > 0 && (
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {formatBytes(storageEstimate.usage)} / {formatBytes(storageEstimate.quota)} quota
                      ({(storageEstimate.usage / storageEstimate.quota * 100).toFixed(1)}%)
                    </p>
                  )}
                  {persistentStorage && (
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                      Persistent storage enabled ✓
                    </p>
                  )}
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
                    className="pulse-accent-btn inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition active:scale-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download all
                  </button>
                )}
              </div>
              {onCleanupOrphanedDownloads && offlineCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onCleanupOrphanedDownloads()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 transition hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5 text-zinc-500" />
                  Clean up unused offline tracks
                </button>
              )}
              {playlistOfflineBreakdown.length > 0 && (
                <div className="space-y-1.5 border-t border-zinc-200/70 dark:border-zinc-800 pt-2">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Storage by playlist
                  </p>
                  <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                    {playlistOfflineBreakdown.map((item) => (
                      <div
                        key={item.playlistId}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white/70 dark:bg-zinc-900/60 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-zinc-800 dark:text-zinc-200">
                            {item.name}
                          </p>
                          <p className="text-[10px] text-zinc-400">
                            {item.trackCount} {item.trackCount === 1 ? "track" : "tracks"} ·{" "}
                            {formatBytes(item.bytes)}
                          </p>
                        </div>
                        {onRemovePlaylistOffline && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onRemovePlaylistOffline(item)}
                            className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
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
            <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Library Backup
              </p>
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
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export JSON
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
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
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
