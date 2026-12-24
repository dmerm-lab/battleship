import { BOARD_SIZE, FLEET, Board, BattleshipAI } from './logic.js';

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
};

// Game state
let phase = 'placement'; // 'placement' | 'player' | 'ai' | 'over'
let playerBoard = new Board();
let enemyBoard = new Board();
let ai = new BattleshipAI();
let fleetQueue = [...FLEET]; // ships still to place, in order
let horizontal = true;
let aiTimer = null;

// ---------- Board construction ----------

function buildBoard(el, isPlayer) {
  el.innerHTML = '';
  el.classList.add('board');
  if (isPlayer) el.classList.add('player');
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.row = r;
      cell.dataset.col = c;
      el.appendChild(cell);
    }
  }
}

function cellEl(boardEl, row, col) {
  return boardEl.children[row * BOARD_SIZE + col];
}

// CSS classes describing a ship cell's position along the hull:
// orientation (ship-h / ship-v) and role (ship-bow / ship-mid / ship-stern).
function shipPartClass(ship, row, col) {
  const orient = ship.cells[0].row === ship.cells[1].row ? 'ship-h' : 'ship-v';
  const idx = ship.cells.findIndex((c) => c.row === row && c.col === col);
  const part =
    idx === 0 ? 'ship-bow' : idx === ship.cells.length - 1 ? 'ship-stern' : 'ship-mid';
  return `${orient} ${part}`;
}

// ---------- Rendering ----------

function renderPlayerBoard() {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const el = cellEl(els.playerBoard, r, c);
      const ship = playerBoard.shipAt(r, c);
      el.className = 'cell' + (ship ? ` ship ${shipPartClass(ship, r, c)}` : '');
      if (ship && ship.isHit(r, c)) {
        el.classList.add(ship.isSunk ? 'sunk' : 'hit');
      } else if (ship && playerBoard.hasFired(r, c)) {
        el.classList.add('miss');
      }
    }
  }
}

function renderEnemyBoard() {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const el = cellEl(els.enemyBoard, r, c);
      el.className = 'cell';
      if (!enemyBoard.hasFired(r, c)) continue;
      const ship = enemyBoard.shipAt(r, c);
      if (ship && ship.isHit(r, c)) {
        if (ship.isSunk) {
          // Wreck is revealed — show the hull shape, charred.
          el.className = `cell ship sunk ${shipPartClass(ship, r, c)}`;
        } else {
          el.classList.add('hit');
        }
      } else {
        el.classList.add('miss');
      }
    }
  }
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
  renderPlayerBoard();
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
  ai = new BattleshipAI();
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
  els.gameOver.classList.remove('hidden');
}

function playerFire(row, col) {
  if (phase !== 'player') return;
  if (enemyBoard.hasFired(row, col)) return; // already fired — ignore

  const result = enemyBoard.receiveShot(row, col);
  if (result.result === 'invalid' || result.result === 'repeat') return;

  describeShot('you', result);
  renderEnemyBoard();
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

  describeShot('enemy', result);
  renderPlayerBoard();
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
  ai = new BattleshipAI();
  fleetQueue = [...FLEET];
  horizontal = true;
  els.battleLog.innerHTML = '';
  els.gameOver.classList.add('hidden');
  setPhase('placement');
  renderAll();
  updateSetupUI();
  els.turnIndicator.textContent = 'Deploy your ships to begin.';
}

// ---------- Events ----------

els.playerBoard.addEventListener('click', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell || phase !== 'placement') return;
  tryPlaceShip(Number(cell.dataset.row), Number(cell.dataset.col));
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

document.addEventListener('keydown', (e) => {
  if (e.key === 'r' || e.key === 'R') {
    if (phase === 'placement' && !playerBoard.isFleetComplete()) {
      horizontal = !horizontal;
      updateSetupUI();
    }
  }
});

// ---------- Init ----------

buildBoard(els.playerBoard, true);
buildBoard(els.enemyBoard, false);
setPhase('placement');
renderAll();
updateSetupUI();
