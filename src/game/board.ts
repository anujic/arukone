import { type Coord, type PuzzleDef, isAdjacent, rowOf, colOf } from '../core/types';
import { isPathConnected, isSolved } from '../core/rules';

/** Part of an unfinished path that was taken off the board: path[to..] is gone, path[..to] stays. */
export interface Discarded {
  pair: number;
  path: Coord[];
  to: number;
}

/**
 * Board state + drawing actions (SPEC §2.4). DOM-free so it can be unit-tested.
 * paths[p] is the ordered list of cells of pair p, starting at the letter the
 * drag started on. Empty array = no path.
 */
export class Board {
  readonly puzzle: PuzzleDef;
  readonly size: number;
  paths: Coord[][];
  /** Pair currently being drawn, or -1. */
  drawing = -1;
  /**
   * Moves made so far: lines drawn from a letter. Continuing, cutting back or
   * clearing a line is free; drawing it again from a letter is a new move.
   * null = not tracked (progress saved before move counting existed).
   */
  moves: number | null;
  /** cell → pair index of the letter on it, or -1. */
  private readonly letterAt: Int16Array;
  /** Removed (parts of) unfinished paths, waiting for takeDiscarded(). */
  private discarded: Discarded[] = [];
  /** Pair whose line the current gesture started from a letter, or -1 (see beginMove/commitMove). */
  private started = -1;

  constructor(puzzle: PuzzleDef, paths?: Coord[][], moves: number | null = 0) {
    this.puzzle = puzzle;
    this.size = puzzle.size;
    this.letterAt = new Int16Array(this.size * this.size).fill(-1);
    puzzle.pairs.forEach((p, i) => {
      this.letterAt[p.a] = i;
      this.letterAt[p.b] = i;
    });
    this.paths = puzzle.pairs.map((_, i) => (paths?.[i] ? paths[i].slice() : []));
    this.moves = moves;
  }

  /** Call when a gesture begins, before press. */
  beginMove(): void {
    this.started = -1;
  }

  /**
   * Call when the gesture ends (after end/tap). Counts one move if the gesture
   * started a line from a letter and left it on the board. Returns true if it counted.
   */
  commitMove(): boolean {
    const p = this.started;
    this.started = -1;
    if (p === -1 || this.paths[p].length < 2) return false;
    if (this.moves !== null) this.moves++;
    return true;
  }

  letterPair(c: Coord): number {
    return this.letterAt[c];
  }

  /** Pair whose path (or letter) occupies cell c, or -1. */
  ownerOf(c: Coord): number {
    if (this.letterAt[c] !== -1) return this.letterAt[c];
    for (let p = 0; p < this.paths.length; p++) if (this.paths[p].includes(c)) return p;
    return -1;
  }

  isConnected(p: number): boolean {
    return isPathConnected(this.puzzle, p, this.paths[p]);
  }

  isSolved(): boolean {
    return isSolved(this.puzzle, this.paths);
  }

  clearPath(p: number): void {
    this.paths[p] = [];
  }

  /** Begin a drag. Only drags starting on a letter draw. Returns true if drawing started. */
  start(c: Coord): boolean {
    const p = this.letterAt[c];
    if (p === -1) return false;
    if (this.unfinished().includes(p)) this.discarded.push({ pair: p, path: this.paths[p], to: 0 });
    this.paths[p] = [c];
    this.drawing = p;
    this.started = p;
    return true;
  }

  /**
   * Finger down on cell c. In order:
   * - on an unfinished path: cut it back to c and keep drawing from there,
   * - one step from its loose end (free cell or its partner letter): step into c,
   * - on a letter: start that pair's path from it.
   * 'none' means nothing is being drawn; if the finger lifts without moving, call tap(c).
   */
  press(c: Coord): 'none' | 'drawing' | 'connected' {
    const open = this.unfinished();
    for (const p of open) {
      const path = this.paths[p];
      const idx = path.indexOf(c);
      if (idx < 1) continue; // the start letter is handled by start()
      if (idx < path.length - 1) {
        this.discarded.push({ pair: p, path: path.slice(), to: idx });
        path.length = idx + 1;
      }
      this.drawing = p;
      return 'drawing';
    }
    for (const p of open) {
      const path = this.paths[p];
      if (!isAdjacent(path[path.length - 1], c, this.size)) continue;
      const owner = this.ownerOf(c);
      if (owner !== -1 && (owner !== p || path.includes(c))) continue;
      this.drawing = p;
      return this.moveTo(c) === 'connected' ? 'connected' : 'drawing';
    }
    return this.start(c) ? 'drawing' : 'none';
  }

  /** Tap on a cell where press() drew nothing: clears a connected path, or drops the unfinished one. */
  tap(c: Coord): void {
    const p = this.ownerOf(c);
    if (p !== -1) this.clearPath(p);
    else this.discardUnfinished(-1);
  }

  /**
   * Move the drag to cell c. Fast moves are walked cell by cell and stop at the
   * first blocked cell. Moving onto the own path retracts it to that cell.
   * As soon as the path grows, every other unfinished path is dropped (see
   * takeDiscarded), so only one unfinished path is ever being worked on.
   * Returns 'none' | 'changed' | 'connected' (just completed the pair).
   */
  moveTo(c: Coord): 'none' | 'changed' | 'connected' {
    const p = this.drawing;
    if (p === -1) return 'none';
    const path = this.paths[p];
    const idx = path.indexOf(c);
    if (idx !== -1) {
      if (idx === path.length - 1) return 'none';
      path.length = idx + 1;
      return 'changed';
    }
    let changed = false;
    while (path[path.length - 1] !== c) {
      if (this.isConnected(p)) break;
      const next = this.stepToward(path[path.length - 1], c);
      if (path.includes(next) || !this.canEnter(p, next)) break;
      this.discardUnfinished(p);
      path.push(next);
      changed = true;
      if (this.isConnected(p)) return 'connected';
    }
    return changed ? 'changed' : 'none';
  }

  /** End the drag. A path that is only its start letter is removed. */
  end(): void {
    const p = this.drawing;
    if (p !== -1 && this.paths[p].length < 2) this.paths[p] = [];
    this.drawing = -1;
  }

  /** What was taken off unfinished paths since the last call, so the UI can animate it away. */
  takeDiscarded(): Discarded[] {
    const out = this.discarded;
    this.discarded = [];
    return out;
  }

  /** Pairs with a drawn but not connected path. Normally at most one. */
  private unfinished(): number[] {
    return this.paths.flatMap((path, p) => (path.length >= 2 && !this.isConnected(p) ? [p] : []));
  }

  private discardUnfinished(except: number): void {
    for (const q of this.unfinished()) {
      if (q === except) continue;
      this.discarded.push({ pair: q, path: this.paths[q], to: 0 });
      this.paths[q] = [];
    }
  }

  /** Letters and connected paths block; unfinished paths give way (they get dropped). */
  private canEnter(p: number, c: Coord): boolean {
    const letter = this.letterAt[c];
    if (letter !== -1) return letter === p; // only the partner letter (own start is already in path)
    for (let q = 0; q < this.paths.length; q++) {
      if (q !== p && this.paths[q].includes(c) && this.isConnected(q)) return false;
    }
    return true;
  }

  /** One orthogonal step from a toward b (dominant axis first). */
  private stepToward(a: Coord, b: Coord): Coord {
    const s = this.size;
    const dr = rowOf(b, s) - rowOf(a, s);
    const dc = colOf(b, s) - colOf(a, s);
    if (Math.abs(dr) > Math.abs(dc)) return a + Math.sign(dr) * s;
    return a + Math.sign(dc);
  }

  /** Cells covered by any path. */
  coveredCount(): number {
    return this.paths.reduce((n, p) => n + p.length, 0);
  }
}
