import { describe, expect, it } from 'vitest';
import type { SharedResult } from '../src/core/share';
import { compareResults, resultOf } from '../src/game/versus';

const base: SharedResult = { timeMs: 60_000, moves: 10, points: 300, perfect: true, hinted: false };

describe('compareResults', () => {
  it('points decide, even against the faster time', () => {
    const c = compareResults({ ...base, timeMs: 90_000, points: 320 }, base);
    expect(c).toMatchObject({ winner: 1, points: 1, time: -1 });
  });
  it('time decides when points are equal or unknown', () => {
    expect(compareResults({ ...base, timeMs: 50_000 }, base).winner).toBe(1);
    expect(compareResults({ ...base, points: undefined }, { ...base, timeMs: 50_000 }).winner).toBe(-1);
  });
  it('the same time on screen is a tie', () => {
    expect(compareResults({ ...base, timeMs: 60_900 }, base)).toMatchObject({ winner: 0, time: 0 });
  });
  it('fewer moves and no hint are better; unknown moves are not judged', () => {
    expect(compareResults(base, { ...base, moves: 12, hinted: true })).toMatchObject({ moves: 1, hint: 1 });
    expect(compareResults(base, { ...base, moves: undefined }).moves).toBe(0);
  });
});

it('resultOf: only solved puzzles have one', () => {
  const prog = { puzzleId: 'x', paths: [], elapsedMs: 5, updatedAt: 0, moves: 11 };
  expect(resultOf(undefined)).toBeUndefined();
  expect(resultOf(prog)).toBeUndefined();
  expect(resultOf({ ...prog, solveTimeMs: 1234.6, points: 99, hints: 2 })).toEqual({
    timeMs: 1235, moves: 11, points: 99, perfect: false, hinted: true,
  });
  expect(resultOf({ ...prog, solveTimeMs: 5 }, 'Alex')?.name).toBe('Alex');
  expect(resultOf({ ...prog, solveTimeMs: 5 }, '')).not.toHaveProperty('name');
});
