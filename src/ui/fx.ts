import type { Coord } from '../core/types';

/**
 * Short board animations (SPEC §2.3): a bubble running along a path that was
 * just connected, and an unfinished path retracing its steps back to its letter
 * or to the cell it was cut back to.
 */
export interface Fx {
  kind: 'bubble' | 'retract';
  pair: number;
  /** Cells in drawing order (start letter first). */
  path: Coord[];
  /** Index in path where a retracting path stops (0 = its start letter). */
  to: number;
  /** performance.now() at the start. */
  start: number;
  duration: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function createFx(kind: Fx['kind'], pair: number, path: Coord[], now: number, to = 0): Fx {
  const steps = path.length - 1 - to;
  const duration = kind === 'bubble' ? clamp(steps * 50, 300, 750) : clamp(steps * 35, 150, 450);
  return { kind, pair, path: path.slice(), to, start: now, duration };
}

/** Position along the path in cells, 0 = start letter. Bubbles run forwards, retracting paths backwards. */
export function fxPosition(fx: Fx, now: number): number {
  const t = clamp((now - fx.start) / fx.duration, 0, 1);
  const eased = t * t * (3 - 2 * t);
  const from = fx.kind === 'bubble' ? fx.to : fx.path.length - 1;
  const end = fx.kind === 'bubble' ? fx.path.length - 1 : fx.to;
  return from + (end - from) * eased;
}

export const fxDone = (fx: Fx, now: number) => now - fx.start >= fx.duration;
