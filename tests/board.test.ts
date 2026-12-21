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

  it('is blocked by a connected path and does not change it', () => {
    const b = new Board(puzzle);
    b.start(3);
    b.moveTo(5);
    b.end();
    b.start(0);
    b.moveTo(1);
    expect(b.moveTo(4)).toBe('none');
    expect(b.paths[0]).toEqual([0, 1]);
    expect(b.paths[1]).toEqual([3, 4, 5]);
    expect(b.takeDiscarded()).toEqual([]);
  });

  it('drawing another path drops the unfinished one and may use its cells', () => {
    const b = new Board(puzzle);
    b.start(3);
    b.moveTo(4);
    b.end();
    b.start(0);
    expect(b.paths[1]).toEqual([3, 4]); // pressing a letter alone drops nothing
    b.moveTo(1);
    expect(b.paths[1]).toEqual([]);
    expect(b.takeDiscarded()).toEqual([{ pair: 1, path: [3, 4], to: 0 }]);
    expect(b.takeDiscarded()).toEqual([]);
    expect(b.moveTo(4)).toBe('changed');
    expect(b.paths[0]).toEqual([0, 1, 4]);
  });

  it('keeps the unfinished path when the new stroke is blocked or only a tap', () => {
    const b = new Board(puzzle);
    b.start(3);
    b.moveTo(4);
    b.end();
    b.start(0);
    expect(b.moveTo(3)).toBe('none'); // foreign letter
    b.end();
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
    expect(b.press(1)).toBe('drawing');
    expect(b.takeDiscarded()).toEqual([]);
    expect(b.moveTo(2)).toBe('connected');
    b.end();
    expect(b.paths[0]).toEqual([0, 1, 2]);
    expect(b.press(1)).toBe('none'); // connected paths cannot be picked up in the middle
  });

  /** A: 0 → 1 → 4, unfinished. */
  const unfinished = () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.moveTo(4);
    b.end();
    return b;
  };

  it('pressing an unfinished path cuts it back to that cell and draws on from there', () => {
    const b = unfinished();
    expect(b.press(1)).toBe('drawing');
    expect(b.paths[0]).toEqual([0, 1]);
    expect(b.takeDiscarded()).toEqual([{ pair: 0, path: [0, 1, 4], to: 1 }]);
    expect(b.moveTo(2)).toBe('connected');
  });

  it('pressing its start letter retracts all of it', () => {
    const b = unfinished();
    b.press(0);
    b.end();
    expect(b.paths[0]).toEqual([]);
    expect(b.takeDiscarded()).toEqual([{ pair: 0, path: [0, 1, 4], to: 0 }]);
  });

  it('pressing a free cell next to the loose end steps into it', () => {
    const b = unfinished();
    expect(b.press(7)).toBe('drawing');
    b.end();
    expect(b.paths[0]).toEqual([0, 1, 4, 7]);
  });

  it('pressing the partner letter next to the loose end connects', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.end();
    expect(b.press(2)).toBe('connected');
    expect(b.paths[0]).toEqual([0, 1, 2]);
  });

  it('pressing a foreign letter next to the loose end starts that pair instead', () => {
    const b = unfinished();
    expect(b.press(5)).toBe('drawing');
    expect(b.drawing).toBe(1);
    expect(b.paths[0]).toEqual([0, 1, 4]); // still there until B is really drawn
  });

  it('tapping a free cell out of reach drops the unfinished path, connected ones stay', () => {
    const b = new Board(puzzle);
    b.start(3);
    b.moveTo(5);
    b.end();
    b.start(0);
    b.moveTo(1);
    b.end();
    expect(b.press(7)).toBe('none');
    b.tap(7);
    expect(b.paths).toEqual([[], [3, 4, 5], []]);
    expect(b.takeDiscarded()).toEqual([{ pair: 0, path: [0, 1], to: 0 }]);
  });

  it('tapping a connected path clears only that path', () => {
    const b = new Board(puzzle);
    b.start(3);
    b.moveTo(5);
    b.end();
    expect(b.press(4)).toBe('none');
    b.tap(4);
    expect(b.paths[1]).toEqual([]);
  });

  it('continuing can also retract back toward the start', () => {
    const b = new Board(puzzle);
    b.start(0);
    b.moveTo(1);
    b.moveTo(4);
    b.end();
    b.press(4);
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
    b.press(from);
    for (const c of to) b.moveTo(c);
    b.end();
    return b.commitMove();
  };
  const tap = (b: Board, c: number) => {
    b.beginMove();
    if (b.press(c) === 'none') b.tap(c);
    b.end();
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

  it('continuing or cutting back an unfinished line is part of the same move', () => {
    const b = new Board(puzzle);
    stroke(b, 0, 1);
    expect(stroke(b, 1, 4)).toBe(false); // continue from the loose end
    expect(tap(b, 1)).toBe(false); // cut back
    expect(tap(b, 4)).toBe(false); // step into the next cell
    expect(tap(b, 1)).toBe(false);
    expect(stroke(b, 2)).toBe(false); // step onto the partner letter
    expect(b.isConnected(0)).toBe(true);
    expect(b.moves).toBe(1);
  });

  it('drawing a line again costs a move, clearing it does not', () => {
    const b = new Board(puzzle);
    stroke(b, 0, 2);
    expect(tap(b, 1)).toBe(false); // clear
    expect(b.moves).toBe(1);
    stroke(b, 0, 2); // draw again after clearing
    expect(b.moves).toBe(2);
    stroke(b, 2, 0); // draw again straight from the letter
    expect(b.moves).toBe(3);
  });

  it('a line that was dropped for another one still counts', () => {
    const b = new Board(puzzle);
    stroke(b, 0, 1);
    stroke(b, 3, 5); // drops the unfinished A
    stroke(b, 0, 2);
    expect(b.moves).toBe(3);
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
