import { describe, expect, it } from 'vitest';
import { PERFECT_MULTIPLIER, SCORING, idealMoves, isPerfect, scoreFor } from '../src/game/score';

describe('scoring', () => {
  it('ideal moves = one per pair; perfect only when equal and tracked', () => {
    expect(idealMoves(10)).toBe(10);
    expect(isPerfect(10, 10)).toBe(true);
    expect(isPerfect(11, 10)).toBe(false);
    expect(isPerfect(undefined, 10)).toBe(false);
  });

  it('speed bonus: full at 0, half at par, none at 2× par and beyond', () => {
    const { base, parMs } = SCORING[9];
    expect(scoreFor(9, 0, false).speed).toBe(base);
    expect(scoreFor(9, parMs, false).speed).toBe(base / 2);
    expect(scoreFor(9, 2 * parMs, false).speed).toBe(0);
    expect(scoreFor(9, 10 * parMs, false)).toEqual({ base, speed: 0, perfectBonus: 0, total: base });
  });

  it('perfect multiplies the total', () => {
    const plain = scoreFor(9, 60_000, false);
    const perfect = scoreFor(9, 60_000, true);
    expect(perfect.total).toBe(Math.round(plain.total * PERFECT_MULTIPLIER));
    expect(perfect.total).toBe(perfect.base + perfect.speed + perfect.perfectBonus);
  });

  it('faster is never worth fewer points; bigger boards are worth more', () => {
    for (const size of [7, 9, 11] as const) {
      let prev = Infinity;
      for (let t = 0; t <= 600_000; t += 5_000) {
        const s = scoreFor(size, t, false).total;
        expect(s).toBeLessThanOrEqual(prev);
        prev = s;
      }
    }
    expect(scoreFor(11, 0, false).total).toBeGreaterThan(scoreFor(9, 0, false).total);
    expect(scoreFor(9, 0, false).total).toBeGreaterThan(scoreFor(7, 0, false).total);
  });
});
