import { describe, expect, it } from 'vitest';
import { generate } from '../src/core/generator';
import { checkPaths, solutionOf } from '../src/core/hint';
import type { PuzzleDef } from '../src/core/types';
import { HINT_FADE_MS, HINT_SHOW_MS, Hint } from '../src/game/hint';

describe('solutionOf', () => {
  it.each([[7, 30], [9, 30], [11, 12]] as const)('finds the generated solution on %i×%i, quickly', (size, count) => {
    let slowest = 0;
    for (let seed = 1; seed <= count; seed++) {
      const { puzzle, solution } = generate(size, seed * 104729);
      const t0 = performance.now();
      const found = solutionOf(puzzle);
      slowest = Math.max(slowest, performance.now() - t0);
      expect(checkPaths(puzzle, solution, found)).toEqual(puzzle.pairs.map(() => 'correct'));
    }
    console.log(`${size}×${size}: slowest solve ${slowest.toFixed(1)} ms`);
    expect(slowest).toBeLessThan(1000);
  });
});

describe('checkPaths', () => {
  // 3×3: A runs along the top row, B covers the rest.
  const puzzle = {
    id: 't', seed: 0, size: 3,
    pairs: [
      { letter: 'A', color: '#fff', a: 0, b: 2 },
      { letter: 'B', color: '#000', a: 3, b: 6 },
    ],
  } as unknown as PuzzleDef;
  const solution = [[0, 1, 2], [3, 4, 5, 8, 7, 6]];

  it('accepts a path drawn from either letter', () => {
    expect(checkPaths(puzzle, solution, solution)).toEqual(['correct', 'correct']);
    expect(checkPaths(puzzle, solution, solution.map((p) => p.slice().reverse()))).toEqual(['correct', 'correct']);
  });
  it('marks a different connection as wrong', () => {
    expect(checkPaths(puzzle, solution, [[], [3, 6]])).toEqual([null, 'wrong']);
    expect(checkPaths(puzzle, solution, [[], [3, 4, 7, 6]])).toEqual([null, 'wrong']);
  });
  it('does not judge unfinished paths', () => {
    expect(checkPaths(puzzle, solution, [[0, 1], []])).toEqual([null, null]);
  });
});

describe('Hint', () => {
  const paths = [[0, 1, 2], [3, 6]];
  const hint = () => new Hint(['correct', 'wrong'], paths, 5000);

  it('a quick tap shows it for a second, then fades', () => {
    const h = hint();
    h.release(5050);
    expect(h.opacity(5000 + HINT_SHOW_MS)).toBe(1);
    expect(h.opacity(5000 + HINT_SHOW_MS + HINT_FADE_MS / 2)).toBeCloseTo(0.5);
    expect(h.opacity(5000 + HINT_SHOW_MS + HINT_FADE_MS)).toBe(0);
  });
  it('stays while held and fades from the release', () => {
    const h = hint();
    expect(h.opacity(65_000)).toBe(1);
    h.release(65_000);
    expect(h.opacity(65_000)).toBe(1);
    expect(h.opacity(65_000 + HINT_FADE_MS)).toBe(0);
  });
  it('drops the verdict of a path that was removed or redrawn', () => {
    const h = hint();
    expect(h.verdictsFor(paths)).toEqual(['correct', 'wrong']);
    expect(h.verdictsFor([[0, 1, 2], []])).toEqual(['correct', null]);
    expect(h.verdictsFor([[0, 1, 2], [3, 4, 7, 6]])).toEqual(['correct', null]);
  });
});
