import { describe, expect, it } from 'vitest';
import type { Puzzle, Size } from '../src/core/types';
import { type SaveFile, statsFor } from '../src/storage/store';

function save(solves: { id: string; size: Size; ms?: number; at: number }[]): SaveFile {
  const data: SaveFile = { version: 1, selectedSize: 9, counter: solves.length, puzzles: {}, progress: {}, queue: {} };
  solves.forEach(({ id, size, ms, at }, i) => {
    data.puzzles[id] = { id, seed: i, size, pairs: [], number: i + 1, createdAt: at } as Puzzle;
    data.progress[id] = { puzzleId: id, paths: [], elapsedMs: ms ?? 5, updatedAt: at };
    if (ms !== undefined) Object.assign(data.progress[id], { solveTimeMs: ms, solvedAt: at });
  });
  return data;
}

describe('statsFor recent solves', () => {
  it('links each time to its puzzle, in solve order, for one size only', () => {
    const data = save([
      { id: 'late', size: 9, ms: 300, at: 30 },
      { id: 'early', size: 9, ms: 100, at: 10 },
      { id: 'other', size: 7, ms: 50, at: 20 },
      { id: 'open', size: 9, at: 40 },
    ]);
    expect(statsFor(data, 9).recent).toEqual([{ id: 'early', ms: 100 }, { id: 'late', ms: 300 }]);
  });

  it('keeps the last 14', () => {
    const data = save(Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, size: 9 as Size, ms: 100 + i, at: i })));
    const { recent } = statsFor(data, 9);
    expect(recent).toHaveLength(14);
    expect(recent[0].id).toBe('p6');
    expect(recent[13].id).toBe('p19');
  });
});
