import { LETTERS, PALETTE } from './letters';
import { countSolutions } from './solver';
import { type Pair, type PuzzleDef, SIZES } from './types';

/**
 * Share codes (SPEC §2.15): a whole puzzle in about 30–70 URL-safe characters.
 * It holds the letters themselves, not just the seed, so a link keeps working
 * when the generator changes.
 *
 *   1 char    size (index in SIZES)
 *   6 chars   seed
 *   4 chars   per pair: 7 bits cell a, 7 bits cell b, 5 bits letter, 5 bits colour
 *   2 chars   checksum; always letters or digits, because chat apps drop a
 *             trailing "-" or "_" from links
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const SEED_CHARS = 6;
const PAIR_CHARS = 4;

function write(value: number, chars: number): string {
  let out = '';
  for (let i = 0; i < chars; i++) {
    out = ALPHABET[value % 64] + out;
    value = Math.floor(value / 64);
  }
  return out;
}

const read = (s: string) => [...s].reduce((n, ch) => n * 64 + ALPHABET.indexOf(ch), 0);

/** The modulus is prime, so any single wrong character is caught. */
function checksum(body: string): string {
  const sum = [...body].reduce((n, ch) => (n * 31 + ALPHABET.indexOf(ch) + 1) % 3833, 7);
  return ALPHABET[Math.floor(sum / 62)] + ALPHABET[sum % 62];
}

export function encodePuzzle({ size, seed, pairs }: PuzzleDef): string {
  let body = write(SIZES.indexOf(size), 1) + write(seed, SEED_CHARS);
  pairs.forEach((p, i) => {
    const color = PALETTE.indexOf(p.color);
    const bits = [p.a, p.b, LETTERS.indexOf(p.letter), color < 0 ? i % PALETTE.length : color];
    body += write(((bits[0] * 128 + bits[1]) * 32 + bits[2]) * 32 + bits[3], PAIR_CHARS);
  });
  return body + checksum(body);
}

/** The puzzle in a share code, or null if the code is damaged or not a proper puzzle. */
export function decodePuzzle(code: string): PuzzleDef | null {
  if (!/^[\w-]+$/.test(code)) return null;
  const body = code.slice(0, -2);
  const pairChars = body.length - 1 - SEED_CHARS;
  if (pairChars <= 0 || pairChars % PAIR_CHARS || checksum(body) !== code.slice(-2)) return null;

  const size = SIZES[read(body[0])];
  const seed = read(body.slice(1, 1 + SEED_CHARS));
  const count = pairChars / PAIR_CHARS;
  if (!size || seed > 0xffffffff || count > LETTERS.length) return null;

  const pairs: Pair[] = [];
  const cells = new Set<number>();
  const letters = new Set<string>();
  for (let i = 0; i < count; i++) {
    const at = 1 + SEED_CHARS + i * PAIR_CHARS;
    const bits = read(body.slice(at, at + PAIR_CHARS));
    const pair: Pair = {
      letter: LETTERS[(bits >> 5) & 31],
      color: PALETTE[bits & 31],
      a: bits >> 17,
      b: (bits >> 10) & 127,
    };
    if (!pair.letter || !pair.color || pair.a >= size * size || pair.b >= size * size) return null;
    cells.add(pair.a).add(pair.b);
    letters.add(pair.letter);
    pairs.push(pair);
  }
  if (cells.size !== 2 * count || letters.size !== count) return null;

  // Same guarantee as our own puzzles (SPEC §1.3): one solution, and it fills the board.
  const { count: solutions, solutions: [solution], aborted } = countSolutions(size, pairs.map((p) => [p.a, p.b] as const));
  if (aborted || solutions !== 1 || solution.flat().length !== size * size) return null;
  return { id: `${size}-${seed}`, seed, size, pairs };
}

const HASH = '#p=';

/** The code sits behind the #, so it is never sent to the server. */
export const shareLink = (appUrl: string, puzzle: PuzzleDef) => appUrl.replace(/#.*$/, '') + HASH + encodePuzzle(puzzle);

/** Find the code in a link, in a message containing a link, or in a bare code. */
export function findCode(text: string): string | null {
  return /#p=([\w-]+)/.exec(text)?.[1] ?? (/^[\w-]+$/.test(text.trim()) ? text.trim() : null);
}
