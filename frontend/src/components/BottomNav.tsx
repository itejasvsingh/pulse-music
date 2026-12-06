"use client";

import { motion } from "framer-motion";
import { Compass, Download, Heart, ListMusic, Search } from "lucide-react";
import { PULSE_SNAPPY_SPRING } from "@/lib/motion";

export type TabId = "discover" | "downloads" | "likes" | "playlists";

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onSearchClick?: () => void;
}

const TABS = [
  { id: "discover", label: "Home", Icon: Compass },
  { id: "downloads", label: "Offline", Icon: Download },
  { id: "likes", label: "Likes", Icon: Heart },
  { id: "playlists", label: "Library", Icon: ListMusic },
] as const;

export function BottomNav({
  activeTab,
  onSelectTab,
  onSearchClick,
}: BottomNavProps) {
  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-[max(0.6rem,env(safe-area-inset-bottom))] px-3">
      <div className="mx-auto max-w-2xl">
        <div className="pointer-events-auto pulse-liquid-glass flex items-center rounded-full p-1">
          <div className="grid flex-1 grid-cols-4">
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-[10px] font-medium transition active:scale-95 ${
                    active
                      ? "text-zinc-950 dark:text-white font-semibold"
                      : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="pulse-nav-indicator"
                      transition={PULSE_SNAPPY_SPRING}
                      className="absolute inset-0 -z-10 rounded-full bg-zinc-900/8 dark:bg-white/14"
                    />
                  )}
                  <Icon
                    className={`h-[19px] w-[19px] ${
                      active
                        ? "stroke-[2.25] text-rose-500 dark:text-rose-400"
                        : "stroke-[1.75]"
                    }`}
                  />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {onSearchClick && (
            <button
              type="button"
              onClick={onSearchClick}
              aria-label="Search music"
              className="ml-1 flex h-11 w-14 shrink-0 items-center justify-center rounded-full bg-zinc-900/8 dark:bg-white/14 text-rose-500 dark:text-rose-400 transition hover:bg-zinc-900/12 dark:hover:bg-white/20 active:scale-95"
            >
              <Search className="h-5 w-5 stroke-[2.25]" />
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}
