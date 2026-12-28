// Pure game logic for Battleship. No DOM access — unit-testable in Node.

export const BOARD_SIZE = 10;

export const FLEET = [
  { name: 'Carrier', size: 5 },
  { name: 'Battleship', size: 4 },
  { name: 'Cruiser', size: 3 },
  { name: 'Submarine', size: 3 },
  { name: 'Destroyer', size: 2 },
];

export const SHIP_NAMES = FLEET.map((s) => s.name);

export class Ship {
  constructor(name, size) {
    this.id = name;
    this.name = name;
    this.size = size;
    this.cells = []; // [{row, col}]
    this.hits = new Set(); // "row,col" strings that have been hit
  }

  occupies(row, col) {
    return this.cells.some((c) => c.row === row && c.col === col);
  }

  isHit(row, col) {
    return this.hits.has(`${row},${col}`);
  }

  hit(row, col) {
    this.hits.add(`${row},${col}`);
  }

  get isSunk() {
    return this.hits.size === this.size;
  }
}

export class Board {
  constructor() {
    // grid[row][col] = Ship or null
    this.grid = Array.from({ length: BOARD_SIZE }, () =>
      Array.from({ length: BOARD_SIZE }, () => null)
    );
    this.ships = [];
    this.shots = new Set(); // every cell ever fired at, "row,col"
  }

  key(row, col) {
    return `${row},${col}`;
  }

  inBounds(row, col) {
    return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
  }

  shipAt(row, col) {
    return this.grid[row][col];
  }

  hasFired(row, col) {
    return this.shots.has(this.key(row, col));
  }

  // Cells a ship of `size` would occupy starting at (row, col).
  cellsFor(row, col, horizontal, size) {
    const cells = [];
    for (let i = 0; i < size; i++) {
      cells.push({ row: row + (horizontal ? 0 : i), col: col + (horizontal ? i : 0) });
    }
    return cells;
  }

  canPlace(row, col, horizontal, size) {
    const cells = this.cellsFor(row, col, horizontal, size);
    return cells.every(
      (c) => this.inBounds(c.row, c.col) && !this.grid[c.row][c.col]
    );
  }

  // Places a ship. Returns the Ship on success, null if invalid.
  placeShip(name, size, row, col, horizontal) {
    if (!this.canPlace(row, col, horizontal, size)) return null;
    const ship = new Ship(name, size);
    for (const c of this.cellsFor(row, col, horizontal, size)) {
      this.grid[c.row][c.col] = ship;
      ship.cells.push(c);
    }
    this.ships.push(ship);
    return ship;
  }

  removeShip(ship) {
    for (const c of ship.cells) this.grid[c.row][c.col] = null;
    this.ships = this.ships.filter((s) => s !== ship);
  }

  // Places the full standard fleet at random. Returns true on success.
  randomizeFleet(rng = Math.random) {
    this.clearShips();
    // Retry whole fleet on rare failure; per-ship retry is virtually always enough.
    for (const spec of FLEET) {
      let placed = false;
      for (let attempts = 0; attempts < 1000 && !placed; attempts++) {
        const horizontal = rng() < 0.5;
        const row = Math.floor(rng() * BOARD_SIZE);
        const col = Math.floor(rng() * BOARD_SIZE);
        placed = this.placeShip(spec.name, spec.size, row, col, horizontal) !== null;
      }
      if (!placed) {
        this.clearShips();
        return false;
      }
    }
    return true;
  }

  clearShips() {
    this.grid = Array.from({ length: BOARD_SIZE }, () =>
      Array.from({ length: BOARD_SIZE }, () => null)
    );
    this.ships = [];
  }

  isFleetComplete() {
    return this.ships.length === FLEET.length;
  }

  // Fire at a cell. Returns:
  //   { result: 'repeat' }                          — already fired here
  //   { result: 'miss' }                            — water
  //   { result: 'hit', ship }                       — ship damaged
  //   { result: 'sunk', ship }                      — ship destroyed
  //   { result: 'invalid' }                         — out of bounds
  receiveShot(row, col) {
    if (!this.inBounds(row, col)) return { result: 'invalid' };
    const k = this.key(row, col);
    if (this.shots.has(k)) return { result: 'repeat' };
    this.shots.add(k);

    const ship = this.grid[row][col];
    if (!ship) return { result: 'miss' };

    ship.hit(row, col);
    return { result: ship.isSunk ? 'sunk' : 'hit', ship };
  }

  isFleetDestroyed() {
    return this.ships.length > 0 && this.ships.every((s) => s.isSunk);
  }

  remainingShips() {
    return this.ships.filter((s) => !s.isSunk);
  }
}

// ---------------------------------------------------------------------------
// AI opponent: hunt/target strategy.
//   Hunt  — random shots on a checkerboard (every ship is >= 2 cells).
//   Target— after a hit, fire orthogonally adjacent cells; once two hits line
//           up, extend along that axis. Never fires the same cell twice.
// ---------------------------------------------------------------------------
export class BattleshipAI {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.fired = new Set();
    this.misses = new Set(); // fired cells that were misses (block placements)
    this.sunkNames = new Set(); // names of ships already sunk
    this.sunkCells = new Set(); // cells occupied by sunk ships (block placements)
    this.pending = new Map(); // ship.id -> [{row,col}] unresolved hits
    this.targets = []; // prioritized candidate cells
  }

  key(row, col) {
    return `${row},${col}`;
  }

  _inBounds(row, col) {
    return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
  }

  _isFired(row, col) {
    return this.fired.has(this.key(row, col));
  }

  _pushCandidate(list, row, col) {
    if (
      this._inBounds(row, col) &&
      !this._isFired(row, col) &&
      !list.some((c) => c.row === row && c.col === col)
    ) {
      list.push({ row, col });
    }
  }

  // Recompute target queue from all unresolved hits.
  _rebuildTargets() {
    const candidates = [];
    for (const hits of this.pending.values()) {
      if (hits.length === 0) continue;

      // If we have 2+ aligned hits, extend along that axis first.
      const sameRow = hits.every((h) => h.row === hits[0].row);
      const sameCol = hits.every((h) => h.col === hits[0].col);
      if (hits.length >= 2 && (sameRow || sameCol)) {
        if (sameRow) {
          const row = hits[0].row;
          const cols = hits.map((h) => h.col);
          this._pushCandidate(candidates, row, Math.min(...cols) - 1);
          this._pushCandidate(candidates, row, Math.max(...cols) + 1);
        } else {
          const col = hits[0].col;
          const rows = hits.map((h) => h.row);
          this._pushCandidate(candidates, Math.min(...rows) - 1, col);
          this._pushCandidate(candidates, Math.max(...rows) + 1, col);
        }
        continue;
      }

      // Otherwise probe orthogonally around every unresolved hit.
      for (const h of hits) {
        this._pushCandidate(candidates, h.row - 1, h.col);
        this._pushCandidate(candidates, h.row + 1, h.col);
        this._pushCandidate(candidates, h.row, h.col - 1);
        this._pushCandidate(candidates, h.row, h.col + 1);
      }
    }
    this.targets = candidates;
  }

  // Pick the next cell to fire at.
  nextShot() {
    while (this.targets.length > 0) {
      const t = this.targets.shift();
      if (!this._isFired(t.row, t.col)) return t;
    }

    // Hunt mode: prefer checkerboard parity, fall back to any unfired cell.
    const parity = [];
    const rest = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (!this._isFired(r, c)) {
          ((r + c) % 2 === 0 ? parity : rest).push({ row: r, col: c });
        }
      }
    }
    const pool = parity.length > 0 ? parity : rest;
    if (pool.length === 0) return null; // board exhausted
    return pool[Math.floor(this.rng() * pool.length)];
  }

  // Record the outcome of a shot so targeting state stays consistent.
  // `ship` is the Ship object (or null on miss); pass result from Board.receiveShot.
  recordShot(row, col, result, ship = null) {
    this.fired.add(this.key(row, col));
    if (result === 'miss') this.misses.add(this.key(row, col));

    if (result === 'hit' || result === 'sunk') {
      const id = ship ? ship.id : `unknown-${row},${col}`;
      if (!this.pending.has(id)) this.pending.set(id, []);
      this.pending.get(id).push({ row, col });
    }
    if (result === 'sunk' && ship) {
      this.pending.delete(ship.id);
      this.sunkNames.add(ship.name);
      for (const c of ship.cells) this.sunkCells.add(this.key(c.row, c.col));
    }
    this._rebuildTargets();
  }
}

// Easy: pure random shots, never repeats.
export class RandomAI {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.fired = new Set();
  }

  nextShot() {
    const open = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (!this.fired.has(`${r},${c}`)) open.push({ row: r, col: c });
      }
    }
    if (!open.length) return null;
    return open[Math.floor(this.rng() * open.length)];
  }

  recordShot(row, col) {
    this.fired.add(`${row},${col}`);
  }
}

// Hard: hunt/target like BattleshipAI, but the hunt phase uses a
// probability-density map — each unfired cell is scored by how many legal
// placements of the remaining fleet could cover it.
export class ProbabilityAI extends BattleshipAI {
  // A placement is legal for probability purposes if it stays on the board
  // and covers no known miss and no cell of an already-sunk ship. Fired hit
  // cells are fine — they're part of a live ship.
  _placementOK(cells) {
    return cells.every((c) => {
      if (c.row < 0 || c.row >= BOARD_SIZE || c.col < 0 || c.col >= BOARD_SIZE) return false;
      const k = this.key(c.row, c.col);
      return !this.misses.has(k) && !this.sunkCells.has(k);
    });
  }

  _remainingSizes() {
    return FLEET.filter((s) => !this.sunkNames.has(s.name)).map((s) => s.size);
  }

  nextShot() {
    // Target mode first (inherited queue).
    while (this.targets.length > 0) {
      const t = this.targets.shift();
      if (!this._isFired(t.row, t.col)) return t;
    }

    const sizes = this._remainingSizes();
    if (!sizes.length) return null;

    const scores = new Map(); // "r,c" -> count
    for (const size of sizes) {
      for (const horizontal of [true, false]) {
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            const cells = [];
            for (let i = 0; i < size; i++) {
              cells.push({ row: r + (horizontal ? 0 : i), col: c + (horizontal ? i : 0) });
            }
            if (!this._placementOK(cells)) continue;
            for (const cell of cells) {
              const k = this.key(cell.row, cell.col);
              if (this._isFired(cell.row, cell.col)) continue; // can't shoot there anyway
              scores.set(k, (scores.get(k) || 0) + 1);
            }
          }
        }
      }
    }

    let best = null;
    let bestScore = 0;
    const ties = [];
    for (const [k, s] of scores) {
      if (s > bestScore) { bestScore = s; ties.length = 0; ties.push(k); }
      else if (s === bestScore) ties.push(k);
    }
    if (ties.length) {
      const [r, c] = ties[Math.floor(this.rng() * ties.length)].split(',').map(Number);
      return { row: r, col: c };
    }
    // Fallback: any unfired cell (shouldn't happen, but never stall).
    return super.nextShot();
  }
}
