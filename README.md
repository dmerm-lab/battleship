# Battleship

A polished browser Battleship game against an AI opponent. Plain HTML/CSS/JavaScript — no build step, no dependencies.

**Live demo:** https://dmerm-lab.github.io/battleship/

## How to play

1. **Deploy your fleet** — click cells on *Your Fleet* to place ships in order:
   Carrier (5), Battleship (4), Cruiser (3), Submarine (3), Destroyer (2).
   - Press **R** or the **Rotate** button to switch between horizontal and vertical.
   - **Drag** from a cell to a neighboring cell to place a ship in the drag
     direction (great on touch screens); tap still works.
   - **Keyboard**: Tab to a board, arrow keys move a cursor, Enter/Space
     places a ship or fires.
   - **Randomize** places the whole fleet for you. **Clear** wipes it.
   - Ships can't overlap, leave the board, or be diagonal.
2. Press **Start Battle**.
3. **Your turn** — click a cell in *Enemy Waters* to fire. Hits do **not** grant an extra turn.
4. The **AI** fires back after a short delay. Three difficulty levels:
   - **Easy** — random shots
   - **Medium** — hunt/target: checkerboard sweep while hunting, adjacent
     probing after a hit, line-following once the direction is known
   - **Hard** — same targeting, but the hunt phase uses a probability-density
     map scoring every cell by how many legal fleet placements could cover it
5. First fleet fully sunk loses. **Play Again** resets everything.

The game tracks per-game stats (shots, accuracy) and a persistent career
record (W–L, accuracy) in `localStorage`, shown on the game-over screen.

Sound effects (splash / explosion / sinking blast) are synthesized with the
Web Audio API — no audio files. Toggle with the **Sound** button.

## Run locally

Any static file server works. No build required.

```bash
# Option A: Python
python -m http.server 8000

# Option B: Node (if you have serve installed)
npx serve .

# Option C: just open index.html in a browser
```

Then open http://localhost:8000

## Run tests

Game logic lives in `js/logic.js` (pure JS, no DOM) and is unit tested with
Node's built-in test runner — no dependencies needed.

```bash
npm test        # or: node --test
```

Tests cover: ship placement validation, hit/miss/sunk detection, win
detection, random fleet generation, all three AI opponents
(never-repeat shots, targeting behavior, Hard beating Easy on average),
and UI smoke tests (jsdom) covering placement, turns, and click guards.

CI runs the same suite on every push via GitHub Actions
(`.github/workflows/test.yml`).

## Project structure

```
index.html      Markup
style.css       Styling (responsive, mobile-friendly)
js/logic.js     Pure game logic: Board, Ship, BattleshipAI  ← unit tested
js/ui.js        DOM rendering and game-flow glue
 test/           Unit tests (node:test)
BUGS.md         Bug log
```

## Deployment

Deployed to GitHub Pages — see the live link above. To redeploy, push to the
`main` branch; GitHub Pages serves the repo root.

## Known limitations

- Placement is click-to-drop only (no drag-and-drop).
- The AI's checkerboard hunt assumes all ships are ≥ 2 cells (true for the
  standard fleet).
- Single-player only; there is no hotseat/pass-and-play mode.
