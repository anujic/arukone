import type { SharedResult } from '../core/share';
import type { Progress } from '../storage/store';

/** The result of a solved puzzle, as it goes into a share link; undefined if not solved. */
export function resultOf(prog: Progress | undefined, name?: string): SharedResult | undefined {
  if (prog?.solveTimeMs === undefined) return undefined;
  return {
    timeMs: Math.round(prog.solveTimeMs),
    moves: prog.moves,
    points: prog.points,
    perfect: !!prog.perfect,
    hinted: !!prog.hints,
    ...(name ? { name } : {}),
  };
}

/** > 0: a wins, < 0: b wins, 0: tie. Undefined values can't be compared. */
const more = (a?: number, b?: number) => (a === undefined || b === undefined ? 0 : Math.sign(a - b));

export interface Comparison {
  /** Per line: 1 = me, -1 = friend, 0 = tie or unknown. */
  time: number;
  points: number;
  moves: number;
  hint: number;
  /** Decided by points, then by time (SPEC §2.16). */
  winner: number;
}

export function compareResults(me: SharedResult, friend: SharedResult): Comparison {
  // Whole seconds, as shown on screen: 0:42 against 0:42 is a tie.
  const time = more(Math.floor(friend.timeMs / 1000), Math.floor(me.timeMs / 1000));
  const points = more(me.points, friend.points);
  return {
    time,
    points,
    moves: more(friend.moves, me.moves),
    hint: Number(friend.hinted) - Number(me.hinted),
    winner: points || time,
  };
}
