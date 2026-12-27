"use client";

import { Cover } from "@/components/Cover";
import { songTitle } from "@/lib/format";

export interface CoverRowItem {
  key: string;
  title: string;
  subtitle?: string;
  image?: string;
  onSelect: () => void;
}

/** Covers in a row that scrolls sideways. Round ones are for artists. */
export function CoverRow({ items, round = false }: { items: CoverRowItem[]; round?: boolean }) {
  return (
    <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.onSelect}
          className={`shrink-0 transition active:scale-[0.97] ${round ? "w-24 text-center" : "w-36 text-left"}`}
        >
          <span className={`mb-2 block overflow-hidden ${round ? "h-24 rounded-full" : "h-36 rounded-[1.15rem]"}`}>
            <Cover src={item.image} />
          </span>
          <span className="block truncate text-[0.94rem] font-semibold tracking-tight">{songTitle(item.title)}</span>
          {item.subtitle && (
            <span className="block truncate text-sm text-zinc-500 dark:text-zinc-400">{item.subtitle}</span>
          )}
        </button>
      ))}
    </div>
  );
}
