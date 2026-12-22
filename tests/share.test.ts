import { describe, expect, it } from 'vitest';
import { generate } from '../src/core/generator';
import { NAME_MAX, type SharedResult, cleanName, decodePuzzle, encodePuzzle, readShare, shareLink } from '../src/core/share';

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

  it('finds the puzzle in a link, a message or a bare code', () => {
    const link = shareLink('https://example.com/arukone/#p=old', puzzle);
    expect(link).toBe(`https://example.com/arukone/#p=${code}`);
    for (const text of [link, `Try this one! ${link}\nGood luck`, `${link}. Have fun`, ` ${code}\n`]) {
      expect(readShare(text)).toEqual({ puzzle, result: undefined });
    }
    expect(readShare('not a code')).toBeNull();
    expect(readShare('')).toBeNull();
  });

  it('still opens links shared before results existed', () => {
    const old = readShare('https://x.y/#p=BAABnkyOQRMYs7NHiTpcQOCLK0keEDKFFGjJpQzWKIxXV');
    expect(old?.puzzle).toEqual(generate(9, 424242).puzzle);
    expect(old?.result).toBeUndefined();
  });
});

describe('shared results', () => {
  const { puzzle } = generate(7, 5);
  const results: SharedResult[] = [
    { timeMs: 83_456, moves: 6, points: 253, perfect: true, hinted: false },
    { timeMs: 0, moves: 0, points: 0, perfect: false, hinted: true },
    { timeMs: 100 * 3_600_000, moves: undefined, points: undefined, perfect: true, hinted: true },
  ];

  it('survive the round trip, also inside a message', () => {
    for (const result of results) {
      const link = shareLink('https://x.y/', puzzle, result);
      expect(link).toMatch(/[A-Za-z0-9]$/);
      expect(readShare(link)).toEqual({ puzzle, result });
      expect(readShare(`Beat this: ${link}. Good luck!`)).toEqual({ puzzle, result });
      // What app versions without results read.
      expect(decodePuzzle(/#p=([\w-]+)/.exec(link)![1])).toEqual(puzzle);
    }
  });

  it('a damaged result, or one from another puzzle, is ignored but the puzzle opens', () => {
    const link = shareLink('https://x.y/', puzzle, results[0]);
    const dot = link.lastIndexOf('.');
    for (let i = dot + 1; i < link.length; i++) {
      const bad = link.slice(0, i) + (link[i] === 'A' ? 'B' : 'A') + link.slice(i + 1);
      expect(readShare(bad)).toEqual({ puzzle, result: undefined });
      expect(readShare(link.slice(0, i))?.result).toBeUndefined();
    }
    const other = shareLink('https://x.y/', generate(7, 6).puzzle);
    expect(readShare(other + link.slice(dot))?.result).toBeUndefined();
  });
});

describe('shared names', () => {
  const { puzzle } = generate(7, 5);
  const result: SharedResult = { timeMs: 83_456, moves: 6, points: 253, perfect: true, hinted: false };
  const linkFor = (name?: string) => shareLink('https://x.y/', puzzle, { ...result, name });
  const nameIn = (text: string) => readShare(text)?.result?.name;

  it('survive the round trip', () => {
    for (const name of ['A', 'Al', 'Ali', 'Alex', 'Jürg Müller', 'Zoë 🧩', '李雷', '👩‍💻', '😀'.repeat(NAME_MAX), '<b>&amp;"\'']) {
      const link = linkFor(name);
      expect(link).toMatch(/^[\w:/.#=-]+[A-Za-z0-9]$/);
      expect(readShare(link)).toEqual({ puzzle, result: { ...result, name } });
      expect(nameIn(`Beat this: ${link}. Good luck!`)).toBe(name);
    }
  });

  it('no name: the link is the same as without this feature', () => {
    const plain = shareLink('https://x.y/', puzzle, result);
    for (const name of [undefined, '', '  ', '\u200b']) expect(linkFor(name)).toBe(plain);
    expect(nameIn(plain)).toBeUndefined();
  });

  it('a damaged name is dropped, the result stays', () => {
    const link = linkFor('Alex');
    for (let i = link.lastIndexOf('.') + 1; i < link.length; i++) {
      const bad = link.slice(0, i) + (link[i] === 'A' ? 'B' : 'A') + link.slice(i + 1);
      expect(readShare(bad)).toEqual({ puzzle, result });
      expect(readShare(link.slice(0, i))).toEqual({ puzzle, result });
    }
    expect(readShare(`${linkFor()}.${'A'.repeat(500)}`)).toEqual({ puzzle, result });
  });

  it('cleanName keeps it to one short, harmless line', () => {
    expect(cleanName('  Al\n\tex  ')).toBe('Al ex');
    expect(cleanName('\u202eevil\u202c\u0000')).toBe('evil');
    expect([...cleanName('x'.repeat(500))]).toHaveLength(NAME_MAX);
    expect(cleanName('🧩'.repeat(500))).toBe('🧩'.repeat(NAME_MAX));
  });
});
