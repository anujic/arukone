# Arukone

A mobile-first web app for **Arukone**, the path-drawing logic puzzle. Connect each pair of matching letters with a path. Paths may not cross, and every cell of the grid ends up filled.

- Unlimited puzzles, generated on your device, each with exactly one solution
- 7×7, 9×9 (default) and 11×11 grids
- Timer, archive of every puzzle you've played, and per-size stats
- Hints that show which connections are correct, for half the points
- Share a puzzle with friends by link and compare your times and points
- Installable as a Progressive Web App (PWA), works offline, no account, no backend: all data stays in your browser

> Inspired by the Arukone game in the NZZ app. This project is not affiliated with, endorsed by, or connected to NZZ (Neue Zürcher Zeitung) in any way.

## How to play

- **Drag from a letter** to draw a path to its partner, one cell at a time (up, down, left, right).
- **Drag back** over your path to undo the last cells.
- **Press an unfinished path** to jump back to that point, then drag on from there.
- **Tap a free cell** next to the loose end to step into it. Tap one further away, or draw another path, and the unfinished path retracts.
- **Tap a connected path** to clear it.
- Paths can't cross each other or pass through other letters.
- The puzzle is solved when all pairs are connected.

Every puzzle is built so that there is only one way to connect all pairs. That one way fills the whole grid, so you never have to "snake" a path to fill empty space.

## Development

All tooling runs in Docker; you don't need Node installed locally.

```bash
docker compose up dev                 # dev server with hot reload → http://localhost:5173
docker compose run --rm test          # unit tests (Vitest)
docker compose run --rm build         # production build → dist/
docker compose up preview             # serve the production build → http://localhost:4173
```

On a phone on the same Wi-Fi, open `http://<your-computer's-LAN-IP>:5173`. Installing to the home screen and offline mode need HTTPS. Use a deployed copy for that, or run `HTTPS=1 docker compose up preview` for a self-signed certificate (browsers may refuse service workers with it).

Other useful commands:

```bash
docker compose run --rm dev npm install <pkg>                  # add a dependency
docker compose run --rm dev npx vite-node scripts/bench.ts 9 20  # benchmark the generator
```

## Continuous integration

The workflow in `.github/workflows/ci.yml` runs the unit tests, the type check and the build on every pull request.

## Deployment (GitHub Pages)

The workflow in `.github/workflows/deploy.yml` tests, builds and deploys the app on every push to `main`. You can also run it by hand from the **Actions** tab.

One-time setup:
1. Push the repo to GitHub.
2. In the repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push to `main`, or run the workflow by hand. The app goes live at `https://<your-username>.github.io/<repo-name>/`.

The workflow sets `BASE_PATH=/<repo-name>/`, so asset URLs and the service worker work under that subpath. Locally the app is served from `/`.

On iPhone: open the URL in Safari → Share → **Add to Home Screen**. The installed app works offline and updates itself after each deploy.

`dist/` is a plain static site, so any other static host (Netlify, Vercel, Cloudflare Pages) works too. Use build command `npm run build` and output folder `dist`.

## How it works

| Area | Where |
|---|---|
| Rules and validation | `src/core/rules.ts` |
| Puzzle generator | `src/core/generator.ts`: random Hamiltonian path → cut into paths that never touch themselves → uniqueness check → split paths until unique |
| Solver | `src/core/solver.ts`: counts solutions *with empty cells allowed*, which is how the "no snaking" guarantee is enforced |
| Drawing logic | `src/game/board.ts` |
| UI | `src/ui/` (vanilla TypeScript, SVG board, no framework) |
| Background generation | `src/worker/generator.worker.ts`, `src/game/source.ts` |
| Storage | `src/storage/` (IndexedDB, with a small localStorage journal) |

Every puzzle is deterministic from `(size, seed)`, so the archive stores only the seed and your progress.

See [`SPEC.md`](SPEC.md) for the full specification.

## Tech

TypeScript · Vite · vite-plugin-pwa · Vitest · Docker
