import type { Size } from '../core/types';

/**
 * Points for a solve (SPEC §2.12). Pure, so it can be unit-tested and tuned.
 *
 *   speed   = base × max(0, 1 − time / (2 × par))   // full bonus at 0:00, half at par, none at 2 × par
 *   total   = (base + speed) × (perfect ? PERFECT_MULTIPLIER : 1) × (hinted ? HINT_MULTIPLIER : 1)
 */
export const SCORING: Record<Size, { base: number; parMs: number }> = {
  7: { base: 100, parMs: 60_000 },
  9: { base: 200, parMs: 120_000 },
  11: { base: 300, parMs: 240_000 },
};
export const PERFECT_MULTIPLIER = 1.5;
/** Applied once per puzzle, however many hints were used. */
export const HINT_MULTIPLIER = 0.5;

export interface Score {
  base: number;
  speed: number;
  perfectBonus: number;
  /** Points lost for using hints. */
  hintPenalty: number;
  total: number;
}

/** The ideal number of moves: one stroke per pair. */
export const idealMoves = (pairs: number) => pairs;

export const isPerfect = (moves: number | undefined, pairs: number) =>
  moves !== undefined && moves === idealMoves(pairs);

export function scoreFor(size: Size, timeMs: number, perfect: boolean, hinted = false): Score {
  const { base, parMs } = SCORING[size];
  const speed = Math.round(base * Math.max(0, 1 - Math.max(0, timeMs) / (2 * parMs)));
  const perfectBonus = perfect ? Math.round((base + speed) * (PERFECT_MULTIPLIER - 1)) : 0;
  const full = base + speed + perfectBonus;
  const total = hinted ? Math.round(full * HINT_MULTIPLIER) : full;
  return { base, speed, perfectBonus, hintPenalty: full - total, total };
}
