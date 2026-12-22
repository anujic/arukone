import { type Coord, type Puzzle, type PuzzleDef, type Size, DEFAULT_SIZE, SIZES } from '../core/types';

export interface Progress {
  puzzleId: string;
  /** Index = pair index; ordered cells from the start letter. */
  paths: Coord[][];
  elapsedMs: number;
  updatedAt: number;
  solvedAt?: number;
  solveTimeMs?: number;
  /** Moves made (lines drawn from a letter). Missing on saves from before move counting. */
  moves?: number;
  /** Times the hint was used. Missing = never. */
  hints?: number;
  /** Set on solve: moves === number of pairs. */
  perfect?: boolean;
  /** Set on solve: points earned (see game/score.ts). */
  points?: number;
}

export interface SaveFile {
  version: 1;
  current?: string;
  selectedSize: Size;
  /** Name shown to friends in shared links. Missing = never asked, '' = shares without a name. */
  playerName?: string;
  counter: number;
  puzzles: Record<string, Puzzle>;
  progress: Record<string, Progress>;
  /** Pre-generated puzzles waiting to be played, per size. */
  queue: Partial<Record<Size, PuzzleDef[]>>;
}

export function emptySave(): SaveFile {
  return { version: 1, selectedSize: DEFAULT_SIZE, counter: 0, puzzles: {}, progress: {}, queue: {} };
}

/** Parse a whole save as stored in localStorage; null if missing or unreadable. */
export function parseSave(raw: string | null): SaveFile | null {
  try {
    const data = JSON.parse(raw ?? 'null') as SaveFile | null;
    if (data?.version !== 1 || !data.puzzles || !data.progress) return null; // future: migrate
    if (!SIZES.includes(data.selectedSize)) data.selectedSize = DEFAULT_SIZE;
    data.queue ??= {};
    return data;
  } catch {
    return null;
  }
}

export interface SizeStats {
  solved: number;
  solvedToday: number;
  best?: number;
  average?: number;
  /** Last 14 solves, oldest first. */
  recent: { id: string; ms: number }[];
  perfect: number;
  points: number;
}

export function statsFor(data: SaveFile, size: Size, now = Date.now()): SizeStats {
  const solves = Object.values(data.progress)
    .filter((p) => p.solveTimeMs !== undefined && data.puzzles[p.puzzleId]?.size === size)
    .sort((a, b) => a.solvedAt! - b.solvedAt!);
  const times = solves.map((s) => s.solveTimeMs!);
  const today = new Date(now).toDateString();
  return {
    solved: solves.length,
    solvedToday: solves.filter((s) => new Date(s.solvedAt!).toDateString() === today).length,
    best: times.length ? Math.min(...times) : undefined,
    average: times.length ? times.reduce((a, b) => a + b, 0) / times.length : undefined,
    recent: solves.slice(-14).map((s) => ({ id: s.puzzleId, ms: s.solveTimeMs! })),
    perfect: solves.filter((s) => s.perfect).length,
    points: solves.reduce((n, s) => n + (s.points ?? 0), 0),
  };
}

/** Points earned over all sizes. */
export function totalPoints(data: SaveFile): number {
  return Object.values(data.progress).reduce((n, p) => n + (p.solveTimeMs !== undefined ? (p.points ?? 0) : 0), 0);
}
