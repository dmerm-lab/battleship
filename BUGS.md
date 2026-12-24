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

_(Additional bugs found during manual browser testing will be appended here.)_
