import type { Coord, PuzzleDef } from '../core/types';
import { textColorFor } from '../core/letters';
import { isPathConnected } from '../core/rules';
import type { Verdict } from '../core/hint';
import { type Fx, fxPosition } from './fx';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface RenderOptions {
  letters?: boolean;
}

/**
 * SVG units per cell. Kept large on purpose: WebKit mis-positions text with
 * tiny font sizes (e.g. 0.42 units), which pushed letters off-centre.
 */
const U = 100;
const FONT = 0.42 * U;
/** Baseline offset that centres capital letters vertically (cap height ≈ 0.7em). */
const BASELINE = 0.35 * FONT;

/** Path stroke width in cells. */
const LINE = 0.6;
/** Opacity of a path that is not connected yet. */
const UNFINISHED_OPACITY = 0.6;

const cx = (c: Coord, size: number) => ((c % size) + 0.5) * U;
const cy = (c: Coord, size: number) => (Math.floor(c / size) + 0.5) * U;

/** Hint colours (SPEC §2.14). */
const HINT_GREEN = '#16a34a';
const HINT_RED = '#dc2626';
/** Diagonal red and white stripes for incorrect connections. */
const HINT_STRIPES =
  `<defs><pattern id="hint-wrong" width="${0.25 * U}" height="${0.25 * U}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
  `<rect width="${0.25 * U}" height="${0.25 * U}" fill="#fff"/><rect width="${0.125 * U}" height="${0.25 * U}" fill="${HINT_RED}"/>` +
  '</pattern></defs>';

/** Static grid layer (drawn once per puzzle). */
function gridMarkup(size: number): string {
  let d = '';
  const S = size * U;
  for (let i = 1; i < size; i++) d += `M${i * U} 0V${S}M0 ${i * U}H${S}`;
  return (
    `<path class="grid" d="${d}"/>` +
    `<rect class="frame" x="0" y="0" width="${S}" height="${S}" rx="${0.08 * U}"/>`
  );
}

function lineMarkup(pts: string[], color: string, width: number, connected: boolean): string {
  const opacity = connected ? '' : ` opacity="${UNFINISHED_OPACITY}"`;
  return `<polyline points="${pts.join(' ')}" stroke="${color}" stroke-width="${width * U}"${opacity}/>`;
}

/** Ringed dot on the loose end of an unfinished path. */
const headMarkup = (x: number, y: number, color: string) =>
  `<circle class="head" cx="${x}" cy="${y}" r="${0.3 * U}" fill="${color}"/>`;

function pathsMarkup(puzzle: PuzzleDef, paths: Coord[][], width: number, heads: boolean): string {
  const { size, pairs } = puzzle;
  let out = '';
  paths.forEach((path, i) => {
    if (path.length < 2) return;
    const connected = isPathConnected(puzzle, i, path);
    out += lineMarkup(path.map((c) => `${cx(c, size)},${cy(c, size)}`), pairs[i].color, width, connected);
    const end = path[path.length - 1];
    if (heads && !connected) out += headMarkup(cx(end, size), cy(end, size), pairs[i].color);
  });
  return `<g class="paths">${out}</g>`;
}

function endpointsMarkup(puzzle: PuzzleDef, letters: boolean): string {
  const { size, pairs } = puzzle;
  let out = '';
  for (const p of pairs) {
    for (const c of [p.a, p.b]) {
      const x = cx(c, size);
      const y = cy(c, size);
      out += `<circle cx="${x}" cy="${y}" r="${(letters ? 0.36 : 0.32) * U}" fill="${p.color}"/>`;
      if (letters) {
        out +=
          `<text x="${x}" y="${y + BASELINE}" font-size="${FONT}" text-anchor="middle" ` +
          `fill="${textColorFor(p.color)}">${p.letter}</text>`;
      }
    }
  }
  return `<g class="ends">${out}</g>`;
}

export function createBoardSvg(cls = 'board'): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', cls);
  return svg;
}

/** Full render. Cheap enough (≤ 121 cells) to redo on every drag frame. */
export function renderBoard(svg: SVGSVGElement, puzzle: PuzzleDef, paths: Coord[][], opts: RenderOptions = {}): void {
  const letters = opts.letters ?? true;
  const { size } = puzzle;
  svg.setAttribute('viewBox', `0 0 ${size * U} ${size * U}`);
  svg.innerHTML =
    gridMarkup(size) +
    '<g class="fx-under"></g>' +
    pathsMarkup(puzzle, paths, letters ? LINE : 0.5, letters) +
    '<g class="hint"></g><g class="fx-over"></g>' +
    endpointsMarkup(puzzle, letters);
}

/**
 * Draw the running animations into their own layers, leaving the rest of the
 * board untouched. Call after renderBoard and on every animation frame.
 */
export function renderFx(svg: SVGSVGElement, puzzle: PuzzleDef, fxs: Fx[], now: number): void {
  const under = svg.querySelector('.fx-under');
  const over = svg.querySelector('.fx-over');
  if (!under || !over) return;
  const { size, pairs } = puzzle;
  let retracting = '';
  let bubbles = '';
  for (const fx of fxs) {
    const { color } = pairs[fx.pair];
    const pos = fxPosition(fx, now);
    const i = Math.min(Math.floor(pos), fx.path.length - 2);
    const f = pos - i;
    const a = fx.path[i];
    const b = fx.path[i + 1];
    const x = cx(a, size) + (cx(b, size) - cx(a, size)) * f;
    const y = cy(a, size) + (cy(b, size) - cy(a, size)) * f;
    if (fx.kind === 'bubble') {
      bubbles += `<circle cx="${x}" cy="${y}" r="${0.42 * U}" fill="${color}"/>`;
    } else {
      const pts = fx.path.slice(fx.to, i + 1).map((c) => `${cx(c, size)},${cy(c, size)}`);
      retracting += lineMarkup([...pts, `${x},${y}`], color, LINE, false) + headMarkup(x, y, color);
    }
  }
  under.innerHTML = retracting;
  over.innerHTML = bubbles;
}

/** Colour the judged paths over their own colour. Call after renderBoard and on every frame of the fade. */
export function renderHint(svg: SVGSVGElement, puzzle: PuzzleDef, paths: Coord[][], verdicts: Verdict[], opacity: number): void {
  const layer = svg.querySelector('.hint');
  if (!layer) return;
  let out = '';
  verdicts.forEach((v, i) => {
    if (!v) return;
    const pts = paths[i].map((c) => `${cx(c, puzzle.size)},${cy(c, puzzle.size)}`);
    out += lineMarkup(pts, v === 'correct' ? HINT_GREEN : 'url(#hint-wrong)', LINE, true);
  });
  layer.setAttribute('opacity', String(opacity));
  layer.innerHTML = out && HINT_STRIPES + out;
}

/** Map a client point to a cell, with a dead zone near cell edges (null = stay). */
export function cellAt(svg: SVGSVGElement, size: number, clientX: number, clientY: number, deadZone = 0.08): Coord | null {
  const r = svg.getBoundingClientRect();
  const fx = ((clientX - r.left) / r.width) * size;
  const fy = ((clientY - r.top) / r.height) * size;
  const col = Math.floor(fx);
  const row = Math.floor(fy);
  if (col < 0 || row < 0 || col >= size || row >= size) return null;
  const inX = fx - col;
  const inY = fy - row;
  if (inX < deadZone || inX > 1 - deadZone || inY < deadZone || inY > 1 - deadZone) return null;
  return row * size + col;
}
