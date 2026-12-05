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
