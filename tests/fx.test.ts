import { describe, expect, it } from 'vitest';
import { createFx, fxDone, fxPosition } from '../src/ui/fx';

describe('board animations', () => {
  const path = [0, 1, 2, 3, 4];

  it('the bubble runs from the start letter to the end', () => {
    const fx = createFx('bubble', 0, path, 1000);
    expect(fxPosition(fx, 1000)).toBe(0);
    expect(fxPosition(fx, 1000 + fx.duration / 2)).toBeCloseTo(2);
    expect(fxPosition(fx, 1000 + fx.duration)).toBe(4);
  });

  it('a retracting path runs back to its start letter, then ends', () => {
    const fx = createFx('retract', 0, path, 1000);
    expect(fxPosition(fx, 1000)).toBe(4);
    expect(fxPosition(fx, 1000 + fx.duration)).toBe(0);
    expect(fxDone(fx, 1000 + fx.duration - 1)).toBe(false);
    expect(fxDone(fx, 1000 + fx.duration)).toBe(true);
  });

  it('a path that is cut back stops at the cut', () => {
    const fx = createFx('retract', 0, path, 0, 2);
    expect(fxPosition(fx, 0)).toBe(4);
    expect(fxPosition(fx, fx.duration)).toBe(2);
  });

  it('stays short enough to finish before the results sheet opens (900 ms)', () => {
    const long = Array.from({ length: 121 }, (_, i) => i);
    expect(createFx('bubble', 0, long, 0).duration).toBeLessThan(900);
  });
});
