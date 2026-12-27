/**
 * Sliding panels. As a transform string the browser animates them by itself, so they stay smooth
 * while the page is busy, and without a bounce no gap shows under them.
 */
export const SHEET_MOTION = {
  initial: { transform: "translateY(100%)" },
  animate: { transform: "translateY(0%)" },
  exit: { transform: "translateY(100%)", transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } },
  transition: { duration: 0.3, ease: [0.32, 0.72, 0, 1] },
} as const;

export const PULSE_SPRING = {
  type: "spring",
  stiffness: 380,
  damping: 32,
  mass: 0.9,
} as const;

export const PULSE_SNAPPY_SPRING = {
  type: "spring",
  stiffness: 500,
  damping: 34,
  mass: 0.75,
} as const;

export const PULSE_GENTLE_SPRING = {
  type: "spring",
  stiffness: 260,
  damping: 28,
} as const;

export const PULSE_TAP = {
  scale: 0.96,
} as const;

export const PULSE_PRESS_CLASS =
  "transition-transform duration-150 active:scale-[0.96]";
