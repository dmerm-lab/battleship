import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board, BattleshipAI, BOARD_SIZE } from '../js/logic.js';

// Deterministic RNG for reproducible tests
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boardWithFleet(seed = 42) {
  const b = new Board();
  b.randomizeFleet(mulberry32(seed));
  return b;
}

test('AI never fires at the same cell twice across a full game', () => {
  const board = boardWithFleet(7);
  const ai = new BattleshipAI(mulberry32(99));
  const seen = new Set();

  let guard = 0;
  while (!board.isFleetDestroyed() && guard < BOARD_SIZE * BOARD_SIZE + 10) {
    guard++;
    const shot = ai.nextShot();
    assert.ok(shot, 'AI should always have a shot until board is exhausted');
    const k = `${shot.row},${shot.col}`;
    assert.ok(!seen.has(k), `AI repeated shot at ${k}`);
    seen.add(k);

    const result = board.receiveShot(shot.row, shot.col);
    assert.notEqual(result.result, 'repeat');
    ai.recordShot(shot.row, shot.col, result.result, result.ship || null);
  }

  assert.equal(board.isFleetDestroyed(), true, 'AI should sink the fleet within 100 shots');
  assert.equal(seen.size, board.shots.size);
});

test('AI targets adjacent cells after a hit', () => {
  const board = boardWithFleet(3);
  const ai = new BattleshipAI(mulberry32(5));

  // Find an occupied cell and force the AI to "hit" it by feeding recordShot
  // directly: simulate by firing until first hit.
  let firstHit = null;
  for (let i = 0; i < 100 && !firstHit; i++) {
    const shot = ai.nextShot();
    const result = board.receiveShot(shot.row, shot.col);
    ai.recordShot(shot.row, shot.col, result.result, result.ship || null);
    if (result.result === 'hit' || result.result === 'sunk') firstHit = shot;
  }
  assert.ok(firstHit, 'expected at least one hit within 100 shots');

  // Next shot must be orthogonally adjacent to that hit
  const next = ai.nextShot();
  const dr = Math.abs(next.row - firstHit.row);
  const dc = Math.abs(next.col - firstHit.col);
  assert.ok(dr + dc === 1, `expected adjacent shot, got (${next.row},${next.col}) vs (${firstHit.row},${firstHit.col})`);
});

test('AI extends along the line once direction is known', () => {
  const board = new Board();
  // Place a horizontal Cruiser at row 4, cols 4-6
  board.placeShip('Cruiser', 3, 4, 4, true);

  const ai = new BattleshipAI(() => 0.5); // deterministic-ish rng

  // Manually feed two aligned hits
  ai.recordShot(4, 4, 'hit', board.shipAt(4, 4));
  ai.recordShot(4, 5, 'hit', board.shipAt(4, 5));

  // The next shot must extend the horizontal line: (4,3) or (4,6)
  const next = ai.nextShot();
  assert.equal(next.row, 4);
  assert.ok(next.col === 3 || next.col === 6, `expected line extension, got (${next.row},${next.col})`);
});

test('AI nextShot returns null when board is exhausted', () => {
  const ai = new BattleshipAI(mulberry32(1));
  // Fire at every cell
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const shot = ai.nextShot();
      ai.recordShot(shot.row, shot.col, 'miss', null);
    }
  }
  assert.equal(ai.nextShot(), null);
});
