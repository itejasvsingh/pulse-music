"use client";

import { motion } from "framer-motion";
import { Compass, Download, Heart, ListMusic } from "lucide-react";
import { PULSE_SNAPPY_SPRING } from "@/lib/motion";

export type TabId = "discover" | "downloads" | "likes" | "playlists";

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const TABS = [
  { id: "discover", label: "Discover", Icon: Compass },
  { id: "downloads", label: "Downloads", Icon: Download },
  { id: "likes", label: "Likes", Icon: Heart },
  { id: "playlists", label: "Playlists", Icon: ListMusic },
] as const;

export function BottomNav({ activeTab, onSelectTab }: BottomNavProps) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200/80 dark:border-zinc-800/80 bg-[var(--surface-elevated)] backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto grid h-16 max-w-2xl grid-cols-4">
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition active:scale-95 ${
                active
                  ? "text-[var(--accent-primary)] font-semibold"
                  : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="pulse-nav-indicator"
                  transition={PULSE_SNAPPY_SPRING}
                  className="absolute top-0 h-0.5 w-8 rounded-full"
                  style={{ background: "var(--accent-gradient)" }}
                />
              )}
              <Icon
                className={`h-5 w-5 ${active ? "stroke-[2.25]" : "stroke-[1.75]"}`}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
