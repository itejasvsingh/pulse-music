"use client";

import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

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
  const [scrollMargin, setScrollMargin] = useState(0);
  const shouldVirtualize = items.length > threshold;

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !shouldVirtualize) return;
    const measure = () => {
      const next = el.offsetTop;
      setScrollMargin((prev) => (prev === next ? prev : next));
    };
    measure();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    if (ro && el.parentElement) {
      ro.observe(el.parentElement);
    }
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [shouldVirtualize, items.length]);

  const virtualizer = useWindowVirtualizer({
    count: shouldVirtualize ? items.length : 0,
    estimateSize: () => estimateSize,
    overscan: 6,
    scrollMargin,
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
              transform: `translateY(${virtualRow.start - scrollMargin}px)`,
            }}
          >
            {renderItem(item, virtualRow.index)}
          </div>
        );
      })}
    </div>
  );
}
