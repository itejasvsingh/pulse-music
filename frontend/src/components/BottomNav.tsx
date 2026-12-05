"use client";

import { Compass, Download, Heart, ListMusic } from "lucide-react";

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
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto grid h-16 max-w-2xl grid-cols-4">
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                active
                  ? "text-zinc-950 dark:text-white"
                  : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              }`}
            >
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
