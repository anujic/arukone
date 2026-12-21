import type { Coord } from '../core/types';
import type { Verdict } from '../core/hint';

/** The colours stay for at least this long, even after a quick tap… */
export const HINT_SHOW_MS = 1000;
/** …and then fade out over this long. */
export const HINT_FADE_MS = 1200;

/** A hint on screen: fully visible while the button is held, then fading (SPEC §2.14). */
export class Hint {
  private releasedAt: number | null = null;
  private readonly judged: string[];

  constructor(
    private readonly verdicts: Verdict[],
    paths: Coord[][],
    private readonly shownAt: number,
  ) {
    this.judged = paths.map((p) => p.join());
  }

  get anyWrong(): boolean {
    return this.verdicts.includes('wrong');
  }

  release(now: number): void {
    this.releasedAt ??= now;
  }

  /** 1 = fully visible, 0 = gone. */
  opacity(now: number): number {
    if (this.releasedAt === null) return 1;
    const fadeFrom = Math.max(this.releasedAt, this.shownAt + HINT_SHOW_MS);
    return Math.min(1, Math.max(0, 1 - (now - fadeFrom) / HINT_FADE_MS));
  }

  /** Verdict per pair; a path that changed since the hint was asked for has none. */
  verdictsFor(paths: Coord[][]): Verdict[] {
    return this.verdicts.map((v, i) => (paths[i]?.join() === this.judged[i] ? v : null));
  }
}
