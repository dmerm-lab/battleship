import { BOARD_SIZE, FLEET, Board, BattleshipAI, RandomAI, ProbabilityAI } from './logic.js';
import { shipSVG } from './ships.js';
import { BoardEffects } from './effects.js';
import { SoundFX } from './sound.js';

const AI_DELAY_MS = 500;

const els = {
  app: document.querySelector('.app'),
  playerBoard: document.getElementById('player-board'),
  enemyBoard: document.getElementById('enemy-board'),
  playerFleet: document.getElementById('player-fleet'),
  enemyFleet: document.getElementById('enemy-fleet'),
  placementHint: document.getElementById('placement-hint'),
  rotateBtn: document.getElementById('rotate-btn'),
  randomizeBtn: document.getElementById('randomize-btn'),
  resetPlacementBtn: document.getElementById('reset-placement-btn'),
  startBtn: document.getElementById('start-btn'),
  turnIndicator: document.getElementById('turn-indicator'),
  battleLog: document.getElementById('battle-log'),
  gameOver: document.getElementById('game-over'),
  gameOverTitle: document.getElementById('game-over-title'),
  gameOverText: document.getElementById('game-over-text'),
  playAgainBtn: document.getElementById('play-again-btn'),
  soundBtn: document.getElementById('sound-btn'),
  difficultySelect: document.getElementById('difficulty-select'),
  gameOverStats: document.getElementById('game-over-stats'),
};

const DIFFICULTIES = {
  easy: { label: 'Easy', make: () => new RandomAI() },
  medium: { label: 'Medium', make: () => new BattleshipAI() },
  hard: { label: 'Hard', make: () => new ProbabilityAI() },
};

const sound = new SoundFX();

// Persistent record across games.
const STATS_KEY = 'battleship-stats-v1';
function loadStats() {
  try { return JSON.parse(localStorage.getItem(STATS_KEY)) || { wins: 0, losses: 0, shots: 0, hits: 0 }; }
  catch { return { wins: 0, losses: 0, shots: 0, hits: 0 }; }
}
function saveStats(s) {
  try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

function makeAI() {
  const diff = els.difficultySelect.value;
  return (DIFFICULTIES[diff] || DIFFICULTIES.medium).make();
}

// Game state
let phase = 'placement'; // 'placement' | 'player' | 'ai' | 'over'
let playerBoard = new Board();
let enemyBoard = new Board();
let ai = makeAI();
let stats = { pShots: 0, pHits: 0, eShots: 0, eHits: 0 };
let fleetQueue = [...FLEET]; // ships still to place, in order
let horizontal = true;
let aiTimer = null;
let drag = null; // {r, c, moved} while drag-placing on player board
let suppressPlacementClick = false;
const cursors = { player: { r: 4, c: 4 }, enemy: { r: 4, c: 4 } };

// ---------- Board construction ----------

function buildBoard(el, isPlayer) {
  el.innerHTML = '';
  el.classList.add('board');
  el.setAttribute('role', 'grid');
  el.setAttribute('aria-label', isPlayer ? 'Your fleet board' : 'Enemy waters board');
  if (isPlayer) el.classList.add('player');
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', `row ${r + 1}, column ${c + 1}`);
      cell.dataset.row = r;
      cell.dataset.col = c;
      el.appendChild(cell);
    }
  }
  // Transparent overlay layer for ship illustrations (sits above cell
  // backgrounds, below hit/smoke effects via z-index).
  const layer = document.createElement('div');
  layer.className = 'ships-layer';
  el.appendChild(layer);
  // Canvas particle layer above the ships (fire, smoke, splash).
  const fxLayer = document.createElement('div');
  fxLayer.className = 'fx-layer';
  const fxCanvas = document.createElement('canvas');
  fxCanvas.className = 'fx-canvas';
  fxLayer.appendChild(fxCanvas);
  el.appendChild(fxLayer);
  el._fx = new BoardEffects(fxCanvas, el);
  // Cache cell elements — overlay layers are also children, so index math
  // must only count .cell nodes.
  el._cells = [...el.querySelectorAll('.cell')];
}

function cellEl(boardEl, row, col) {
  return boardEl._cells[row * BOARD_SIZE + col];
}

// ---------- Rendering ----------

// Shared shot-marker rendering for both boards. Ship visuals live in the
// SVG overlay layer, so cells only carry miss/hit/sunk state.
function renderBoardCells(boardEl, board) {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const el = cellEl(boardEl, r, c);
      el.className = 'cell';
      let state = '';
      if (board.hasFired(r, c)) {
        const ship = board.shipAt(r, c);
        if (ship && ship.isHit(r, c)) {
          el.classList.add(ship.isSunk ? 'sunk' : 'hit');
          state = ship.isSunk ? ' — sunk ship' : ' — hit';
        } else {
          el.classList.add('miss');
          state = ' — miss';
        }
      }
      el.setAttribute('aria-label', `row ${r + 1}, column ${c + 1}${state}`);
    }
  }
}

function renderPlayerBoard() {
  renderBoardCells(els.playerBoard, playerBoard);
}

function renderEnemyBoard() {
  renderBoardCells(els.enemyBoard, enemyBoard);
}

// Ship illustrations. Player board shows all ships; enemy board only reveals
// wrecks of sunk ships (hits/misses never leak positions).
function renderShips() {
  renderShipLayer(els.playerBoard, playerBoard, false);
  renderShipLayer(els.enemyBoard, enemyBoard, true);
}

function renderShipLayer(boardEl, board, enemyOnly) {
  const layer = boardEl.querySelector('.ships-layer');
  let html = '';
  for (const ship of board.ships) {
    if (enemyOnly && !ship.isSunk) continue;
    const spec = FLEET.find((f) => f.name === ship.name);
    const rows = ship.cells.map((c) => c.row);
    const cols = ship.cells.map((c) => c.col);
    const r0 = Math.min(...rows);
    const c0 = Math.min(...cols);
    const horizontal = ship.cells[0].row === ship.cells[1].row;
    const len = horizontal ? Math.max(...cols) - c0 + 1 : Math.max(...rows) - r0 + 1;
    const w = horizontal ? len * 10 : 10;
    const h = horizontal ? 10 : len * 10;
    const sunk = ship.isSunk ? 'sunk' : '';
    const style = `left:${c0 * 10}%;top:${r0 * 10}%;width:${w}%;height:${h}%;`;
    html += shipSVG(spec, horizontal, sunk, style);
  }
  layer.innerHTML = html;
  // Keep fire/smoke emitters in sync with shot markers.
  els.playerBoard._fx.sync();
  els.enemyBoard._fx.sync();
}

function renderFleetList(el, board, { showNext = false } = {}) {
  el.innerHTML = '';
  for (const spec of FLEET) {
    const ship = board.ships.find((s) => s.name === spec.name);
    const li = document.createElement('li');
    li.textContent = `${spec.name} (${spec.size})`;
    if (ship && ship.isSunk) li.classList.add('sunk');
    else if (ship) li.classList.add('active');
    else if (showNext && fleetQueue[0] && fleetQueue[0].name === spec.name) {
      li.classList.add('next');
    }
    el.appendChild(li);
  }
}

function renderAll() {
  renderPlayerBoard();
  renderEnemyBoard();
  renderShips();
  renderFleetList(els.playerFleet, playerBoard, { showNext: phase === 'placement' });
  renderFleetList(els.enemyFleet, enemyBoard);
}

function setPhase(p) {
  phase = p;
  els.app.classList.remove('phase-placement', 'phase-player', 'phase-ai', 'phase-over');
  els.app.classList.add(`phase-${p}`);
}

function log(msg, cls = '') {
  const li = document.createElement('li');
  li.textContent = msg;
  if (cls) li.className = cls;
  els.battleLog.prepend(li);
}

// ---------- Placement ----------

function currentSpec() {
  return fleetQueue[0] || null;
}

function updateSetupUI() {
  const spec = currentSpec();
  const complete = playerBoard.isFleetComplete();

  els.startBtn.disabled = !complete;
  els.rotateBtn.disabled = complete;
  els.randomizeBtn.disabled = complete;

  if (complete) {
    els.placementHint.textContent = 'Fleet ready! Press Start Battle when you are.';
  } else if (spec) {
    const dir = horizontal ? 'horizontally' : 'vertically';
    els.placementHint.innerHTML =
      `Place your <strong>${spec.name}</strong> (${spec.size} cells) ${dir}. ` +
      `Click a cell to drop it. Press <kbd>R</kbd> to rotate.`;
  } else {
    els.placementHint.textContent = '';
  }
}

function clearPreview() {
  els.playerBoard.querySelectorAll('.preview-valid, .preview-invalid, .occupied-preview')
    .forEach((el) => el.classList.remove('preview-valid', 'preview-invalid', 'occupied-preview'));
}

function showPreview(row, col) {
  clearPreview();
  const spec = currentSpec();
  if (!spec || phase !== 'placement') return;

  const cells = playerBoard.cellsFor(row, col, horizontal, spec.size);
  const valid = playerBoard.canPlace(row, col, horizontal, spec.size);
  for (const c of cells) {
    const el = cellEl(els.playerBoard, c.row, c.col);
    if (!playerBoard.inBounds(c.row, c.col)) continue;
    if (playerBoard.shipAt(c.row, c.col)) {
      el.classList.add('occupied-preview');
    } else {
      el.classList.add(valid ? 'preview-valid' : 'preview-invalid');
    }
  }
}

function tryPlaceShip(row, col) {
  const spec = currentSpec();
  if (!spec) return;
  const ship = playerBoard.placeShip(spec.name, spec.size, row, col, horizontal);
  if (!ship) return; // invalid placement — ignore
  fleetQueue.shift();
  renderShips();
  renderFleetList(els.playerFleet, playerBoard, { showNext: true });
  updateSetupUI();
}

function randomizePlacement() {
  playerBoard.randomizeFleet();
  fleetQueue = [];
  clearPreview();
  renderAll();
  updateSetupUI();
}

function resetPlacement() {
  playerBoard = new Board();
  fleetQueue = [...FLEET];
  clearPreview();
  renderAll();
  updateSetupUI();
}

// ---------- Battle ----------

function startBattle() {
  if (!playerBoard.isFleetComplete()) return;
  enemyBoard = new Board();
  enemyBoard.randomizeFleet();
  ai = makeAI();
  stats = { pShots: 0, pHits: 0, eShots: 0, eHits: 0 };
  els.enemyBoard._fx.reset();
  els.battleLog.innerHTML = '';
  els.gameOver.classList.add('hidden');
  log('Battle stations! Fire at will, Commander.');
  setPhase('player');
  els.turnIndicator.textContent = 'Your turn — click a cell in Enemy Waters to fire.';
  renderAll();
  updateSetupUI();
}

function describeShot(shooter, result) {
  const you = shooter === 'you';
  if (result.result === 'miss') {
    log(`${you ? 'You fired' : 'Enemy fired'} — miss.`, shooter);
    return;
  }
  const shipName = result.ship.name;
  if (result.result === 'hit') {
    log(you ? `You hit the enemy ${shipName}!` : `Enemy hit your ${shipName}!`, shooter);
  } else if (result.result === 'sunk') {
    log(you ? `You sunk the enemy ${shipName}!` : `Enemy sunk your ${shipName}!`, 'sunk-msg');
  }
}

function endGame(playerWon) {
  setPhase('over');
  els.turnIndicator.textContent = playerWon ? 'Victory!' : 'Defeat.';
  els.gameOverTitle.textContent = playerWon ? 'Victory!' : 'Defeat';
  els.gameOverText.textContent = playerWon
    ? 'You destroyed the entire enemy fleet. Well played, Commander.'
    : 'The enemy sank your entire fleet. Better luck next time, Commander.';

  // Persist record and show per-game + career stats.
  const rec = loadStats();
  if (playerWon) rec.wins++; else rec.losses++;
  rec.shots += stats.pShots;
  rec.hits += stats.pHits;
  saveStats(rec);
  const acc = stats.pShots ? Math.round((stats.pHits / stats.pShots) * 100) : 0;
  const careerAcc = rec.shots ? Math.round((rec.hits / rec.shots) * 100) : 0;
  const diff = DIFFICULTIES[els.difficultySelect.value] || DIFFICULTIES.medium;
  els.gameOverStats.textContent =
    `${diff.label} · ${stats.pShots} shots fired, ${acc}% accuracy · ` +
    `Record: ${rec.wins}W–${rec.losses}L (${careerAcc}% career accuracy)`;
  els.gameOver.classList.remove('hidden');
}

function playerFire(row, col) {
  if (phase !== 'player') return;
  if (enemyBoard.hasFired(row, col)) return; // already fired — ignore

  const result = enemyBoard.receiveShot(row, col);
  if (result.result === 'invalid' || result.result === 'repeat') return;

  stats.pShots++;
  if (result.result === 'hit' || result.result === 'sunk') stats.pHits++;
  describeShot('you', result);
  sound.play(result.result);
  els.enemyBoard._fx.impact(row, col, result.result);
  renderEnemyBoard();
  renderShips();
  renderFleetList(els.enemyFleet, enemyBoard);

  if (enemyBoard.isFleetDestroyed()) {
    log('All enemy ships sunk!', 'sunk-msg');
    endGame(true);
    return;
  }

  // AI turn
  setPhase('ai');
  els.turnIndicator.textContent = 'Enemy is aiming…';
  aiTimer = setTimeout(aiFire, AI_DELAY_MS);
}

function aiFire() {
  if (phase !== 'ai') return;
  const shot = ai.nextShot();
  if (!shot) {
    // Board exhausted — shouldn't happen before a win, but guard anyway.
    endGame(false);
    return;
  }
  const result = playerBoard.receiveShot(shot.row, shot.col);
  if (result.result === 'invalid' || result.result === 'repeat') {
    // Should never happen (AI never repeats); reschedule defensively.
    aiTimer = setTimeout(aiFire, AI_DELAY_MS);
    return;
  }
  ai.recordShot(shot.row, shot.col, result.result, result.ship || null);

  stats.eShots++;
  if (result.result === 'hit' || result.result === 'sunk') stats.eHits++;
  describeShot('enemy', result);
  sound.play(result.result);
  els.playerBoard._fx.impact(shot.row, shot.col, result.result);
  renderPlayerBoard();
  renderShips();
  renderFleetList(els.playerFleet, playerBoard);

  if (playerBoard.isFleetDestroyed()) {
    log('Your fleet has been destroyed.', 'sunk-msg');
    endGame(false);
    return;
  }

  setPhase('player');
  els.turnIndicator.textContent = 'Your turn — click a cell in Enemy Waters to fire.';
}

// ---------- Reset / Play again ----------

function playAgain() {
  if (aiTimer) clearTimeout(aiTimer);
  aiTimer = null;
  playerBoard = new Board();
  enemyBoard = new Board();
  ai = makeAI();
  stats = { pShots: 0, pHits: 0, eShots: 0, eHits: 0 };
  fleetQueue = [...FLEET];
  horizontal = true;
  els.playerBoard._fx.reset();
  els.enemyBoard._fx.reset();
  els.battleLog.innerHTML = '';
  els.gameOver.classList.add('hidden');
  setPhase('placement');
  renderAll();
  updateSetupUI();
  els.turnIndicator.textContent = 'Deploy your ships to begin.';
}

// ---------- Events ----------

els.playerBoard.addEventListener('click', (e) => {
  if (suppressPlacementClick) { suppressPlacementClick = false; return; }
  const cell = e.target.closest('.cell');
  if (!cell || phase !== 'placement') return;
  tryPlaceShip(Number(cell.dataset.row), Number(cell.dataset.col));
});

// Drag-to-place: press on a cell, drag to set orientation, release to drop.
// Tap still places via the click handler.
els.playerBoard.addEventListener('pointerdown', (e) => {
  if (phase !== 'placement' || playerBoard.isFleetComplete()) return;
  const cell = e.target.closest('.cell');
  if (!cell) return;
  drag = { r: Number(cell.dataset.row), c: Number(cell.dataset.col), moved: false };
});
els.playerBoard.addEventListener('pointerover', (e) => {
  if (!drag || phase !== 'placement') return;
  const cell = e.target.closest('.cell');
  if (!cell) return;
  const r = Number(cell.dataset.row);
  const c = Number(cell.dataset.col);
  if (r !== drag.r || c !== drag.c) {
    drag.moved = true;
    horizontal = Math.abs(c - drag.c) >= Math.abs(r - drag.r);
    showPreview(drag.r, drag.c);
    updateSetupUI();
  }
});
document.addEventListener('pointerup', () => {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.moved && phase === 'placement' && !playerBoard.isFleetComplete()) {
    suppressPlacementClick = true;
    tryPlaceShip(d.r, d.c);
    clearPreview();
  }
});

els.playerBoard.addEventListener('mouseover', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell) { clearPreview(); return; }
  showPreview(Number(cell.dataset.row), Number(cell.dataset.col));
});
els.playerBoard.addEventListener('mouseleave', clearPreview);

els.enemyBoard.addEventListener('click', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell) return;
  playerFire(Number(cell.dataset.row), Number(cell.dataset.col));
});

els.rotateBtn.addEventListener('click', () => {
  if (phase !== 'placement' || playerBoard.isFleetComplete()) return;
  horizontal = !horizontal;
  updateSetupUI();
});

els.randomizeBtn.addEventListener('click', () => {
  if (phase !== 'placement' || playerBoard.isFleetComplete()) return;
  randomizePlacement();
});

els.resetPlacementBtn.addEventListener('click', () => {
  if (phase !== 'placement') return;
  resetPlacement();
});

els.startBtn.addEventListener('click', startBattle);

els.playAgainBtn.addEventListener('click', playAgain);

els.soundBtn.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  els.soundBtn.textContent = sound.enabled ? 'Sound: On' : 'Sound: Off';
});

// Browsers require a user gesture before audio can start.
document.addEventListener('pointerdown', () => sound.unlock(), { once: true });
document.addEventListener('keydown', () => sound.unlock(), { once: true });

document.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    if (phase === 'placement' && !playerBoard.isFleetComplete()) {
      horizontal = !horizontal;
      updateSetupUI();
    }
  }
});

// Keyboard grid navigation: Tab to a board, arrows move a cursor,
// Enter/Space activates the cell (place ship / fire).
function updateCursor(which) {
  const pos = cursors[which];
  for (const el of [els.playerBoard, els.enemyBoard]) {
    el.querySelectorAll('.cell.cursor').forEach((c) => c.classList.remove('cursor'));
  }
  const boardEl = which === 'player' ? els.playerBoard : els.enemyBoard;
  cellEl(boardEl, pos.r, pos.c).classList.add('cursor');
}

function boardKeydown(which, e) {
  const pos = cursors[which];
  const moves = {
    ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
  };
  if (moves[e.key]) {
    e.preventDefault();
    pos.r = Math.min(BOARD_SIZE - 1, Math.max(0, pos.r + moves[e.key][0]));
    pos.c = Math.min(BOARD_SIZE - 1, Math.max(0, pos.c + moves[e.key][1]));
    updateCursor(which);
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (which === 'player' && phase === 'placement') {
      tryPlaceShip(pos.r, pos.c);
    } else if (which === 'enemy' && phase === 'player') {
      playerFire(pos.r, pos.c);
    }
  }
}

for (const [which, el] of [['player', els.playerBoard], ['enemy', els.enemyBoard]]) {
  el.tabIndex = 0;
  el.addEventListener('keydown', (e) => boardKeydown(which, e));
  el.addEventListener('focus', () => el.classList.add('kb-focus'));
  el.addEventListener('blur', () => el.classList.remove('kb-focus'));
}

// ---------- Init ----------

// Shared SVG gradients referenced by every ship illustration.
const defs = document.createElement('div');
defs.innerHTML = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <linearGradient id="ship-hull" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7e93a8"/>
      <stop offset="0.5" stop-color="#5b7086"/>
      <stop offset="1" stop-color="#42566b"/>
    </linearGradient>
    <linearGradient id="ship-deck" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#9db2c6"/>
      <stop offset="0.5" stop-color="#8499ae"/>
      <stop offset="1" stop-color="#6b8095"/>
    </linearGradient>
  </defs>
</svg>`;
document.body.prepend(defs);

buildBoard(els.playerBoard, true);
buildBoard(els.enemyBoard, false);
updateCursor('player');
updateCursor('enemy');
setPhase('placement');
renderAll();
updateSetupUI();
