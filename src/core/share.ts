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

/** How the person who shared the puzzle did. */
export interface SharedResult {
  timeMs: number;
  /** Missing if not tracked (solved before moves or points existed). */
  moves?: number;
  points?: number;
  perfect: boolean;
  hinted: boolean;
  /** Name the player chose to show, already cleaned. */
  name?: string;
}

/**
 * Optional result after the puzzle code, separated by a dot. App versions
 * without this feature stop reading at the dot and still open the puzzle.
 *
 *   5 chars   time in ms
 *   2 chars   moves + 1, 0 = unknown
 *   2 chars   points + 1, 0 = unknown
 *   1 char    flags: 1 = perfect, 2 = hint used
 *   2 chars   checksum over puzzle code + result, so it only fits this puzzle
 */
const TIME_CHARS = 5;
const RESULT_CHARS = TIME_CHARS + 2 + 2 + 1;

function encodeResult(code: string, r: SharedResult): string {
  const optional = (n?: number) => write(n === undefined ? 0 : Math.min(n, 4094) + 1, 2);
  const time = Math.min(Math.max(0, Math.round(r.timeMs)), 64 ** TIME_CHARS - 1);
  const body = write(time, TIME_CHARS) + optional(r.moves) + optional(r.points) + write((r.perfect ? 1 : 0) + (r.hinted ? 2 : 0), 1);
  return body + checksum(code + body);
}

function decodeResult(code: string, text: string): SharedResult | undefined {
  const body = text.slice(0, RESULT_CHARS);
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length !== RESULT_CHARS + 2 || checksum(code + body) !== text.slice(RESULT_CHARS)) return undefined;
  const at = (from: number, chars: number) => read(body.slice(from, from + chars));
  const optional = (n: number) => (n === 0 ? undefined : n - 1);
  const flags = at(TIME_CHARS + 4, 1);
  return {
    timeMs: at(0, TIME_CHARS),
    moves: optional(at(TIME_CHARS, 2)),
    points: optional(at(TIME_CHARS + 2, 2)),
    perfect: (flags & 1) !== 0,
    hinted: (flags & 2) !== 0,
  };
}

/** Longest name, in characters. */
export const NAME_MAX = 20;
/** 20 characters of 4 bytes in base 64, plus the checksum. */
const NAME_CHARS_MAX = Math.ceil((NAME_MAX * 4 * 8) / 6) + 2;

/**
 * Tidy a name typed by the player or read from a link: one line, no control
 * characters and none that change the text direction around them. The result is
 * still untrusted text, so it must never be used as HTML.
 */
export function cleanName(text: string): string {
  const tidy = text
    .normalize('NFC')
    .replace(/[\s\u2028\u2029]+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/gu, '')
    .trim();
  return [...tidy].slice(0, NAME_MAX).join('').replace(/[\s\u200d]+$/, '');
}

/** Optional third part: the name in UTF-8, base 64, then a checksum over everything before it. */
function encodeName(before: string, name: string): string {
  const bytes = new TextEncoder().encode(name);
  let body = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const group = bytes.slice(i, i + 3);
    const bits = group.reduce((n, b) => n * 256 + b, 0);
    // 1, 2 or 3 bytes need 2, 3 or 4 characters.
    body += write(bits, group.length + 1);
  }
  return body + checksum(before + body);
}

function decodeName(before: string, text: string): string | undefined {
  const body = text.slice(0, -2);
  if (text.length > NAME_CHARS_MAX || checksum(before + body) !== text.slice(-2)) return undefined;
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i += 4) {
    const group = body.slice(i, i + 4);
    let bits = read(group);
    const part: number[] = [];
    for (let k = 1; k < group.length; k++) {
      part.unshift(bits % 256);
      bits = Math.floor(bits / 256);
    }
    bytes.push(...part);
  }
  try {
    return cleanName(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes))) || undefined;
  } catch {
    return undefined;
  }
}

const HASH = '#p=';

/** The code sits behind the #, so it is never sent to the server. */
export function shareLink(appUrl: string, puzzle: PuzzleDef, result?: SharedResult): string {
  const code = encodePuzzle(puzzle);
  let out = code;
  if (result) {
    out += `.${encodeResult(code, result)}`;
    const name = cleanName(result.name ?? '');
    if (name) out += `.${encodeName(out, name)}`;
  }
  return appUrl.replace(/#.*$/, '') + HASH + out;
}

export interface Shared {
  puzzle: PuzzleDef;
  /** Missing in old links, or if this part is damaged. */
  result?: SharedResult;
}

/** Read a link, a message containing a link, or a bare code. null = no proper puzzle in it. */
export function readShare(text: string): Shared | null {
  const [, code, resultCode, nameCode] =
    /#p=([\w-]+)(?:\.([\w-]+))?(?:\.([\w-]+))?/.exec(text) ??
    /^([\w-]+)(?:\.([\w-]+))?(?:\.([\w-]+))?$/.exec(text.trim()) ??
    [];
  const puzzle = code ? decodePuzzle(code) : null;
  if (!puzzle) return null;
  const result = resultCode ? decodeResult(code, resultCode) : undefined;
  const name = result && nameCode ? decodeName(`${code}.${resultCode}`, nameCode) : undefined;
  if (result && name) result.name = name;
  return { puzzle, result };
}
