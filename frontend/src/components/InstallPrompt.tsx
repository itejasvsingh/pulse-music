"use client";

import { useEffect, useState } from "react";
import { Download, X, CheckCircle2 } from "lucide-react";
import { trackEvent } from "@/lib/analytics";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function InstallPrompt() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      const wasDismissed = localStorage.getItem("pwa_install_dismissed") === "true";

      if (isStandalone || wasDismissed) {
        // Use a timeout to avoid synchronous state update in effect
        setTimeout(() => setDismissed(true), 0);
        return;
      }
    }

    const handler = (e: BeforeInstallPromptEvent) => {
      e.preventDefault();
      setPrompt(e);
    };

    window.addEventListener("beforeinstallprompt", handler as EventListener);
    return () => window.removeEventListener("beforeinstallprompt", handler as EventListener);
  }, []);

  useEffect(() => {
    const handler = () => {
      setInstalled(true);
      setDismissed(true);
      localStorage.setItem("pwa_install_dismissed", "true");
      trackEvent("pwa_installed", { platform: navigator.platform });
    };
    window.addEventListener("appinstalled", handler);
    return () => window.removeEventListener("appinstalled", handler);
  }, []);

  if (dismissed || !prompt || installed) {
    if (installed) {
      return (
        <div
          className="fixed bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-80 z-50 animate-slide-up"
          role="status"
          aria-live="polite"
        >
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/30">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                Pulse installed!
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                You can now open Pulse from your home screen
              </p>
            </div>
            <button
              onClick={() => setInstalled(false)}
              className="p-1.5 rounded-lg text-emerald-500 hover:bg-emerald-100 dark:hover:bg-emerald-900/30"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      );
    }
    return null;
  }

  const handleInstall = async () => {
    if (!prompt) return;
    setInstalling(true);
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      trackEvent("pwa_install_prompt", { outcome, platform: navigator.platform });
      if (outcome === "accepted") {
        setDismissed(true);
        localStorage.setItem("pwa_install_dismissed", "true");
      }
    } catch (err) {
      console.error("PWA install failed:", err);
    } finally {
      setInstalling(false);
      setPrompt(null);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    localStorage.setItem("pwa_install_dismissed", "true");
    trackEvent("pwa_install_dismissed", { platform: navigator.platform });
  };

  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent);

  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-80 z-50 animate-slide-up">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl p-4 flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-cyan-100 dark:bg-cyan-950/30 flex-shrink-0">
            <Download className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">
              Install Pulse
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
              {isIos
                ? "Tap Share -> Add to Home Screen for offline playback & native feel"
                : "Add to home screen for offline playback, background sync & native feel"}
            </p>
          </div>
          <button
            onClick={handleDismiss}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 flex-shrink-0"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2">
          <button
            onClick={handleInstall}
            disabled={installing}
            className="flex-1 pulse-accent-btn flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50"
          >
            {installing && <Download className="h-4 w-4 animate-spin" />}
            {!installing && <Download className="h-4 w-4" />}
            {installing ? "Installing..." : isIos ? "Show Me How" : "Install"}
          </button>
          <button
            onClick={handleDismiss}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <X className="h-3.5 w-3.5" />
            Not Now
          </button>
        </div>

        {isIos && (
          <details className="border-t border-zinc-200 dark:border-zinc-800 pt-3 mt-1">
            <summary className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 cursor-pointer">
              <Download className="h-3.5 w-3.5" />
              How to install on iOS
            </summary>
            <div className="mt-2 space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
              <p className="flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 text-[10px] font-bold">1</span>
                Tap the <strong>Share</strong> button (square with arrow up)
              </p>
              <p className="flex items-center gap-1.5 ml-6">
                <span className="w-5 h-5 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 text-[10px] font-bold">2</span>
                Scroll down and tap <strong>Add to Home Screen</strong>
              </p>
              <p className="flex items-center gap-1.5 ml-6">
                <span className="w-5 h-5 rounded-full bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-600 dark:text-zinc-300 text-[10px] font-bold">3</span>
                Tap <strong>Add</strong> in the top right
              </p>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
