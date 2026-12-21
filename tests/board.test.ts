import { describe, expect, it } from 'vitest';
import { Board } from '../src/game/board';
import type { PuzzleDef } from '../src/core/types';
import { Timer, formatTime } from '../src/game/timer';

// 3×3:  A . A
//       B . B
//       C . C
const puzzle = {
  id: 't', seed: 0, size: 3,
  pairs: [
    { letter: 'A', color: '#000', a: 0, b: 2 },
    { letter: 'B', color: '#000', a: 3, b: 5 },
    { letter: 'C', color: '#000', a: 6, b: 8 },
  ],
} as unknown as PuzzleDef;

describe('Board gestures', () => {
  it('draws from a letter to its partner and solves', () => {
    const b = new Board(puzzle);
    for (const [s, e] of [[0, 2], [3, 5], [8, 6]]) {
      expect(b.start(s)).toBe(true);
      b.moveTo(s === 8 ? 7 : s + 1);
      expect(b.moveTo(e)).toBe('connected');
      b.end();
    }
    expect(b.isSolved()).toBe(true);
  });

  it('only starts on letters', () => {
    const b = new Board(puzzle);
    expect(b.start(4)).toBe(false);
  });

  it('interpolates fast moves and stops when connected', () => {
    const b = new Board(puzzle);
    b.start(0);
    expect(b.moveTo(2)).toBe('connected');
    expect(b.paths[0]).toEqual([0, 1, 2]);
  });

  it('retracts when dragging back over the own path', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.moveTo(4);
    expect(b.paths[0]).toEqual([0, 1, 4]);
    b.moveTo(1);
    expect(b.paths[0]).toEqual([0, 1]);
    b.moveTo(0);
    expect(b.paths[0]).toEqual([0]);
  });

  it('is blocked by another path and does not change it', () => {
    const b = new Board(puzzle);
    b.start(3);
    b.moveTo(4);
    b.end();
    b.start(0);
    b.moveTo(1);
    expect(b.moveTo(4)).toBe('none');
    expect(b.paths[0]).toEqual([0, 1]);
    expect(b.paths[1]).toEqual([3, 4]);
  });

  it('is blocked by foreign letters', () => {
    const b = new Board(puzzle);
    b.start(0);
    expect(b.moveTo(3)).toBe('none');
    expect(b.paths[0]).toEqual([0]);
  });

  it('restarting from a letter clears the old path; a bare tap removes it', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(2);
    b.end();
    b.start(2);
    expect(b.paths[0]).toEqual([2]);
    b.end();
    expect(b.paths[0]).toEqual([]);
  });

  it('keeps unfinished paths and clears by pair', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.end();
    expect(b.paths[0]).toEqual([0, 1]);
    expect(b.ownerOf(1)).toBe(0);
    b.clearPath(b.ownerOf(1));
    expect(b.paths[0]).toEqual([]);
  });

  it('continues an unfinished path from its loose end', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.end();
    expect(b.continueFrom(0)).toBe(false); // the letter end is not a loose end
    expect(b.continueFrom(1)).toBe(true);
    expect(b.moveTo(2)).toBe('connected');
    b.end();
    expect(b.paths[0]).toEqual([0, 1, 2]);
    expect(b.continueFrom(2)).toBe(false); // connected paths have no loose end
  });

  it('continuing can also retract back toward the start', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.moveTo(4);
    b.end();
    b.continueFrom(4);
    b.moveTo(1);
    b.end();
    expect(b.paths[0]).toEqual([0, 1]);
  });

  it('ignores moves after connecting until the finger lifts', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(2);
    expect(b.moveTo(5)).toBe('none');
    expect(b.paths[0]).toEqual([0, 1, 2]);
  });
});

describe('Move counting', () => {
  /** One gesture the way the app does it. */
  const stroke = (b: Board, from: number, ...to: number[]) => {
    b.beginMove();
    if (!b.start(from)) b.continueFrom(from);
    for (const c of to) b.moveTo(c);
    b.end();
    return b.commitMove();
  };
  const tap = (b: Board, c: number) => {
    b.beginMove();
    const p = b.ownerOf(c);
    if (b.start(c)) b.end();
    b.clearPath(p);
    return b.commitMove();
  };

  it('one stroke per pair = ideal move count', () => {
    const b = new Board(puzzle);
    stroke(b, 0, 2);
    stroke(b, 3, 5);
    stroke(b, 8, 6);
    expect(b.isSolved()).toBe(true);
    expect(b.moves).toBe(3);
  });

  it('redrawing, continuing and clearing each cost a move', () => {
    const b = new Board(puzzle);
    stroke(b, 0, 1); // unfinished
    stroke(b, 1, 2); // continue from loose end
    expect(b.moves).toBe(2);
    expect(tap(b, 1)).toBe(true); // clear
    stroke(b, 0, 2);
    expect(b.moves).toBe(4);
  });

  it('gestures that change nothing are not moves', () => {
    const b = new Board(puzzle);
    expect(tap(b, 0)).toBe(false); // tap on a letter with no path
    expect(tap(b, 4)).toBe(false); // tap on an empty cell
    expect(stroke(b, 0, 1, 0)).toBe(false); // drag out and back, lifted on the letter
    expect(b.moves).toBe(0);
  });

  it('untracked boards stay untracked', () => {
    const b = new Board(puzzle, [[0, 1]], null);
    stroke(b, 1, 2);
    expect(b.moves).toBeNull();
  });
});

describe('Timer', () => {
  it('pauses and resumes', () => {
    let t = 0;
    const timer = new Timer(1000, () => t);
    timer.start();
    t = 500;
    expect(timer.ms).toBe(1500);
    timer.pause();
    t = 5000;
    expect(timer.ms).toBe(1500);
    timer.start();
    t = 5100;
    expect(timer.ms).toBe(1600);
  });

  it('formats', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(29_900)).toBe('0:29');
    expect(formatTime(3_725_000)).toBe('1:02:05');
  });
});
