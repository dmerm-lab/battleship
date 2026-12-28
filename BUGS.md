# Bug Log

Every bug found and fixed during development. Format: what / how found / root cause / fix.

---

## BUG-001 — `node --test test/` failed with MODULE_NOT_FOUND on Windows

- **What:** `npm test` (script: `node --test test/`) crashed with
  `MODULE_NOT_FOUND` instead of running the tests.
- **How found:** Running `node --test test/` directly after writing the tests.
- **Root cause:** Passing a bare directory path to `node --test` is not
  portable; on Windows/Node 24 it attempted to load `test/` as a module.
- **Fix:** Changed the test script to `node --test` (Node auto-discovers
  `test/**/*.test.js`). Verified: 16/16 tests pass.

## BUG-002 — Redundant/garbled sunk message expression in UI

- **What:** `describeShot` contained a leftover ternary that could log an
  empty message and had a confusing double condition for sunk ships.
- **How found:** Code review pass after writing `js/ui.js`.
- **Root cause:** Drafting artifact — an earlier version of the message logic
  was only partially cleaned up.
- **Fix:** Rewrote `describeShot` with a single clear branch per result type:
  "You sunk the enemy X!" / "Enemy sunk your X!".

## BUG-003 — Ship SVGs never rendered during manual placement or after shots

- **What:** After switching ships to SVG illustrations, manually placed ships
  did not appear on the board, and sunk enemy ships never revealed their wreck
  mid-game.
- **How found:** Browser testing — a Battleship was sunk (4 `.sunk` cells)
  but `#enemy-board .ships-layer` was empty.
- **Root cause:** `renderShips()` was only called from `renderAll()`
  (placement randomize/start/Play Again). `tryPlaceShip`, `playerFire`, and
  `aiFire` called the per-board cell renderers directly and never refreshed
  the SVG layer.
- **Fix:** Added `renderShips()` calls in `tryPlaceShip`, `playerFire`, and
  `aiFire`.

## BUG-004 — Dead/broken emitter loop in effects.js `step()`

- **What:** A leftover first loop in `step()` referenced `e.key` (never set)
  and would have thrown `TypeError` on the first animation frame.
- **How found:** Code review while writing `js/effects.js` — the spawning
  logic was consolidated into a second loop with per-emitter timers
  (`fAcc`/`sAcc`/`eAcc`) and the first loop was left behind.
- **Root cause:** Drafting artifact — two iterations of the spawn logic.
- **Fix:** Deleted the dead loop; the timer-based loop handles all spawning.

## BUG-005 — Cell index math broke when overlay layers were added to `.board`

- **What:** Adding `.ships-layer` / `.fx-layer` divs as children of `.board`
  would have broken `cellEl()` which used `children[row*10+col]` (overlay
  divs are not cells).
- **How found:** Code review while integrating the FX canvas layer.
- **Root cause:** `children` includes every element child, not just cells.
- **Fix:** `buildBoard()` now caches `el._cells = [...el.querySelectorAll('.cell')]`
  and `cellEl()` reads from that cache.

## BUG-006 — Hit effect read as dots in red boxes; replaced with continuous flame + plume

- **What:** The first particle pass drew each flame as an independent soft
  dot particle, so burning cells looked like separate orange dots sitting on
  a solid red square background.
- **How found:** User playtest feedback with screenshot.
- **Root cause:** Flame was implemented as sparse `'flame'` sprite particles
  plus a flat `#4a2018` cell background — no single coherent fire shape.
- **Fix:** Complete redesign —
  - Removed the red cell fill; hit cells now show a charcoal scorch blot
    (layered radial-gradients, inset, faint deep-orange core glow) via CSS.
  - Flames are now ONE continuous teardrop per burning cell: an animated
    cubic-bezier path (wider at base, tapering to a point, ~1.3–1.5× cell
    height) filled with a yellow-white → orange → deep-red → transparent
    gradient, drawn with `globalCompositeOperation: 'lighter'` plus a soft
    orange glow halo. Control points wobble on layered sines for organic
    flicker.
  - Smoke reworked into larger, softer, darker-tinted puffs spawned near the
    flame tip that drift up/sideways, expand ~3× and fade — merging into a
    continuous plume.
  - Sunk ships smolder: shorter/dimmer flame, bigger darker smoke plume.
  - `prefers-reduced-motion` draws a static flame + smoke frame instead.

## BUG-007 — CI failed after adding jsdom-dependent UI tests

- **What:** The GitHub Actions `test` workflow failed on the push that added
  `test/ui.test.js` (jsdom devDependency).
- **How found:** `gh run list` showed the workflow run failed ~11s in.
- **Root cause:** The workflow ran `node --test` without `npm ci`, so jsdom
  wasn't installed on the runner (local dev had it via `npm i -D`).
- **Fix:** Added `npm ci` step (with `cache: npm`) before `node --test`.
  Verified: subsequent run succeeded.

_(Additional bugs found during manual browser testing will be appended here.)_
