"use client";

import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useRef, type ReactNode } from "react";

interface VirtualizedTrackListProps<T> {
  items: T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  threshold?: number;
  estimateSize?: number;
}

export function VirtualizedTrackList<T>({
  items,
  getKey,
  renderItem,
  threshold = 35,
  estimateSize = 68,
}: VirtualizedTrackListProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const shouldVirtualize = items.length > threshold;

  const virtualizer = useWindowVirtualizer({
    count: shouldVirtualize ? items.length : 0,
    estimateSize: () => estimateSize,
    overscan: 6,
  });

  if (!shouldVirtualize) {
    return (
      <div className="space-y-1">
        {items.map((item, idx) => (
          <div
            key={getKey(item, idx)}
            className={`relative focus-within:z-30 [&:has([data-menu-open='true'])]:z-40 ${
              idx >= 10 ? "pulse-row-offscreen" : ""
            }`}
          >
            {renderItem(item, idx)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      ref={listRef}
      style={{
        height: `${virtualizer.getTotalSize()}px`,
        width: "100%",
        position: "relative",
      }}
    >
      {virtualizer.getVirtualItems().map((virtualRow) => {
        const item = items[virtualRow.index];
        return (
          <div
            key={getKey(item, virtualRow.index)}
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            className={`focus-within:z-30 [&:has([data-menu-open='true'])]:z-40 ${
              virtualRow.index >= 10 ? "pulse-row-offscreen" : ""
            }`}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            {renderItem(item, virtualRow.index)}
          </div>
        );
      })}
    </div>
  );
}
