import { isPathConnected } from './rules';
import { countSolutions } from './solver';
import type { Coord, PuzzleDef } from './types';

/** null = not connected, so there is nothing to judge. */
export type Verdict = 'correct' | 'wrong' | null;

/**
 * The puzzle's one solution (SPEC §1.3), one path per pair. Solved from the
 * letters rather than rebuilt from the seed, so puzzles made by an older
 * version of the generator work too.
 */
export function solutionOf(puzzle: PuzzleDef): Coord[][] {
  const ends = puzzle.pairs.map((p) => [p.a, p.b] as const);
  const [solution] = countSolutions(puzzle.size, ends, { limit: 1, maxNodes: Infinity }).solutions;
  if (!solution) throw new Error(`Puzzle ${puzzle.id} has no solution`);
  return solution;
}

/** Judge every connected path against the solution. A path may be drawn from either letter. */
export function checkPaths(puzzle: PuzzleDef, solution: Coord[][], paths: Coord[][]): Verdict[] {
  return puzzle.pairs.map((_, i) => {
    const path = paths[i] ?? [];
    if (!isPathConnected(puzzle, i, path)) return null;
    const sol = solution[i];
    const flip = path[0] !== sol[0];
    const same = path.length === sol.length && path.every((c, j) => c === sol[flip ? sol.length - 1 - j : j]);
    return same ? 'correct' : 'wrong';
  });
}
