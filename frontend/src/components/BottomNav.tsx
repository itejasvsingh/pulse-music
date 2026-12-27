"use client";

import { DOCK_CARD } from "@/components/BottomBar";
import { House, Library, Search } from "lucide-react";

/** Likes and downloads are pages of Library, opened from there. */
export type TabId = "discover" | "search" | "playlists" | "likes" | "downloads";

interface BottomNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const TABS = [
  { id: "discover", label: "Home", Icon: House, tabs: ["discover"] },
  { id: "search", label: "Search", Icon: Search, tabs: ["search"] },
  { id: "playlists", label: "Library", Icon: Library, tabs: ["playlists", "likes", "downloads"] },
] as const;

export function BottomNav({ activeTab, onSelectTab }: BottomNavProps) {
  return (
    <nav aria-label="Main" className={`grid grid-cols-3 rounded-[2rem] px-3 pb-1.5 pt-1 ${DOCK_CARD}`}>
      {TABS.map(({ id, label, Icon, tabs }) => {
        const active = (tabs as readonly TabId[]).includes(activeTab);
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            aria-current={active ? "page" : undefined}
            className={`flex h-[3.4rem] flex-col items-center justify-center gap-1 rounded-3xl text-xs transition active:scale-95 ${
              active ? "font-semibold text-foreground" : "font-medium text-zinc-500 dark:text-zinc-400"
            }`}
          >
            <Icon className={`h-6 w-6 ${active ? "stroke-[2.4]" : "stroke-[1.9]"}`} />
            {label}
          </button>
        );
      })}
    </nav>
  );
}
