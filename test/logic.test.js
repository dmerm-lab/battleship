import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_SIZE, FLEET, Board } from '../js/logic.js';

function freshBoard() {
  return new Board();
}

test('canPlace rejects out-of-bounds placements', () => {
  const b = freshBoard();
  // Carrier size 5 horizontal at col 6 would run off the edge
  assert.equal(b.canPlace(0, 6, true, 5), false);
  // Vertical at row 8 size 4 runs off bottom
  assert.equal(b.canPlace(8, 0, false, 4), false);
  // Negative coordinates
  assert.equal(b.canPlace(-1, 0, true, 2), false);
  assert.equal(b.canPlace(0, -1, true, 2), false);
  // Exactly fitting placements are fine
  assert.equal(b.canPlace(0, 5, true, 5), true);
  assert.equal(b.canPlace(5, 0, false, 5), true);
});

test('canPlace rejects overlapping ships', () => {
  const b = freshBoard();
  assert.ok(b.placeShip('Destroyer', 2, 3, 3, true));
  // Overlapping cell (3,3) and (3,4)
  assert.equal(b.canPlace(3, 3, true, 2), false);
  assert.equal(b.canPlace(3, 4, false, 2), false);
  // Adjacent but not overlapping is fine
  assert.equal(b.canPlace(4, 3, true, 2), true);
  assert.equal(b.canPlace(3, 5, true, 2), true);
});

test('placeShip returns null for invalid placements and does not mutate board', () => {
  const b = freshBoard();
  assert.equal(b.placeShip('Carrier', 5, 0, 8, true), null);
  assert.equal(b.ships.length, 0);
});

test('ships occupy correct cells in both orientations', () => {
  const b = freshBoard();
  b.placeShip('Cruiser', 3, 2, 2, true);
  assert.ok(b.shipAt(2, 2) && b.shipAt(2, 3) && b.shipAt(2, 4));
  assert.equal(b.shipAt(3, 2), null);

  const b2 = freshBoard();
  b2.placeShip('Cruiser', 3, 2, 2, false);
  assert.ok(b2.shipAt(2, 2) && b2.shipAt(3, 2) && b2.shipAt(4, 2));
  assert.equal(b2.shipAt(2, 3), null);
});

test('receiveShot reports miss on water', () => {
  const b = freshBoard();
  b.placeShip('Destroyer', 2, 0, 0, true);
  const res = b.receiveShot(5, 5);
  assert.equal(res.result, 'miss');
});

test('receiveShot reports hit then sunk as ship is destroyed', () => {
  const b = freshBoard();
  b.placeShip('Destroyer', 2, 0, 0, true); // cells (0,0),(0,1)

  const first = b.receiveShot(0, 0);
  assert.equal(first.result, 'hit');
  assert.equal(first.ship.name, 'Destroyer');
  assert.equal(first.ship.isSunk, false);

  const second = b.receiveShot(0, 1);
  assert.equal(second.result, 'sunk');
  assert.equal(second.ship.isSunk, true);
});

test('receiveShot never fires the same cell twice', () => {
  const b = freshBoard();
  b.placeShip('Destroyer', 2, 0, 0, true);
  b.receiveShot(0, 0);
  const again = b.receiveShot(0, 0);
  assert.equal(again.result, 'repeat');
  // Shot count should still be 1
  assert.equal(b.shots.size, 1);
});

test('receiveShot rejects out-of-bounds cells', () => {
  const b = freshBoard();
  assert.equal(b.receiveShot(-1, 0).result, 'invalid');
  assert.equal(b.receiveShot(10, 0).result, 'invalid');
  assert.equal(b.receiveShot(0, 10).result, 'invalid');
});

test('isFleetDestroyed only true when every ship is sunk', () => {
  const b = freshBoard();
  b.placeShip('Destroyer', 2, 0, 0, true);
  b.placeShip('Cruiser', 3, 5, 5, false);

  b.receiveShot(0, 0);
  b.receiveShot(0, 1); // Destroyer sunk
  assert.equal(b.isFleetDestroyed(), false);

  b.receiveShot(5, 5);
  b.receiveShot(6, 5);
  b.receiveShot(7, 5); // Cruiser sunk
  assert.equal(b.isFleetDestroyed(), true);
});

test('isFleetDestroyed is false on empty board', () => {
  const b = freshBoard();
  assert.equal(b.isFleetDestroyed(), false);
});

test('randomizeFleet places the full standard fleet legally', () => {
  const b = freshBoard();
  assert.equal(b.randomizeFleet(), true);
  assert.equal(b.ships.length, FLEET.length);
  // No overlaps: every occupied cell belongs to exactly one ship
  let occupied = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (b.shipAt(r, c)) occupied++;
    }
  }
  const expected = FLEET.reduce((sum, s) => sum + s.size, 0);
  assert.equal(occupied, expected);
});

test('randomizeFleet can be called repeatedly without leftover state', () => {
  const b = freshBoard();
  b.randomizeFleet();
  b.randomizeFleet();
  assert.equal(b.ships.length, FLEET.length);
});
