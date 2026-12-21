import { describe, expect, it } from 'vitest';
import { generate } from '../src/core/generator';
import { decodePuzzle, encodePuzzle, findCode, shareLink } from '../src/core/share';

describe('share codes', () => {
  it.each([[7, 30], [9, 30], [11, 12]] as const)('%i×%i: %i puzzles survive the round trip', (size, count) => {
    for (let seed = 1; seed <= count; seed++) {
      const { puzzle } = generate(size, (seed * 2654435761) >>> 0);
      const code = encodePuzzle(puzzle);
      expect(decodePuzzle(code)).toEqual(puzzle);
      expect(code).toMatch(/^[\w-]+[A-Za-z0-9]$/);
      expect(code.length).toBeLessThanOrEqual(69);
    }
  });

  const { puzzle } = generate(9, 0xffffffff);
  const code = encodePuzzle(puzzle);

  it('rejects damaged codes', () => {
    for (let i = 1; i < code.length; i++) expect(decodePuzzle(code.slice(0, i))).toBeNull();
    for (let i = 0; i < code.length; i++) {
      const other = code[i] === 'A' ? 'B' : 'A';
      expect(decodePuzzle(code.slice(0, i) + other + code.slice(i + 1))).toBeNull();
    }
    for (const bad of ['', 'hello', '<img src=x>', 'Ä'.repeat(20), '9'.repeat(68)]) expect(decodePuzzle(bad)).toBeNull();
  });

  it('rejects well-formed codes that are not proper puzzles', () => {
    expect(decodePuzzle(encodePuzzle({ ...puzzle, pairs: puzzle.pairs.slice(1) }))).toBeNull();
    expect(decodePuzzle(encodePuzzle({ ...puzzle, pairs: [...puzzle.pairs, puzzle.pairs[0]] }))).toBeNull();
  });

  it('finds the code in a link, a message or on its own', () => {
    const link = shareLink('https://example.com/arukone/#p=old', puzzle);
    expect(link).toBe(`https://example.com/arukone/#p=${code}`);
    expect(findCode(link)).toBe(code);
    expect(findCode(`Try this one! ${link}\nGood luck`)).toBe(code);
    expect(findCode(` ${code}\n`)).toBe(code);
    expect(findCode('not a code')).toBeNull();
  });
});
