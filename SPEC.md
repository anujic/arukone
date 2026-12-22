# Arukone — Web App Specification (v0.3: moves, perfect games, points)

A mobile-first, installable web app for the Arukone path puzzle, visually modelled on the NZZ Arukone game. Puzzles are generated on the device, without limit, and every puzzle has exactly one solution.

---

## 1. Game Rules

### 1.1 Board
- A square grid of cells. The default is 9 × 9; other sizes can be chosen (§2.6).
- Some cells hold a **letter**. Each letter appears **exactly twice** on the board; together the two form a **pair**.
- Each pair has its own colour. The letter is shown inside a filled circle of that colour.
- Letters come from A–Z plus **Ä, Ö, Ü** (29 symbols).

### 1.2 Paths
- A **path** connects the two letters of one pair.
- A path is a chain of cells, each orthogonally adjacent to the next (up, down, left, right; never diagonal).
- A path may **not**:
  - cross or share a cell with another path,
  - pass through a cell containing any letter other than its own two endpoints,
  - branch, or visit the same cell twice.

### 1.3 Puzzle guarantee: strict uniqueness
Each generated puzzle satisfies the **strict** condition:

> There is **exactly one** way to connect all pairs under the rules in §1.2, **even when empty cells are allowed**. In that one solution, **every cell is covered**.

What this means:
- Players never need to "snake" a path to fill leftover space. Each path is forced by the paths around it.
- It is impossible to connect every pair and still have empty cells. If every pair is connected, the board is full and the puzzle is solved.
- This is stricter than "unique once every cell must be filled". The generator checks it with a solver that **allows empty cells** (§3.5).

### 1.4 Solved condition
- The puzzle is solved when **every pair is connected by a valid path**. Because of §1.3, this means the grid is full.
- As a safety check, the app also confirms that no cell is empty before declaring a solve.

### 1.5 Feedback
| State | Message in status pill |
|---|---|
| Playing | muted info: "#12 · 9×9 · 10 pairs · 3 moves" |
| Generating | spinner + "Generating puzzle…" |
| Hint showing (§2.14) | "Tap incorrect lines to remove them" or "All connections so far are correct" |
| Replay | muted "Replay of #12 · 3 moves" |
| Solved | "All pairs correctly connected. Fantastic!" |
| Solved, perfect (§2.12) | "Perfect game! Every pair in one move." |

---

## 2. App Features

### 2.1 Screens
1. **Game screen** (main screen, opens on launch)
2. **Results sheet** (after a solve, or from the "Show results" button)
3. **Confirmation sheet** (when "New puzzle" is pressed during an unfinished game, §2.13)
4. **Archive screen**
5. **Stats screen**
6. **Shared puzzle screen** (from a link or import, §2.15)
7. **Comparison screen** (after solving a friend's puzzle, §2.16)

There is no help screen.

### 2.2 Game screen layout (top to bottom, matching the NZZ design)
- **Header:** archive button on the left, title **"Arukone"** in the centre, stats icon (bar chart) on the right.
- **Timer:** `m:ss` (or `h:mm:ss`), centred under the title.
- **Status pill:** a rounded grey bar showing feedback (§1.5).
- **Board:**
  - Square cells on a black background, thin grey grid lines, outer border.
  - The board fills the screen width minus a 16 px side margin.
- **Hint button** (while playing, §2.14) with a small note on its cost. Once solved, **"Show results"**, **"Replay"** and a share button take its place, so the board never moves.
- **Size selector:** a compact segmented control below the board (`7×7 · 9×9 · 11×11`).
  - It sets the size used by the **next** "New puzzle".
  - It does not change the puzzle currently being played.
  - The chosen size is remembered.
- **Footer button:** full-width, outlined, pill-shaped:
  - **"New puzzle"**: generates a new puzzle at the selected size. If the current puzzle is unfinished, the app asks first (§2.13).

### 2.3 Visual style
- Dark theme only: black background, white text, grey grid (`#3a3a3a`-ish).
- **Endpoints:** a filled circle about 70% of the cell size, in the pair colour, with a bold white or dark letter (whichever contrasts better).
- **Paths:**
  - Stroke in the pair colour, about 60% of the cell width, drawn through cell centres.
  - Round line caps and joins.
  - Drawn underneath the endpoint circles.
  - **Not connected yet:** the path is see-through (60% opacity) and has a white-ringed dot on its loose end. Once connected, it is fully opaque.
- **Path animations** (`src/ui/fx.ts`; skipped when the system asks for reduced motion):
  - **Connect:** a bubble in the pair colour runs along the path from the start letter to the end letter (0.3–0.75 s).
  - **Retract:** an unfinished path that is dropped or cut back (§2.4) retraces its steps to its start letter or to the pressed cell (0.15–0.45 s). Its cells are free immediately; the animation never blocks drawing.
- **Palette:** 16+ distinct colours similar to NZZ: tan, slate-lavender, green, orange, teal, periwinkle, deep navy, yellow, steel blue, magenta, cream, emerald and so on. 11 × 11 boards need up to about 16 pairs.
- **Solve animation:** a short highlight on the board, the status message changes, and the timer stops.

### 2.4 Touch controls
| Gesture | Effect |
|---|---|
| **Drag starting on a letter** | Starts drawing that pair's path from that letter. If the pair already had a path, it is cleared and redrawn from this letter. |
| Drag onto an adjacent **free** cell | Extends the path into that cell. |
| Drag back onto the previous cell | Retracts the path by one cell (backtracking). Dragging back further retracts further. |
| Drag onto the matching letter | Completes the path. Further movement is ignored until the finger lifts. |
| Drag onto a cell used by another **connected** path | **Blocked.** The current path does not enter the cell, and the other path is not changed. |
| Draw a path while **another one is unfinished** | As soon as the new path enters its first cell, the unfinished one is dropped and retracts to its start letter. Its cells are free for the new path. Only pressing or tapping a letter drops nothing. |
| Drag onto a **different letter**, or a non-adjacent cell | Blocked or ignored. Fast swipes that skip cells are filled in step by step, and the walk stops at the first blocked cell. |
| Lift finger before reaching the partner | The unfinished path stays on the board until another path is drawn. |
| Press a cell of an **unfinished** path | The path jumps back to that cell (the rest retracts, animated), and dragging on continues it from there. Pressing the loose end changes nothing by itself; pressing the start letter retracts the whole path. |
| Press a cell **one step** from the loose end | A free cell: the path steps into it, and dragging on continues it. Its partner letter: the pair connects. |
| Tap a **free cell further away** | The unfinished path retracts to its start letter and disappears. Connected paths stay. |
| **Tap on a connected path** (any of its cells or either of its letters) | Clears that whole path. |

Implementation notes:
- A "tap" is a pointer down and up with less than about 8 px of movement and no cell change.
- Pressing a letter and dragging away starts a new drawing; pressing it and releasing without moving clears that path.
- The page must not scroll, zoom or bounce while the user touches the board.

### 2.5 Timer
- Starts at 0:00 when a new puzzle is shown.
- **Pauses** when the app or tab is hidden (`visibilitychange`) and resumes when it is visible again.
- Stops when the puzzle is solved.
- The elapsed time is saved with puzzle progress, so a resumed puzzle continues from its saved time.

### 2.6 Puzzle generation and sizes
- Unlimited: "New puzzle" can be pressed any number of times.
- Sizes: **7 × 7**, **9 × 9 (default)**, **11 × 11**.
  - These are a starting set. If generation is too slow for a size on a mid-range phone, the size set gets adjusted.
- Each puzzle comes from a **seed** (a random 32-bit integer), so the same seed and size always rebuild the same puzzle.
- The number of pairs comes from the generator. Allowed ranges (`PARAMS`): 7 × 7 → 4–6 pairs, 9 × 9 → 7–10, 11 × 11 → 10–15.
- Measured on a desktop CPU in the container: 7 × 7 about 11 ms, 9 × 9 about 40 ms, 11 × 11 about 200 ms per puzzle. Phones are slower, but the ready-queue hides this.
- Generation runs in a **Web Worker**, so the UI never freezes.
  - A small queue of ready puzzles is kept for each size.
  - A spinner shows in the status pill if the user has to wait.

### 2.7 Results sheet
A bottom sheet that shows:
- the solve time, a "★ Perfect game" badge for a perfect game, and "New best!" when the time is a personal best for that size,
- the points earned, with their breakdown (solve + speed + perfect − hint); not shown for replays,
- a "Hint used" badge if a hint was used,
- moves made against the ideal ("12 / 10"),
- the puzzle number (#N, counted per device), its size and the date,
- a short stats summary: puzzles solved, best time for this size,
- buttons: **"New puzzle"**, **"Share puzzle"** and **"Close"**.

### 2.8 Archive
- A list of every puzzle the user has started, newest first, grouped by day ("Today", "Yesterday", "12 Nov 2026"…).
- Each row shows:
  - the puzzle number and size,
  - a mini thumbnail of the board (the solved state, or the current progress),
  - its status, either ✓ solved with its time, or "In progress" with the elapsed time,
  - for solved puzzles: "★ Perfect" when perfect, and the points earned.
- Tapping a row behaves differently by status:
  - **In progress:** opens the puzzle and resumes it.
  - **Solved:** opens a read-only view of the solved board, with a **"Replay"** button that restarts it from empty. A replay does not change the original solve time or stats.
- Rows are built in chunks of 30 while scrolling, so the archive opens equally fast with thousands of puzzles.
- A delete button removes an entry from the archive, after confirmation.
- An import button at the top right opens a shared puzzle from a pasted link (§2.15).
- A filter at the top limits the list by size: All / 7 / 9 / 11.

### 2.9 Stats
Shown **per size**, using a size tabs control (default: the current size).

| Stat | Definition |
|---|---|
| Puzzles solved | total count |
| Solved today | count for the current local day |
| Best time | fastest solve |
| Average time | mean of all solve times |
| Perfect games | count of solves with moves = ideal (§2.12) |
| Points | sum of points earned at this size |
| Recent times | small bar chart of the last 14 solve times; tapping a bar opens that puzzle in its read-only solved view |

Above the tiles, the total points over all sizes is shown.

There is no streak. There is also a "Reset all data" option, which asks for confirmation first.

### 2.12 Moves, perfect games and points
- A **move** is one line drawn from a letter: a new line, or a line that was reset and is drawn again. Continuing an unfinished line, cutting it back and clearing a line are free, and so is back-and-forth within a stroke. A line that is started and later dropped or cleared still counts.
- The **ideal** number of moves is the number of pairs: one line per pair.
- A **perfect game** is a solve with moves = ideal. A line may be drawn in several strokes, but starting any line over makes the game imperfect.
- Moves are saved with progress. Progress saved before move counting existed, with paths already drawn, is "untracked": it shows no move count and cannot be perfect.
- **Points** are given at solve time (not for replays) and stored with the solve. Formula (`src/game/score.ts`, tunable):
  - `base` and `par` per size: 7×7 → 100 / 1:00, 9×9 → 200 / 2:00, 11×11 → 300 / 4:00.
  - `speed = base × max(0, 1 − time / (2 × par))`: the full base at 0:00, half at par, nothing at 2 × par.
  - `total = (base + speed) × 1.5` for a perfect game, otherwise `base + speed`.
  - If a hint was used (§2.14), the total is halved.

### 2.13 Confirming a new puzzle
- Pressing "New puzzle" while the current puzzle or replay is unfinished, even if nothing is drawn yet, opens a bottom sheet: "Start a new puzzle?". This also stops a double press from creating two puzzles.
- It says what happens to the current game: a puzzle stays in the archive and can be continued later; an unfinished replay is lost.
- Buttons: **"Keep playing"** (primary) and **"New 9×9 puzzle"** (names the selected size). Tapping outside the sheet also keeps playing.
- The timer is paused while the sheet is open.
- The sheet ignores taps for its first 0.4 s, so a fast double tap cannot answer it by accident.
- After a solve, "New puzzle" starts right away without asking.

### 2.14 Hint
- The **"Hint"** button shows whether each **connected** path matches the puzzle's one solution: correct paths turn green, incorrect ones red and white striped. Unfinished paths are not judged.
- A tap shows the colours for 1 s, then they fade out over 1.2 s. While the button is held they stay, and fade on release.
- An incorrect path can be tapped away while the hint shows. A path that changes loses its hint colour.
- Using a hint **halves the points** of that puzzle, once, however many hints follow. The count is saved immediately, so restarting the app does not undo it. Perfect games and times are not affected.
- The button is disabled while nothing is connected, so a hint can't be wasted.
- In replays, hints are free, since replays earn no points.
- The solution is not stored: the solver finds it from the letters when needed (under 10 ms on a desktop).

### 2.15 Sharing puzzles
- After a solve, **"Share puzzle"** (results sheet, or the share icon under the board) opens the system's share menu (WhatsApp, Instagram, Messages, Copy…) with a link: `<app url>#p=<puzzle code>.<result code>.<name>`. Where the browser has no share menu, the link is copied. Only the link is shared, without a text.
- The puzzle code (`src/core/share.ts`, about 30–70 characters) holds the size, seed, letters, positions and colours, so links survive generator changes. The result code (12 characters) holds the sharer's time, moves, points, perfect game and hint use. The part after `#` is never sent to a server.
- **Name:** before the first share, the app asks which name friends should see. It is optional ("Share without a name"), can be changed or removed at the bottom of the stats screen, and is stored on the device and in the links only. At most 20 characters, on one line.
- Names from links are untrusted: they are cleaned (`cleanName`) and only ever shown as plain text. A damaged name is dropped and the result kept.
- Opening a link shows a **start screen** with the size and number of pairs, but not the board. **"Play"** adds the puzzle to the archive and starts the timer. Leaving the screen adds nothing. A puzzle that is already in the archive is continued, or shown if solved.
- A first-time visitor gets the shared puzzle only; no other puzzle is created before it.
- Links without a result (from before it existed) still work, and older app versions still open links with one. A damaged result is ignored; the puzzle opens without a comparison.
- Codes are checked: checksum, valid cells and letters, and exactly one solution that fills the board. Anything else shows a message.
- **Which app opens:** Android opens the link in the installed app. iOS always opens links in the browser, whose archive is separate from the home screen app's. There, the start screen also offers "Copy link" and explains the **import** in the archive, which accepts a link, a message containing one, or a bare code.

### 2.16 Comparison with a friend
- After solving a puzzle that came with a friend's result, a **full-screen comparison** opens instead of the results sheet. It is meant to be screenshotted.
- It shows both times, perfect games, points, moves and hint use side by side, with the better value highlighted, and who won. Both sides use the players' names; without a name they are "You" and "Your friend".
- **More points win.** With equal or unknown points, the faster time (in whole seconds) wins; otherwise it is a tie.
- The board is shown with its letters only, so a screenshot doesn't give the solution away.
- The friend's time is not shown before the puzzle is solved; the start screen only says that there is a result to compare with.
- Buttons: "New puzzle" and "Share my result" (a link with one's own result, so the friend can compare too). Later, it can be reopened from the results sheet with "Compare with your friend".
- Opening a friend's link for a puzzle that is already solved goes straight to the comparison. One's own link does not.
- Replays never change the comparison.

### 2.10 Persistence
- All data stays on the device: no accounts, no backend.
- After every move (debounced), the app saves:
  - the current puzzle,
  - its board progress,
  - its elapsed time,
  - the selected size and the name for sharing.
- Closing and reopening the app restores exactly where the user left off.
- Puzzles live in **IndexedDB**, one record each, so the archive can grow to many thousands and a move only rewrites one record.
- Changes are first written to a small **journal** in localStorage (synchronous), which is removed once the database write is done. If the app is killed in between, the next start applies the journal.
- **Migration:** saves from before IndexedDB (localStorage `arukone:save`) are copied over on the first start and read back to check. The old copy is deleted on the start after that. An interrupted migration simply runs again.
- If IndexedDB is unavailable, the app saves to localStorage and merges those games back later.
- If progress can't be saved, or the archive can't be opened, the status pill shows a yellow warning.

### 2.11 Installable app (PWA) and offline play
- The app can be installed to the home screen (iOS Safari "Add to Home Screen", Android Chrome install prompt).
- It runs full-screen (standalone), with a black status bar and an app icon.
- It works fully offline after the first load.

---

## 3. Technical Implementation

### 3.1 Stack
| Concern | Choice | Reason |
|---|---|---|
| Language | **TypeScript** (strict) | Type safety for the solver and generator logic |
| Build | **Vite** | Fast, small static output |
| UI | **Vanilla TS + small hand-rolled view layer**, no framework | Only 4 screens; keeps the bundle tiny (< 50 KB) |
| Board rendering | **SVG** | Crisp at any zoom; round caps and joins for free; trivial for ≤ 121 cells |
| Background work | **Web Worker** for generation | Keeps the UI responsive |
| Offline / PWA | **vite-plugin-pwa** (Workbox) + web app manifest | Service worker precaches all assets |
| Storage | **IndexedDB** (one record per puzzle), localStorage only as journal and fallback (§2.10) | localStorage is limited to about 5 MB, which a few thousand puzzles exceed |
| Tests | **Vitest** | Unit tests for rules, solver, generator and gestures |
| Dev environment | **Docker + Docker Compose** | All tooling runs in containers (§3.2) |
| Hosting | Any static host (GitHub Pages / Netlify / Vercel) | No backend needed |

### 3.2 Containerised development
Nothing runs on the host except Docker. Node and npm do not need to be installed locally.

- **`Dockerfile`**: a `node:22-alpine` image with dependencies installed, used for dev, test and build.
- **`docker-compose.yml`** services:
  - `dev`: Vite dev server on `0.0.0.0:5173`, with the source code bind-mounted for hot reload. `node_modules` lives in a named volume, so host and container never mix native modules.
  - `test`: runs `vitest run`; `test-watch` runs the watch mode.
  - `build`: runs `vite build` and writes `dist/` to the host.
  - `preview`: serves the production build on port 4173, for checking the PWA and offline behaviour.
- **Testing on a phone:**
  - Open `http://<mac-lan-ip>:5173` on the same Wi-Fi network.
  - The service worker and installing to the home screen need **HTTPS**, except on `localhost`.
  - To test installation on a real phone, use the `preview` service with a self-signed certificate (`@vitejs/plugin-basic-ssl`), or deploy to the static host.
- **Commands** (documented in CLAUDE.md):
  - `docker compose up dev`
  - `docker compose run --rm test`
  - `docker compose run --rm build`
  - `docker compose run --rm dev npm install <pkg>`

### 3.3 Project structure
```
Dockerfile
docker-compose.yml
src/
  core/
    types.ts         // Cell, Puzzle, Pair, BoardState
    rng.ts           // seeded PRNG (mulberry32)
    letters.ts       // A–Z + ÄÖÜ, palette
    rules.ts         // validation: isPathValid, allConnected, isFull, isSolved
    solver.ts        // counts relaxed solutions (empty cells allowed), stops at 2
    generator.ts     // builds a strictly-unique puzzle from (size, seed)
  worker/
    generator.worker.ts
  game/
    state.ts         // board state + actions (startPath, extend, retract, clearPath)
    input.ts         // pointer events → cell coords → actions; tap vs drag
    timer.ts
  ui/
    board.ts         // SVG renderer
    screens/ game.ts, archive.ts, stats.ts, results.ts
    styles.css
  storage/
    store.ts         // save format, stats
    save.ts          // load, migrate, journal, Saver
    idb.ts           // IndexedDB backend
  main.ts
public/
  icons/, manifest.webmanifest
tests/
```

### 3.4 Data model
```ts
type Coord = number;                 // cell index = row * size + col
interface Puzzle {
  id: string;                        // `${size}-${seed}`
  seed: number;
  size: 7 | 9 | 11;
  pairs: { letter: string; color: string; a: Coord; b: Coord }[];
  createdAt: number;                 // epoch ms
  challenge?: SharedResult;          // the sharer's result (§2.16)
}
interface Progress {
  puzzleId: string;
  paths: Coord[][];                  // index = pair index; ordered cells from the start letter
  elapsedMs: number;
  solvedAt?: number;
  solveTimeMs?: number;
  moves?: number;                    // lines drawn from a letter (§2.12)
  hints?: number;                    // times the hint was used (§2.14)
  perfect?: boolean;                 // set on solve
  points?: number;                   // set on solve
}
// In memory. On disk: puzzles + progress as one record per puzzle, the rest as one "meta" record.
interface SaveFile {
  version: 1;
  current?: string;                  // puzzleId on the game screen
  selectedSize: 7 | 9 | 11;
  puzzles: Record<string, Puzzle>;
  progress: Record<string, Progress>;
  counter: number;                   // for puzzle #N
}
```
The solution is **not stored**. Validation is rule-based. A puzzle can always be rebuilt from `seed` and `size`.

### 3.5 Solver (used by the generator and the hint)
The solver **counts solutions under relaxed rules**: cells may stay empty. It stops as soon as it finds 2.

- **Search:** grow paths one step at a time from one endpoint of each pair.
  - Always extend the pair whose current head has the **fewest legal moves**.
  - A head with 0 moves means a dead end, so that branch is abandoned.
  - A head with exactly 1 move is forced.
- **Pruning:**
  - Each unconnected pair's head must still reach its partner through free cells (BFS/flood fill).
  - Two pairs that would have to pass through the same narrow chokepoint (a single free cell) are detected early.
  - A path may not touch itself: it must never move next to one of its own earlier cells. Such a path has a shortcut, so that route would never be the unique one, and the search skips it.
- **Result:** the solution count (0, 1 or 2+). When there are 2 or more, the solver also returns an alternative solution, which the generator uses to repair the puzzle.

### 3.6 Generator algorithm
Goal: endpoint layouts whose **only** relaxed solution covers every cell (§1.3).

1. **Random full partition.** Cover the grid with a random Hamiltonian path:
   - Start from a serpentine (zig-zag) path.
   - Apply many seeded random "backbite" moves to shuffle it.
   - Cut the path into segments of at least 3 cells, which gives about *k* pairs.
2. **Cheap filters**, before running the solver:
   - Reject any segment where two of its cells are orthogonally adjacent but not consecutive in the path. That segment would have a shortcut, so it would allow a solution with empty cells.
   - Reject partitions with too many very short paths.
3. **Strict uniqueness check.** Run the relaxed solver on the endpoints alone.
   - Exactly 1 solution → accept. That one solution is then the full partition from step 1.
   - 2 or more → repair. Look at where the alternative solution differs from the intended one, then merge, split or re-cut the segments involved, and check again.
   - No success after N repairs → start over from step 1 with the next RNG state. This keeps the result deterministic for a given seed.
4. **Decorate.** Assign random distinct letters (A–Z, Ä, Ö, Ü) and palette colours to the pairs.
5. **Performance.**
   - Target under 1 s per puzzle for 9 × 9 on a mid-range phone.
   - A queue of ready puzzles is built in the worker, so "New puzzle" feels instant.
   - Generation time per size is measured in tests (§3.10).
   - Ship a few fallback seeds already known to be good, for each size.

### 3.7 Input handling
- Pointer Events (`pointerdown/move/up/cancel`) on the SVG, with `setPointerCapture`.
- CSS:
  - `touch-action: none` on the board,
  - `overscroll-behavior: none` and `user-select: none` on the page,
  - viewport `user-scalable=no`, plus `-webkit-touch-callout: none`.
- Pointer position → cell, with a small dead zone at cell edges to prevent jitter between two cells.
- Fast moves that skip cells are interpolated: the app walks each cell in between in order and stops at the first blocked one.
- Light haptic feedback on path completion and on solve, where supported (Android `navigator.vibrate`).

### 3.8 Rendering
- One `<svg>` with a `viewBox` in cell units, made of three layers:
  1. grid lines,
  2. paths (`<polyline>` with round caps and joins),
  3. endpoint circles with `<text>`.
- Re-rendered at most once per animation frame (`requestAnimationFrame`) while drawing.
- Archive thumbnails reuse the same renderer at a small size, without letters.

### 3.9 Mobile and iOS details
- Layout respects the phone's safe areas (`env(safe-area-inset-*)`); 100% height uses `100dvh`.
- Meta tags: `viewport-fit=cover`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style=black-translucent`, plus the theme colour and Apple touch icons.
- Font: the system UI font stack, so there are no font downloads.

### 3.10 Testing and acceptance
- **Unit tests** (run in the container):
  - path validation rules,
  - `allConnected` and `isSolved`,
  - the relaxed solver on hand-made puzzles with known solution counts. This includes a puzzle that is unique once the grid must be full, but has a second solution once empty cells are allowed. The solver must report **2** for it.
  - the generator, run on 100+ seeds per size: each result has exactly one relaxed solution, that solution covers every cell, and the time per size is recorded,
  - the gesture state machine:
    - draw, backtrack,
    - **blocked by another path** (the other path stays unchanged),
    - drags starting on a loose end continue the path,
    - tap-to-clear.
- **Manual check** on iPhone Safari (both in the browser and installed to the home screen) and Android Chrome:
  - no scrolling or zooming while drawing,
  - the timer pauses in the background,
  - the app works offline,
  - switching sizes works.
