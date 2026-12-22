import { type Coord, type Puzzle, type PuzzleDef, type Size, SIZES } from '../core/types';
import { NAME_MAX, type Shared, type SharedResult, cleanName, readShare, shareLink } from '../core/share';
import { checkPaths, solutionOf } from '../core/hint';
import { Board } from '../game/board';
import { Hint } from '../game/hint';
import { compareResults, resultOf } from '../game/versus';
import { Timer, formatTime } from '../game/timer';
import { PuzzleSource } from '../game/source';
import { idealMoves, isPerfect, scoreFor } from '../game/score';
import { LEGACY_KEY, type OpenedSave, Saver, browserKv } from '../storage/save';
import { type Progress, type SaveFile, emptySave, statsFor, totalPoints } from '../storage/store';
import { cellAt, createBoardSvg, renderBoard, renderFx, renderHint } from './board';
import { type Fx, createFx, fxDone } from './fx';
import { ICONS } from './icons';

/**
 * shared: a puzzle from a link, before it is started, or the form to paste one.
 * versus: my result against the friend's who shared the puzzle.
 */
type Screen = 'game' | 'archive' | 'stats' | 'shared' | 'versus';
/** loading: generating; play: in progress; solved: read-only solved view; replay(-done): unscored replay. */
type Mode = 'loading' | 'play' | 'solved' | 'replay' | 'replay-done';

interface Gesture {
  id: number;
  x0: number;
  y0: number;
  moved: boolean;
  drawing: boolean;
  /** Cell the finger went down on. */
  cell: Coord;
}

const TAP_SLOP_PX = 8;
/** Archive rows added at a time. */
const ARCHIVE_CHUNK = 30;
/** The confirm sheet ignores clicks for this long, so a double tap cannot answer it. */
const CONFIRM_GUARD_MS = 400;
const SAVE_WARNING = 'Progress can’t be saved right now. Storage may be full.';
const ARCHIVE_WARNING = 'Your archive couldn’t be opened. Close the app and open it again.';
const SOLVED_MSG = 'All pairs correctly connected. Fantastic!';
const PERFECT_MSG = 'Perfect game! Every pair in one move.';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const fmtPoints = (n: number) => n.toLocaleString('en-GB');

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Like h, but with markup, such as our own icons. Never pass text from a link or an input. */
function hi<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html: string): HTMLElementTagNameMap[K] {
  const el = h(tag, cls);
  el.innerHTML = html;
  return el;
}

const vibrate = (ms: number) => {
  try {
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (activation && !activation.hasBeenActive) return;
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
};

/** Links open in Safari on iOS, never in the home screen app, which has its own separate archive. */
const inIosBrowser = () =>
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) &&
  !matchMedia('(display-mode: standalone)').matches;

const dayLabel = (t: number, now = Date.now()) => {
  const d = new Date(t).toDateString();
  if (d === new Date(now).toDateString()) return 'Today';
  if (d === new Date(now - 86_400_000).toDateString()) return 'Yesterday';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

export class App {
  private data: SaveFile;
  private readonly saver: Saver;
  private readonly source: PuzzleSource;
  /** Shown in the status pill while progress cannot be saved or the archive could not be opened. */
  private saveWarning = '';

  private screen: Screen = 'game';
  private mode: Mode = 'loading';
  private puzzle: Puzzle | null = null;
  private board: Board | null = null;
  private timer = new Timer();
  private replayMs = 0;
  private replayMoves = 0;
  private gesture: Gesture | null = null;
  private renderQueued = false;
  private fxs: Fx[] = [];
  private fxRunning = false;
  /** The hint on screen, if any. */
  private hint: Hint | null = null;
  private replayHints = 0;
  /** Solution of the puzzle the last hint was for. */
  private solution: { id: string; paths: Coord[][] } | null = null;
  private archiveFilter: Size | 'all' = 'all';
  private statsSize: Size;

  // Game screen elements
  private gameEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private svg!: SVGSVGElement;
  private sizeBtns = new Map<Size, HTMLButtonElement>();
  private newBtn!: HTMLButtonElement;
  private resultsBtn!: HTMLButtonElement;
  private hintBtn!: HTMLButtonElement;
  private hintNote!: HTMLElement;
  private hintBox!: HTMLElement;
  private solvedRow!: HTMLElement;
  private replayBtn!: HTMLButtonElement;
  private archiveEl!: HTMLElement;
  private statsEl!: HTMLElement;
  private sharedEl!: HTMLElement;
  private versusEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private toastTimer = 0;
  /** Adds archive rows while scrolling. */
  private archiveObserver: IntersectionObserver | null = null;
  private sheetEl: HTMLElement | null = null;
  /** The "start a new puzzle?" sheet is open (timer paused). */
  private confirming = false;

  constructor(private readonly root: HTMLElement, save: OpenedSave) {
    this.data = save.data;
    this.statsSize = this.data.selectedSize;
    const archiveWarning = save.archiveMissing ? ARCHIVE_WARNING : '';
    this.saveWarning = archiveWarning;
    this.saver = new Saver(
      () => this.data,
      save.backend,
      browserKv,
      (ok) => {
        const warning = ok ? archiveWarning : SAVE_WARNING;
        if (warning === this.saveWarning) return;
        this.saveWarning = warning;
        this.updateChrome();
      },
      save.fallbackKey,
    );
    save.pending.forEach((id) => this.saver.touch(id));
    this.source = new PuzzleSource(() => this.data, () => this.saver.schedule());
    this.buildGame();
    this.archiveEl = h('section', 'screen');
    this.statsEl = h('section', 'screen');
    this.sharedEl = h('section', 'screen shared');
    this.versusEl = h('section', 'screen versus');
    this.toastEl = h('div', 'toast');
    this.toastEl.setAttribute('role', 'status');
    root.append(this.gameEl, this.archiveEl, this.statsEl, this.sharedEl, this.versusEl, this.toastEl);
    this.bindGlobal();
    this.showScreen('game');

    const cur = this.data.current ? this.data.puzzles[this.data.current] : undefined;
    if (cur) this.openPuzzle(cur);
    else if (!this.hasLink()) void this.newPuzzle();
    this.openLink();
    window.addEventListener('hashchange', () => this.openLink());
    this.source.topUp(this.data.selectedSize);
    setInterval(() => this.updateTimer(), 250);
  }

  // ---------------------------------------------------------------- building

  private buildGame() {
    const el = h('section', 'screen game');
    const top = h('header', 'topbar');
    const archiveBtn = hi('button', 'icon-btn', ICONS.archive);
    archiveBtn.setAttribute('aria-label', 'Archive');
    archiveBtn.onclick = () => this.showScreen('archive');
    const statsBtn = hi('button', 'icon-btn', ICONS.stats);
    statsBtn.setAttribute('aria-label', 'Stats');
    statsBtn.onclick = () => this.showScreen('stats');
    top.append(archiveBtn, h('h1', '', 'Arukone'), statsBtn);

    this.timerEl = h('div', 'timer', '0:00');
    this.statusEl = h('div', 'status');

    const wrap = h('div', 'board-wrap');
    this.svg = createBoardSvg();
    wrap.append(this.svg);
    this.bindBoardInput();

    const sizes = h('div', 'sizes');
    sizes.append(h('span', 'sizes-label', 'New puzzle size'));
    const seg = h('div', 'segmented');
    seg.setAttribute('role', 'radiogroup');
    for (const s of SIZES) {
      const b = h('button', '', `${s}×${s}`);
      b.setAttribute('role', 'radio');
      b.onclick = () => this.selectSize(s);
      this.sizeBtns.set(s, b);
      seg.append(b);
    }
    sizes.append(seg);

    // One slot under the board: hint while playing, results and replay once solved.
    const slot = h('div', 'board-actions');
    this.hintBox = h('div', 'hint-box');
    this.hintBtn = hi('button', 'pill hint-btn', `${ICONS.bulb}Hint`);
    this.hintNote = h('div', 'hint-note');
    this.hintBox.append(this.hintBtn, this.hintNote);
    this.bindHintButton();
    this.solvedRow = h('div', 'pill-row');

    const foot = h('footer', 'actions');
    this.newBtn = h('button', 'pill', 'New puzzle');
    this.newBtn.onclick = () => this.requestNewPuzzle();
    this.resultsBtn = h('button', 'pill', 'Show results');
    this.resultsBtn.onclick = () => this.showResults();
    this.replayBtn = h('button', 'pill', 'Replay');
    this.replayBtn.onclick = () => this.puzzle && this.openPuzzle(this.puzzle, true);
    const shareBtn = hi('button', 'pill share-btn', ICONS.share);
    shareBtn.setAttribute('aria-label', 'Share puzzle');
    shareBtn.onclick = () => void this.sharePuzzle();
    this.solvedRow.append(this.resultsBtn, this.replayBtn, shareBtn);
    slot.append(this.hintBox, this.solvedRow);
    foot.append(this.newBtn);

    el.append(top, this.timerEl, this.statusEl, wrap, slot, sizes, foot);
    this.gameEl = el;
  }

  private bindHintButton() {
    const btn = this.hintBtn;
    let pointer = -1;
    const release = () => this.hint?.release(performance.now());
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      pointer = e.pointerId;
      this.showHint();
    });
    // On window: the finger may slide off the button, or the button may get disabled meanwhile.
    for (const type of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(type, (e) => {
        if (e.pointerId === pointer) release();
      });
    }
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!e.repeat) this.showHint();
    });
    btn.addEventListener('keyup', release);
    btn.addEventListener('blur', release);
    // Screen readers send a click without pointer or key events.
    btn.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      this.showHint();
      release();
    });
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindGlobal() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.timer.pause();
        this.persist();
        void this.saver.flush();
      } else {
        this.resumeTimer();
      }
    });
    window.addEventListener('pagehide', () => {
      this.persist();
      void this.saver.flush();
    });
    // iOS: block pinch-zoom gestures.
    document.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  private bindBoardInput() {
    const svg = this.svg;
    svg.addEventListener('pointerdown', (e) => {
      if (!this.board || (this.mode !== 'play' && this.mode !== 'replay') || this.gesture) return;
      const c = cellAt(svg, this.board.size, e.clientX, e.clientY, 0);
      if (c === null) return;
      e.preventDefault();
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        /* capture unsupported for this pointer; moves still arrive while over the board */
      }
      this.board.beginMove();
      const r = this.board.press(c);
      this.gesture = { id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, drawing: r !== 'none', cell: c };
      if (r !== 'none') this.afterStroke(e.pointerId, r === 'connected');
    });
    svg.addEventListener('pointermove', (e) => {
      const g = this.gesture;
      if (!g || g.id !== e.pointerId || !this.board) return;
      if (!g.moved && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > TAP_SLOP_PX) g.moved = true;
      if (!g.drawing) return;
      const c = cellAt(svg, this.board.size, e.clientX, e.clientY);
      if (c === null) return;
      const r = this.board.moveTo(c);
      if (r !== 'none') this.afterStroke(e.pointerId, r === 'connected');
    });
    const up = (e: PointerEvent, cancel: boolean) => {
      if (this.gesture?.id === e.pointerId) this.finishGesture(e.pointerId, cancel);
    };
    svg.addEventListener('pointerup', (e) => up(e, false));
    svg.addEventListener('pointercancel', (e) => up(e, true));
  }

  /** Show what the current stroke just did to the board. */
  private afterStroke(pointerId: number, connected: boolean) {
    const board = this.board!;
    this.playDiscarded();
    this.queueRender();
    if (!connected) return;
    vibrate(10);
    this.playFx('bubble', board.drawing, board.paths[board.drawing]);
    if (board.isSolved()) this.finishGesture(pointerId, false);
  }

  private playDiscarded() {
    for (const d of this.board!.takeDiscarded()) this.playFx('retract', d.pair, d.path, d.to);
  }

  private finishGesture(pointerId: number, cancel: boolean) {
    const g = this.gesture;
    const board = this.board;
    this.gesture = null;
    if (!g || !board) return;
    try {
      if (this.svg.hasPointerCapture(pointerId)) this.svg.releasePointerCapture(pointerId);
    } catch {
      /* ignore */
    }
    if (g.drawing) board.end();
    else if (!cancel && !g.moved) board.tap(g.cell);
    this.playDiscarded();
    board.commitMove();
    this.updateChrome();
    this.queueRender();
    this.persist();
    if (board.isSolved()) this.onSolved();
  }

  // ---------------------------------------------------------------- hint

  private hasConnection(): boolean {
    return !!this.board?.paths.some((_, i) => this.board!.isConnected(i));
  }

  /** Colour every connection by whether it is correct. Costs points, so it is saved at once. */
  private showHint() {
    const { puzzle, board } = this;
    if (!puzzle || !board || (this.mode !== 'play' && this.mode !== 'replay') || !this.hasConnection()) return;
    if (this.solution?.id !== puzzle.id) this.solution = { id: puzzle.id, paths: solutionOf(puzzle) };
    const running = this.hint !== null;
    this.hint = new Hint(checkPaths(puzzle, this.solution.paths, board.paths), board.paths, performance.now());
    vibrate(10);
    if (this.mode === 'play') {
      const prog = this.progressOf(puzzle.id);
      prog.hints = (prog.hints ?? 0) + 1;
      this.persist();
      void this.saver.flush();
    } else this.replayHints++;
    this.updateChrome();
    this.drawHint();
    if (running) return;
    const tick = () => {
      this.drawHint();
      if (this.hint) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private drawHint() {
    const { hint, puzzle, board } = this;
    if (!hint || !puzzle || !board) return;
    const opacity = hint.opacity(performance.now());
    renderHint(this.svg, puzzle, board.paths, hint.verdictsFor(board.paths), opacity);
    if (opacity > 0) return;
    this.hint = null;
    this.updateChrome();
  }

  // ---------------------------------------------------------------- game flow

  /** Progress of a puzzle, to be changed: it is marked for saving. */
  private progressOf(id: string): Progress {
    this.saver.touch(id);
    return (this.data.progress[id] ??= { puzzleId: id, paths: [], elapsedMs: 0, updatedAt: Date.now() });
  }

  /** Save the in-progress puzzle (not replays). */
  private persist() {
    if (this.mode !== 'play' || !this.puzzle || !this.board) return;
    const prog = this.progressOf(this.puzzle.id);
    prog.paths = this.board.paths.map((p) => p.slice());
    prog.elapsedMs = this.timer.ms;
    prog.moves = this.board.moves ?? undefined;
    prog.updatedAt = Date.now();
    this.saver.schedule();
  }

  private openPuzzle(puzzle: Puzzle, replay = false) {
    this.persist();
    this.timer.pause();
    this.closeSheet();
    this.hint = null;
    this.puzzle = puzzle;
    this.data.current = puzzle.id;
    const prog = this.progressOf(puzzle.id);
    if (replay) {
      this.board = new Board(puzzle);
      this.timer = new Timer(0);
      this.mode = 'replay';
      this.replayHints = 0;
    } else if (prog.solveTimeMs !== undefined) {
      this.board = new Board(puzzle, prog.paths, prog.moves ?? null);
      this.timer = new Timer(prog.solveTimeMs);
      this.mode = 'solved';
    } else {
      // Progress from before move counting: only trackable if nothing was drawn yet.
      const moves = prog.moves ?? (prog.paths.every((p) => !p?.length) ? 0 : null);
      this.board = new Board(puzzle, prog.paths, moves);
      this.timer = new Timer(prog.elapsedMs);
      this.mode = 'play';
    }
    this.svg.classList.remove('solved');
    this.fxs = [];
    this.saver.schedule();
    this.resumeTimer();
    this.renderNow();
    this.updateChrome();
  }

  /** "New puzzle" button: asks first unless the puzzle on screen is finished. */
  private requestNewPuzzle() {
    if (this.puzzle && (this.mode === 'play' || this.mode === 'replay')) this.showConfirmNew();
    else void this.newPuzzle();
  }

  private generating = false;

  private async newPuzzle() {
    if (this.generating) return;
    this.generating = true;
    this.persist();
    this.timer.pause();
    this.closeSheet();
    const prevMode = this.mode;
    this.mode = 'loading';
    this.updateChrome();
    const size = this.data.selectedSize;
    let def;
    try {
      def = await this.source.take(size);
    } catch {
      this.mode = prevMode;
      this.generating = false;
      this.updateChrome();
      return;
    }
    this.generating = false;
    if (this.mode !== 'loading') {
      // Another puzzle was opened meanwhile: keep this one for later.
      (this.data.queue[size] ??= []).unshift(def);
      return;
    }
    this.openPuzzle(this.addPuzzle(def));
  }

  /** Put a new puzzle into the archive. */
  private addPuzzle(def: PuzzleDef): Puzzle {
    const puzzle: Puzzle = { ...def, number: ++this.data.counter, createdAt: Date.now() };
    this.saver.touch(puzzle.id);
    this.data.puzzles[puzzle.id] = puzzle;
    this.data.progress[puzzle.id] = { puzzleId: puzzle.id, paths: [], elapsedMs: 0, moves: 0, updatedAt: Date.now() };
    return puzzle;
  }

  private onSolved() {
    if (!this.puzzle || !this.board) return;
    this.timer.pause();
    this.hint = null;
    if (this.mode === 'play') {
      const prog = this.progressOf(this.puzzle.id);
      prog.paths = this.board.paths.map((p) => p.slice());
      prog.elapsedMs = this.timer.ms;
      prog.solveTimeMs = this.timer.ms;
      prog.solvedAt = Date.now();
      prog.moves = this.board.moves ?? undefined;
      prog.perfect = isPerfect(prog.moves, this.puzzle.pairs.length);
      prog.points = scoreFor(this.puzzle.size, prog.solveTimeMs, prog.perfect, !!prog.hints).total;
      this.mode = 'solved';
      void this.saver.flush();
    } else if (this.mode === 'replay') {
      this.replayMs = this.timer.ms;
      this.replayMoves = this.board.moves ?? 0;
      this.mode = 'replay-done';
    } else return;
    vibrate(30);
    this.svg.classList.remove('solved');
    void this.svg.getBoundingClientRect();
    this.svg.classList.add('solved');
    this.updateChrome();
    this.updateTimer();
    setTimeout(() => {
      if (this.screen !== 'game') return;
      if (this.mode === 'solved' && this.puzzle?.challenge) this.showVersus();
      else if (this.mode === 'solved' || this.mode === 'replay-done') this.showResults();
    }, 900);
  }

  private resumeTimer() {
    if (this.confirming) return;
    if (!document.hidden && this.screen === 'game' && (this.mode === 'play' || this.mode === 'replay')) this.timer.start();
  }

  private selectSize(s: Size) {
    this.data.selectedSize = s;
    this.saver.schedule();
    this.source.topUp(s);
    this.updateChrome();
  }

  // ---------------------------------------------------------------- rendering

  private queueRender() {
    if (this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      this.renderQueued = false;
      this.renderNow();
    });
  }

  private renderNow() {
    if (this.puzzle && this.board) {
      renderBoard(this.svg, this.puzzle, this.board.paths);
      this.drawFx();
      this.drawHint();
    } else this.svg.innerHTML = '';
  }

  private playFx(kind: Fx['kind'], pair: number, path: Coord[], to = 0) {
    if (path.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.fxs = this.fxs.filter((f) => f.pair !== pair);
    this.fxs.push(createFx(kind, pair, path, performance.now(), to));
    if (this.fxRunning) return;
    this.fxRunning = true;
    const tick = () => {
      this.drawFx();
      if (this.fxs.length) requestAnimationFrame(tick);
      else this.fxRunning = false;
    };
    requestAnimationFrame(tick);
  }

  /** Drop finished or outdated animations and draw the rest. */
  private drawFx() {
    const { puzzle, board } = this;
    if (!puzzle || !board) {
      this.fxs = [];
      return;
    }
    const now = performance.now();
    this.fxs = this.fxs.filter((f) => !fxDone(f, now) && (f.kind === 'retract' || board.isConnected(f.pair)));
    renderFx(this.svg, puzzle, this.fxs, now);
  }

  private updateTimer() {
    const ms = this.mode === 'replay-done' ? this.replayMs : this.timer.ms;
    const text = this.mode === 'loading' && !this.puzzle ? '0:00' : formatTime(ms);
    if (this.timerEl.textContent !== text) this.timerEl.textContent = text;
  }

  private updateChrome() {
    const m = this.mode;
    const solved = m === 'solved' || m === 'replay-done';
    let status = '';
    let cls = 'status';
    if (m === 'loading') {
      status = '<span class="spinner"></span>Generating puzzle…';
      cls += ' muted';
    } else if (solved) {
      status = this.solvedPerfect() ? PERFECT_MSG : SOLVED_MSG;
    } else if (this.hint) {
      status = this.hint.anyWrong ? 'Tap incorrect lines to remove them' : 'All connections so far are correct';
    } else if (m === 'replay') {
      status = `Replay of #${this.puzzle?.number} · ${plural(this.board?.moves ?? 0, 'move')}`;
      cls += ' muted';
    } else if (this.puzzle) {
      const moves = this.board?.moves ?? null;
      status = `#${this.puzzle.number} · ${this.puzzle.size}×${this.puzzle.size} · ${this.puzzle.pairs.length} pairs`;
      if (moves !== null) status += ` · ${plural(moves, 'move')}`;
      cls += ' muted';
    }
    if (this.saveWarning && m !== 'loading') {
      status = this.saveWarning;
      cls = 'status warning';
    }
    this.statusEl.className = cls;
    this.statusEl.innerHTML = status;
    this.gameEl.classList.toggle('is-loading', m === 'loading');
    this.newBtn.disabled = m === 'loading';
    this.hintBox.hidden = solved;
    this.solvedRow.hidden = !solved;
    this.hintBtn.disabled = m === 'loading' || !this.hasConnection();
    const hinted = m === 'play' && this.puzzle && this.data.progress[this.puzzle.id]?.hints;
    const cost = m === 'replay' ? '' : hinted ? 'Hint used: half points · ' : 'Costs half your points · ';
    this.hintNote.textContent = `${cost}${cost ? 'h' : 'H'}old to keep it showing`;
    for (const [s, b] of this.sizeBtns) {
      const on = s === this.data.selectedSize;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    this.updateTimer();
  }

  /** Whether the solved game on screen (original or replay) was perfect. */
  private solvedPerfect(): boolean {
    if (!this.puzzle) return false;
    if (this.mode === 'replay-done') return isPerfect(this.replayMoves, this.puzzle.pairs.length);
    return this.mode === 'solved' && !!this.data.progress[this.puzzle.id]?.perfect;
  }

  // ---------------------------------------------------------------- screens

  private showScreen(s: Screen) {
    const from = this.screen;
    if (from === 'shared' && s !== 'shared') this.clearLink();
    if (this.screen === 'game' && s !== 'game') {
      this.persist();
      this.timer.pause();
    }
    this.closeSheet();
    this.screen = s;
    this.gameEl.hidden = s !== 'game';
    this.archiveEl.hidden = s !== 'archive';
    this.statsEl.hidden = s !== 'stats';
    this.sharedEl.hidden = s !== 'shared';
    this.versusEl.hidden = s !== 'versus';
    if (s === 'archive') this.renderArchive();
    else this.clearArchive();
    if (s === 'stats') this.renderStats();
    if (s === 'game') {
      if (!this.puzzle && from !== 'game') void this.newPuzzle();
      else this.resumeTimer();
    }
  }

  private subHeader(title: string, action?: HTMLElement): HTMLElement {
    const top = h('header', 'topbar');
    const back = hi('button', 'icon-btn', ICONS.back);
    back.setAttribute('aria-label', 'Back');
    back.onclick = () => this.showScreen('game');
    top.append(back, h('h1', '', title), action ?? h('span', 'icon-btn spacer'));
    return top;
  }

  private chips<T extends string | number>(options: [T, string][], active: T, onPick: (v: T) => void): HTMLElement {
    const seg = h('div', 'segmented');
    for (const [v, label] of options) {
      const b = h('button', v === active ? 'on' : '', label);
      b.onclick = () => onPick(v);
      seg.append(b);
    }
    return seg;
  }

  // ---------------------------------------------------------------- sharing

  private async sharePuzzle() {
    const { puzzle } = this;
    if (!puzzle) return;
    if (this.data.playerName === undefined) {
      this.askName(true);
      return;
    }
    const result = resultOf(this.data.progress[puzzle.id], this.data.playerName);
    await this.share(shareLink(new URL(import.meta.env.BASE_URL, location.href).href, puzzle, result));
  }

  /** The system's share menu (WhatsApp, Instagram, Copy…), or just copy where there is none. */
  private async share(url: string) {
    if (!navigator.share) return this.copy(url);
    try {
      // Only the link: with a text, "Copy" in the menu may copy both.
      await navigator.share({ url });
    } catch (e) {
      // AbortError: menu closed without sharing. InvalidStateError: menu already open (double tap).
      const name = e instanceof DOMException ? e.name : '';
      if (name !== 'AbortError' && name !== 'InvalidStateError') await this.copy(url);
    }
  }

  /** Ask for the name friends see: before the first share, or to change it later. */
  private askName(sharing: boolean) {
    this.closeSheet();
    const sheet = this.createSheet();
    const title = sharing ? 'What should friends see?' : 'Your name';
    sheet.setAttribute('aria-label', title);
    const form = h('form', 'name-form');
    const input = h('input', 'text-input');
    input.placeholder = 'Name or nickname';
    input.setAttribute('aria-label', 'Name or nickname');
    input.value = this.data.playerName ?? '';
    input.maxLength = NAME_MAX;
    input.setAttribute('autocomplete', 'nickname');
    input.spellcheck = false;
    input.enterKeyHint = 'done';
    const save = h('button', 'pill primary', sharing ? 'Save and share' : 'Save');
    const other = h('button', 'pill', sharing ? 'Share without a name' : 'Cancel');
    other.type = 'button';
    const done = (name: string) => {
      this.data.playerName = cleanName(name);
      void this.saver.flush();
      this.dismissSheet();
      if (this.screen === 'stats') this.renderStats();
      if (this.screen === 'versus') this.showVersus();
      if (sharing) void this.sharePuzzle();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      done(input.value);
    };
    other.onclick = () => (sharing ? done('') : this.dismissSheet());
    form.append(input, save, other);
    sheet.append(
      h('div', 'sheet-title', title),
      h('p', 'sheet-text', 'Your name is added to the links you share, next to your result. Anyone with the link can see it.'),
      form,
    );
    // At the top, where the keyboard can't cover it.
    this.openSheet(sheet).classList.add('top');
    input.focus();
  }

  private async copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      this.toast('Link copied');
    } catch {
      // Clipboard blocked, or not on HTTPS: show the link to copy by hand.
      window.prompt('Copy this link:', link);
    }
  }

  private toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), 1800);
  }

  private hasLink = () => location.hash.startsWith('#p=');

  /** The link stays in the address bar until it is answered, so a reload does not lose it. */
  private clearLink() {
    if (this.hasLink()) history.replaceState(null, '', location.pathname + location.search);
  }

  /** The app was opened with a shared puzzle: show it, but don't start it. */
  private openLink() {
    if (!this.hasLink()) return;
    const share = readShare(location.hash);
    this.showScreen('shared');
    if (share) this.renderShared(share);
    else this.renderBrokenLink();
  }

  private showImport() {
    this.showScreen('shared');
    const body = this.sharedBody('Import puzzle');
    const form = h('form', 'import-form');
    const input = h('input', 'text-input import-input');
    input.placeholder = 'Paste link here';
    input.setAttribute('aria-label', 'Link to a shared puzzle');
    input.autocomplete = 'off';
    input.autocapitalize = 'off';
    input.spellcheck = false;
    const error = h('div', 'import-error');
    error.setAttribute('role', 'alert');
    const open = h('button', 'pill primary', 'Open puzzle');
    form.append(input, error, open);
    form.onsubmit = (e) => {
      e.preventDefault();
      const share = readShare(input.value);
      if (share) this.renderShared(share);
      else error.textContent = input.value.trim() ? 'This is not a complete Arukone link.' : 'Paste a link first.';
    };
    input.oninput = () => (error.textContent = '');
    body.append(h('p', 'shared-text', 'Paste the link a friend sent you.'), form);
    input.focus();
  }

  private sharedBody(title: string): HTMLElement {
    const body = h('div', 'shared-body');
    this.sharedEl.replaceChildren(this.subHeader(title), body);
    return body;
  }

  /** Start screen of a shared puzzle. The board stays hidden, since the timer is not running yet. */
  private renderShared({ puzzle: def, result }: Shared) {
    const body = this.sharedBody('Shared puzzle');
    const known = this.data.puzzles[def.id];
    const mine = known && resultOf(this.data.progress[def.id]);
    const solvedIn = mine?.timeMs;
    // My own link, opened again: nothing to compare.
    const challenge = result && result.timeMs !== solvedIn ? result : undefined;
    const compare = mine && challenge;
    const friend = challenge?.name;
    body.append(
      h('div', 'shared-title', `${def.size}×${def.size}`),
      h('div', 'shared-meta', `${def.pairs.length} pairs`),
      h(
        'p',
        'shared-text',
        solvedIn !== undefined
          ? `You already solved this puzzle in ${formatTime(solvedIn)}.${compare ? ` See how ${friend ?? 'your friend'} did!` : ''}`
          : known
            ? `You already started this puzzle.${challenge ? ` Solve it to see how you compare with ${friend ?? 'your friend'}.` : ''}`
            : challenge
              ? `${friend ?? 'A friend'} solved this puzzle. Solve it too and see how you compare! The timer starts when you press Play.`
              : 'A friend sent you this puzzle. The timer starts when you press Play.',
      ),
    );
    const play = h('button', 'pill primary', compare ? 'Compare results' : solvedIn !== undefined ? 'Show puzzle' : known ? 'Continue' : 'Play');
    play.onclick = () => {
      const puzzle = this.data.puzzles[def.id] ?? this.addPuzzle(def);
      if (challenge) {
        puzzle.challenge = challenge;
        this.saver.touch(puzzle.id);
      }
      this.jumpTo(puzzle);
      if (compare) this.showVersus();
    };
    body.append(play);
    if (!inIosBrowser()) return;
    const box = h('div', 'shared-app');
    const copy = h('button', 'pill', 'Copy link');
    copy.onclick = () => void this.copy(shareLink(location.href, def, result));
    box.append(
      h('strong', '', 'Arukone on your home screen?'),
      h('p', '', 'To play it there, copy the link, open the app, go to the archive and tap the import button at the top right.'),
      copy,
    );
    body.append(box);
  }

  /** Full-screen comparison with the friend who shared the puzzle. Made to be screenshotted. */
  private showVersus() {
    const { puzzle } = this;
    const friend = puzzle?.challenge;
    const me = puzzle && resultOf(this.data.progress[puzzle.id]);
    if (!puzzle || !friend || !me) return;
    this.showScreen('versus');
    const c = compareResults(me, friend);
    const myName = this.data.playerName || 'You';
    const friendName = friend.name ?? 'Your friend';
    const won = (side: number, value: number) => (value === side ? ' won' : '');

    const body = h('div', 'versus-body');
    // Letters only: a screenshot must not give the solution away.
    const board = createBoardSvg('thumb versus-board');
    renderBoard(board, puzzle, []);
    const margin =
      c.winner && c.points
        ? `by ${plural(Math.abs(me.points! - friend.points!), 'point')}`
        : c.winner
          ? `${formatTime(Math.abs(Math.floor(me.timeMs / 1000) - Math.floor(friend.timeMs / 1000)) * 1000)} faster`
          : 'Same points, same time';
    const title = h('div', 'versus-title');
    title.append(
      h('h2', '', c.winner ? `${c.winner > 0 ? myName : friendName} won!` : 'It’s a tie!'),
      h('p', '', margin),
    );

    const players = h('div', 'versus-players');
    const player = (name: string, r: SharedResult, side: number) => {
      const card = h('div', `versus-player${won(side, c.winner)}`);
      card.append(h('div', 'versus-name', name), h('div', 'versus-time', formatTime(r.timeMs)));
      card.append(h('div', 'versus-star', r.perfect ? '★ Perfect game' : ''));
      return card;
    };
    players.append(player(myName, me, 1), player(friendName, friend, -1));

    const rows = h('div', 'versus-rows');
    const row = (label: string, mine: string, theirs: string, better: number) => {
      const el = h('div', 'versus-row');
      el.append(h('strong', won(1, better), mine), h('span', '', label), h('strong', won(-1, better), theirs));
      rows.append(el);
    };
    const show = (n: number | undefined, f: (n: number) => string = String) => (n === undefined ? '–' : f(n));
    const ideal = idealMoves(puzzle.pairs.length);
    row('Points', show(me.points, fmtPoints), show(friend.points, fmtPoints), c.points);
    row(`Moves (ideal ${ideal})`, show(me.moves), show(friend.moves), c.moves);
    row('Hint', me.hinted ? 'Used' : 'None', friend.hinted ? 'Used' : 'None', c.hint);

    body.append(board, h('div', 'versus-meta', `${puzzle.size}×${puzzle.size} · ${puzzle.pairs.length} pairs`), title, players, rows);

    const next = h('button', 'pill primary', 'New puzzle');
    next.onclick = () => {
      this.showScreen('game');
      void this.newPuzzle();
    };
    const share = h('button', 'pill', 'Share my result');
    share.onclick = () => void this.sharePuzzle();
    const actions = h('div', 'actions');
    const buttons = h('div', 'pill-row');
    buttons.append(share, next);
    actions.append(buttons);
    this.versusEl.replaceChildren(this.subHeader('Arukone'), body, actions);
  }

  private renderBrokenLink() {
    const body = this.sharedBody('Shared puzzle');
    const ok = h('button', 'pill primary', 'Continue to Arukone');
    ok.onclick = () => this.showScreen('game');
    body.append(h('p', 'shared-text', 'This link is incomplete or damaged. Ask your friend to send it again.'), ok);
  }

  private clearArchive() {
    this.archiveObserver?.disconnect();
    this.archiveObserver = null;
    this.archiveEl.innerHTML = '';
  }

  private renderArchive() {
    const el = this.archiveEl;
    this.clearArchive();
    el.className = 'screen archive';
    const importBtn = hi('button', 'icon-btn', ICONS.import);
    importBtn.setAttribute('aria-label', 'Import a shared puzzle');
    importBtn.onclick = () => this.showImport();
    el.append(this.subHeader('Archive', importBtn));
    const filterOpts: [Size | 'all', string][] = [['all', 'All'], ...SIZES.map((s) => [s, `${s}×${s}`] as [Size, string])];
    const filters = h('div', 'filters');
    filters.append(
      this.chips(filterOpts, this.archiveFilter, (v) => {
        this.archiveFilter = v;
        this.renderArchive();
      }),
    );
    el.append(filters);

    const list = h('div', 'list');
    const puzzles = Object.values(this.data.puzzles)
      .filter((p) => this.archiveFilter === 'all' || p.size === this.archiveFilter)
      .sort((a, b) => b.createdAt - a.createdAt);
    if (!puzzles.length) list.append(h('p', 'empty', 'No puzzles yet.'));
    el.append(list);

    // Thousands of rows would block the UI for seconds, so only build what is about to be seen.
    let shown = 0;
    let lastDay = '';
    const more = h('div', 'list-more');
    list.append(more);
    const showMore = () => {
      const rows = document.createDocumentFragment();
      for (const p of puzzles.slice(shown, shown + ARCHIVE_CHUNK)) {
        const day = dayLabel(p.createdAt);
        if (day !== lastDay) {
          rows.append(h('h2', 'day', day));
          lastDay = day;
        }
        rows.append(this.archiveRow(p));
      }
      more.before(rows);
      shown += ARCHIVE_CHUNK;
      if (shown >= puzzles.length) more.remove();
    };
    showMore();
    if (shown >= puzzles.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.unobserve(more);
        showMore();
        // Observing again reports the new position, so chunks keep coming until the view is filled.
        if (more.isConnected) observer.observe(more);
      },
      { root: list, rootMargin: '1200px 0px' },
    );
    observer.observe(more);
    this.archiveObserver = observer;
  }

  private archiveRow(p: Puzzle): HTMLElement {
    const prog = this.data.progress[p.id];
    const solved = prog?.solveTimeMs !== undefined;
    const row = h('div', 'row');
    const open = h('button', 'row-main');
    const thumb = createBoardSvg('thumb');
    renderBoard(thumb, p, prog?.paths ?? [], { letters: false });
    const info = h('div', 'row-info');
    info.append(h('div', 'row-title', `#${p.number} · ${p.size}×${p.size}`));
    const live = this.puzzle?.id === p.id && this.mode === 'play' ? this.timer.ms : (prog?.elapsedMs ?? 0);
    info.append(
      h(
        'div',
        solved ? 'row-sub ok' : 'row-sub',
        solved ? `✓ Solved in ${formatTime(prog!.solveTimeMs!)}` : `In progress · ${formatTime(live)}`,
      ),
    );
    if (solved && (prog!.perfect || prog!.points !== undefined)) {
      const extra = h('div', 'row-sub');
      if (prog!.perfect) extra.append(h('span', 'perfect-mark', '★ Perfect'));
      if (prog!.points !== undefined) extra.append(h('span', '', `${fmtPoints(prog!.points)} pts`));
      info.append(extra);
    }
    open.append(thumb, info);
    open.onclick = () => this.jumpTo(p);
    const del = hi('button', 'icon-btn del', ICONS.trash);
    del.setAttribute('aria-label', `Delete puzzle #${p.number}`);
    del.onclick = () => {
      if (!confirm(`Delete puzzle #${p.number}? This cannot be undone.`)) return;
      this.saver.touch(p.id);
      delete this.data.puzzles[p.id];
      delete this.data.progress[p.id];
      if (this.puzzle?.id === p.id) {
        this.puzzle = null;
        this.board = null;
        this.data.current = undefined;
        this.mode = 'play';
        this.renderNow();
      }
      void this.saver.flush();
      this.renderArchive();
    };
    row.append(open, del);
    return row;
  }

  /** Open a puzzle from the archive or stats and show it. */
  private jumpTo(p: Puzzle) {
    this.openPuzzle(p);
    this.showScreen('game');
  }

  private renderStats() {
    const el = this.statsEl;
    el.innerHTML = '';
    el.className = 'screen stats';
    el.append(this.subHeader('Stats'));
    const tabs = h('div', 'filters');
    tabs.append(
      this.chips(
        SIZES.map((s) => [s, `${s}×${s}`] as [Size, string]),
        this.statsSize,
        (v) => {
          this.statsSize = v;
          this.renderStats();
        },
      ),
    );
    el.append(tabs);

    const st = statsFor(this.data, this.statsSize);
    const total = h('div', 'points-total');
    total.append(h('strong', '', fmtPoints(totalPoints(this.data))), h('span', '', 'points, all sizes'));
    el.append(total);
    const tiles = h('div', 'tiles');
    const tile = (label: string, value: string) => {
      const t = h('div', 'tile');
      t.append(h('div', 'tile-value', value), h('div', 'tile-label', label));
      tiles.append(t);
    };
    tile('Solved', String(st.solved));
    tile('Solved today', String(st.solvedToday));
    tile('Best time', st.best !== undefined ? formatTime(st.best) : '–');
    tile('Average time', st.average !== undefined ? formatTime(st.average) : '–');
    tile('Perfect games', String(st.perfect));
    tile('Points', fmtPoints(st.points));
    el.append(tiles);

    const chart = h('div', 'chart');
    chart.append(h('h2', 'day', 'Recent times'));
    if (!st.recent.length) chart.append(h('p', 'empty', 'Solve a puzzle to see your times here.'));
    else {
      const bars = h('div', 'bars');
      const max = Math.max(...st.recent.map((r) => r.ms));
      for (const { id, ms: t } of st.recent) {
        const p = this.data.puzzles[id];
        const btn = h('button', 'bar-btn');
        btn.setAttribute('aria-label', `Open puzzle #${p.number}, solved in ${formatTime(t)}`);
        btn.title = `#${p.number} · ${formatTime(t)}`;
        btn.onclick = () => this.jumpTo(p);
        const b = h('div', 'bar');
        b.style.height = `${Math.max(4, (t / max) * 100)}%`;
        if (t === st.best) b.classList.add('best');
        btn.append(b);
        bars.append(btn);
      }
      chart.append(bars);
      chart.append(h('div', 'bars-caption', `Last ${st.recent.length} · longest ${formatTime(max)} · tap a bar to open the game`));
    }
    el.append(chart);

    const reset = h('button', 'pill danger', 'Reset all data');
    reset.onclick = () => {
      if (!confirm('Delete all puzzles, progress and stats? This cannot be undone.')) return;
      const size = this.data.selectedSize;
      Object.keys(this.data.puzzles).forEach((id) => this.saver.touch(id));
      browserKv.remove(LEGACY_KEY);
      this.data = emptySave();
      this.data.selectedSize = size;
      this.puzzle = null;
      this.board = null;
      this.mode = 'play';
      this.renderNow();
      void this.saver.flush();
      this.renderStats();
    };
    const foot = h('footer', 'actions');
    const nameRow = h('button', 'name-row');
    nameRow.append(h('span', '', 'Name for sharing'), h('strong', '', this.data.playerName || 'Not set'), h('span', 'name-edit', 'Change'));
    nameRow.onclick = () => this.askName(false);
    foot.append(nameRow, reset);
    el.append(foot);
  }

  // ---------------------------------------------------------------- results sheet

  private showResults() {
    if (!this.puzzle) return;
    this.closeSheet();
    const p = this.puzzle;
    const prog = this.data.progress[p.id];
    const isReplay = this.mode === 'replay-done';
    const time = isReplay ? this.replayMs : (prog?.solveTimeMs ?? 0);
    const st = statsFor(this.data, p.size);
    const newBest = !isReplay && st.solved > 1 && st.best === prog?.solveTimeMs;
    const moves = isReplay ? this.replayMoves : prog?.moves;
    const perfect = isPerfect(moves, p.pairs.length);
    const hinted = isReplay ? this.replayHints > 0 : !!prog?.hints;
    const score = isReplay ? undefined : scoreFor(p.size, time, perfect, hinted);

    const sheet = this.createSheet();
    sheet.append(h('div', 'sheet-time', formatTime(time)));
    const badges = h('div', 'badges');
    if (perfect) badges.append(h('div', 'badge perfect', '★ Perfect game'));
    if (hinted) badges.append(h('div', 'badge muted', 'Hint used'));
    if (newBest) badges.append(h('div', 'badge', 'New best!'));
    if (isReplay) badges.append(h('div', 'badge muted', 'Replay · not counted in stats'));
    if (badges.childElementCount) sheet.append(badges);
    // Points: the stored value is authoritative; score gives the breakdown.
    if (score && prog?.points !== undefined) {
      const pts = h('div', 'sheet-points');
      pts.append(h('strong', '', `+${fmtPoints(prog.points)}`), h('span', '', ' points'));
      const parts = [`${score.base} solve`, `${score.speed} speed`];
      if (score.perfectBonus) parts.push(`${score.perfectBonus} perfect`);
      pts.append(h('div', 'sheet-points-detail', parts.join(' + ') + (score.hintPenalty ? ` − ${score.hintPenalty} hint` : '')));
      sheet.append(pts);
    }
    const solvedAt = prog?.solvedAt ?? Date.now();
    sheet.append(
      h('div', 'sheet-meta', `Puzzle #${p.number} · ${p.size}×${p.size} · ${dayLabel(solvedAt)}`),
    );
    const sum = h('div', 'sheet-stats');
    const stat = (v: string, l: string) => {
      const d = h('div');
      d.append(h('strong', '', v), h('span', '', l));
      sum.append(d);
    };
    if (moves !== undefined) stat(`${moves} / ${idealMoves(p.pairs.length)}`, 'moves / ideal');
    stat(String(st.solved), `solved (${p.size}×${p.size})`);
    stat(st.best !== undefined ? formatTime(st.best) : '–', 'best time');
    if (isReplay && prog?.solveTimeMs !== undefined) stat(formatTime(prog.solveTimeMs), 'original time');
    sheet.append(sum);
    const actions = h('div', 'actions');
    const next = h('button', 'pill primary', 'New puzzle');
    next.onclick = () => void this.newPuzzle();
    const close = h('button', 'pill', 'Close');
    close.onclick = () => this.closeSheet();
    const share = h('button', 'pill', 'Share puzzle');
    share.onclick = () => void this.sharePuzzle();
    const row = h('div', 'pill-row');
    row.append(share, close);
    actions.append(next);
    if (!isReplay && p.challenge) {
      const versus = h('button', 'pill', `Compare with ${p.challenge.name ?? 'your friend'}`);
      versus.onclick = () => this.showVersus();
      actions.append(versus);
    }
    actions.append(row);
    sheet.append(actions);
    this.openSheet(sheet);
  }

  // ---------------------------------------------------------------- confirm sheet

  private showConfirmNew() {
    const p = this.puzzle;
    if (!p) return;
    this.closeSheet();
    this.confirming = true;
    this.timer.pause();
    this.persist();
    const size = this.data.selectedSize;
    const sheet = this.createSheet();
    sheet.setAttribute('aria-label', 'Start a new puzzle?');
    sheet.append(h('div', 'sheet-title', 'Start a new puzzle?'));
    sheet.append(
      h(
        'p',
        'sheet-text',
        this.mode === 'replay'
          ? `Your replay of puzzle #${p.number} isn’t finished and will be lost.`
          : `Puzzle #${p.number} isn’t finished. It stays in the archive, so you can continue it later.`,
      ),
    );
    const actions = h('div', 'actions');
    const keep = h('button', 'pill primary', 'Keep playing');
    keep.onclick = () => this.dismissSheet();
    const next = h('button', 'pill', `New ${size}×${size} puzzle`);
    next.onclick = () => void this.newPuzzle();
    actions.append(keep, next);
    sheet.append(actions);
    const back = this.openSheet(sheet);
    const openedAt = performance.now();
    back.addEventListener(
      'click',
      (e) => {
        if (performance.now() - openedAt < CONFIRM_GUARD_MS) e.stopImmediatePropagation();
      },
      true,
    );
    sheet.tabIndex = -1;
    sheet.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- sheets

  private createSheet(): HTMLElement {
    const sheet = h('div', 'sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.append(h('div', 'grabber'));
    return sheet;
  }

  /** Slide the sheet in over a backdrop; tapping the backdrop dismisses it. */
  private openSheet(sheet: HTMLElement): HTMLElement {
    const back = h('div', 'sheet-backdrop');
    back.addEventListener('click', (e) => {
      if (e.target === back) this.dismissSheet();
    });
    back.append(sheet);
    this.root.append(back);
    this.sheetEl = back;
    requestAnimationFrame(() => back.classList.add('open'));
    return back;
  }

  private closeSheet() {
    this.sheetEl?.remove();
    this.sheetEl = null;
    this.confirming = false;
  }

  /** Close the sheet and go on playing (if the game is still running). */
  private dismissSheet() {
    this.closeSheet();
    this.resumeTimer();
  }
}
