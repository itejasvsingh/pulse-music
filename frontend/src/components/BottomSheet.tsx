"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode, type SyntheticEvent, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { useScrollLock } from "@/hooks/useScrollLock";
import { SHEET_MOTION } from "@/lib/motion";
import { registerSheet } from "@/lib/sheet-stack";

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  /** Read out by screen readers. */
  label: string;
  children: ReactNode;
}

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** A panel from the bottom of the screen. Back, Escape and a tap outside close it. */
export function BottomSheet(props: BottomSheetProps) {
  if (typeof document === "undefined") return null;
  // In <body>, because "fixed" would otherwise be relative to a swiped or animated parent
  return createPortal(
    <AnimatePresence>{props.open && <Panel {...props} />}</AnimatePresence>,
    document.body
  );
}

function Panel({ onClose, label, children }: BottomSheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useScrollLock(true);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // The panel is still below the screen: don't scroll to it
    panelRef.current?.focus({ preventScroll: true });
    const unregister = registerSheet({ close: () => closeRef.current() });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      closeRef.current();
    };
    // Capture, so a player or dialog underneath doesn't close as well
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      unregister();
      window.removeEventListener("keydown", onKeyDown, true);
      opener?.focus?.({ preventScroll: true });
    };
  }, []);

  // Pull the sheet down to close it. A list that scrolls only follows the finger from the handle.
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef({ y: 0, dy: 0, at: 0, active: false });
  const follow = (dy: number, animate: boolean) => {
    const surface = surfaceRef.current;
    if (!surface) return;
    surface.style.transition = animate ? "transform 200ms cubic-bezier(0.32, 0.72, 0, 1)" : "none";
    surface.style.transform = dy > 0 ? `translate3d(0, ${dy}px, 0)` : "";
  };
  const endDrag = (event: TouchEvent, close: boolean) => {
    event.stopPropagation();
    const { active, dy, at } = drag.current;
    drag.current.active = false;
    if (!active || dy <= 0) return;
    const quick = dy > 24 && dy / Math.max(1, event.timeStamp - at) > 0.5;
    if (close && (dy > 90 || quick)) onClose();
    else follow(0, true);
  };

  return (
    // Portals pass React events to the component that opened them: a swipeable row, for example
    <motion.div
      exit={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onPointerDown={stop}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
    >
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="absolute inset-0 bg-black/50"
      />
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        {...SHEET_MOTION}
        onClick={stop}
        className="relative w-full max-w-lg text-foreground outline-none"
      >
        <div
          ref={surfaceRef}
          onTouchStart={(e) => {
            e.stopPropagation();
            const surface = e.currentTarget;
            const onHandle = e.touches[0].clientY - surface.getBoundingClientRect().top < 40;
            const fixed = surface.scrollHeight <= surface.clientHeight + 1;
            const onSlider = (e.target as Element).closest("input");
            drag.current = { y: e.touches[0].clientY, dy: 0, at: e.timeStamp, active: (onHandle || fixed) && !onSlider };
          }}
          onTouchMove={(e) => {
            e.stopPropagation();
            if (!drag.current.active) return;
            drag.current.dy = e.touches[0].clientY - drag.current.y;
            follow(drag.current.dy, false);
          }}
          onTouchEnd={(e) => endDrag(e, true)}
          onTouchCancel={(e) => endDrag(e, false)}
          className="max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[2rem] bg-white px-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 dark:bg-zinc-900 sm:rounded-[2rem]"
        >
          <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-9 rounded-full bg-zinc-300 dark:bg-zinc-700 sm:hidden" />
          {children}
        </div>
      </motion.div>
    </motion.div>
  );
}

interface SheetItemProps {
  icon: LucideIcon;
  label: string;
  detail?: string;
  danger?: boolean;
  onSelect: () => void;
}

export function SheetItem({ icon: Icon, label, detail, danger = false, onSelect }: SheetItemProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex min-h-[3.25rem] w-full items-center gap-4 rounded-2xl px-4 py-2 text-left text-base font-medium hover:bg-zinc-100 active:bg-zinc-100 dark:hover:bg-zinc-800 dark:active:bg-zinc-800 ${
        danger ? "text-rose-600 dark:text-rose-400" : ""
      }`}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {detail && <span className="block text-sm font-normal text-zinc-500 dark:text-zinc-400">{detail}</span>}
      </span>
    </button>
  );
}
