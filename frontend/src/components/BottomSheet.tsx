"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { useScrollLock } from "@/hooks/useScrollLock";
import { PULSE_SPRING } from "@/lib/motion";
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
    panelRef.current?.focus();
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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      // Portals pass React events to the component that opened them: a swipeable row, for example
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onPointerDown={stop}
      onTouchStart={stop}
      onTouchMove={stop}
      onTouchEnd={stop}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center"
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={PULSE_SPRING}
        onClick={stop}
        className="max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[2rem] bg-white px-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 text-foreground outline-none dark:bg-zinc-900 sm:rounded-[2rem]"
      >
        {children}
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
      <Icon className="h-[22px] w-[22px] shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {detail && <span className="block text-sm font-normal text-zinc-500 dark:text-zinc-400">{detail}</span>}
      </span>
    </button>
  );
}
