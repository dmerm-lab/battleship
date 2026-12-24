// Canvas particle effects for hit/miss cells: explosion flash, sparks,
// flickering flames, rising smoke, splash rings. One instance per board.
// All positions are in CSS pixels relative to the grid area (canvas covers
// exactly the 10x10 cells, so cell = width/10).

const PARTICLE_CAP = 420;
const DPR_CAP = 2;

function el(tag, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function radial(g, x, y, r, stops) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  return gr;
}

// Pre-rendered soft sprites — drawImage is far cheaper than per-particle
// gradient fills, which keeps many simultaneous particles smooth.
function makeSprites() {
  const S = 64;

  // Smoke: several offset soft blobs for an irregular puff edge.
  const smoke = el('canvas', S, S);
  {
    const g = smoke.getContext('2d');
    const blobs = [
      [32, 32, 24, 0.5], [44, 24, 17, 0.4], [20, 40, 18, 0.42], [38, 44, 14, 0.35],
    ];
    for (const [x, y, r, a] of blobs) {
      g.fillStyle = radial(g, x, y, r, [
        [0, `rgba(110,114,120,${a})`], [0.7, `rgba(110,114,120,${a * 0.5})`], [1, 'rgba(110,114,120,0)'],
      ]);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }

  // Flame: teardrop-ish radial gradient, stretched vertically when drawn.
  const flame = el('canvas', S, S);
  {
    const g = flame.getContext('2d');
    g.fillStyle = radial(g, 32, 40, 30, [
      [0, '#fff8c9'], [0.22, '#ffd23e'], [0.5, '#ff8a1e'],
      [0.78, 'rgba(214,58,0,0.85)'], [1, 'rgba(110,10,0,0)'],
    ]);
    g.beginPath(); g.ellipse(32, 36, 22, 30, 0, 0, Math.PI * 2); g.fill();
    // darker outer lick for irregular silhouette
    g.fillStyle = radial(g, 30, 44, 18, [
      [0, 'rgba(140,20,0,0.7)'], [1, 'rgba(140,20,0,0)'],
    ]);
    g.beginPath(); g.ellipse(30, 44, 16, 20, 0, 0, Math.PI * 2); g.fill();
  }

  // Spark: tiny hot dot.
  const spark = el('canvas', 32, 32);
  {
    const g = spark.getContext('2d');
    g.fillStyle = radial(g, 16, 16, 15, [
      [0, 'rgba(255,255,240,1)'], [0.35, 'rgba(255,210,90,0.95)'],
      [0.7, 'rgba(255,110,20,0.6)'], [1, 'rgba(255,60,0,0)'],
    ]);
    g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  }

  // Flash: big soft white-orange burst for impacts.
  const flash = el('canvas', 128, 128);
  {
    const g = flash.getContext('2d');
    g.fillStyle = radial(g, 64, 64, 62, [
      [0, 'rgba(255,255,244,1)'], [0.18, 'rgba(255,236,170,0.95)'],
      [0.42, 'rgba(255,160,60,0.75)'], [0.7, 'rgba(255,70,15,0.25)'], [1, 'rgba(255,50,0,0)'],
    ]);
    g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
  }

  return { smoke, flame, spark, flash };
}

const rand = (a, b) => a + Math.random() * (b - a);
const key = (r, c) => `${r},${c}`;

export class BoardEffects {
  constructor(canvas, boardEl) {
    this.canvas = canvas;
    this.board = boardEl;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.emitters = new Map(); // "r,c" -> { type: 'fire'|'smolder', acc }
    this.raf = null;
    this.last = 0;
    this.cell = 30;
    this.sprites = makeSprites();
    this.reduced = false;

    this._mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this._mq.matches;
    this._onMq = (e) => {
      this.reduced = e.matches;
      this.sync();
    };
    this._mq.addEventListener('change', this._onMq);

    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(canvas.parentElement);
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
    this.cell = w / 10;
    this.clear();
    if (this.reduced) this.drawStatic();
  }

  center(r, c) {
    return { x: (c + 0.5) * this.cell, y: (r + 0.5) * this.cell };
  }

  clear() {
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  // One-shot impact effects. result: 'hit' | 'sunk' | 'miss'
  impact(row, col, result) {
    const { x, y } = this.center(row, col);
    if (result === 'miss') {
      this.spawnSplash(x, y);
      return;
    }
    this.spawnFlash(x, y);
    this.spawnSparks(x, y, result === 'sunk' ? 14 : 8);
    if (result === 'sunk') {
      // Extra soot burst so the sinking reads immediately.
      for (let i = 0; i < 6; i++) this.spawnSmoke(x + rand(-8, 8), y + rand(-6, 6), true);
    }
    this.emitters.set(key(row, col), { type: result === 'sunk' ? 'smolder' : 'fire', acc: 0 });
    if (this.reduced) this.drawStatic();
  }

  // Reconcile emitters with the DOM: every .hit cell burns, every .sunk cell
  // smolders. Called after each render.
  sync() {
    const want = new Map();
    this.board._cells.forEach((cell, i) => {
      const r = (i / 10) | 0;
      const c = i % 10;
      if (cell.classList.contains('sunk')) want.set(key(r, c), 'smolder');
      else if (cell.classList.contains('hit')) want.set(key(r, c), 'fire');
    });
    for (const [k, e] of this.emitters) {
      if (!want.has(k)) this.emitters.delete(k);
      else if (want.get(k) !== e.type) e.type = want.get(k);
    }
    for (const [k, type] of want) {
      if (!this.emitters.has(k)) this.emitters.set(k, { type, acc: 0 });
    }
    if (this.reduced) this.drawStatic();
    else this.ensureLoop();
  }

  reset() {
    this.particles = [];
    this.emitters.clear();
    this.clear();
  }

  destroy() {
    this._ro.disconnect();
    this._mq.removeEventListener('change', this._onMq);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  // ---------- spawning ----------

  push(p) {
    if (this.particles.length >= PARTICLE_CAP) {
      // Drop the oldest smoke first to protect flashes/sparks.
      const i = this.particles.findIndex((q) => q.kind === 'smoke');
      this.particles.splice(i === -1 ? 0 : i, 1);
    }
    this.particles.push(p);
  }

  spawnFlash(x, y) {
    this.push({
      kind: 'flash', x, y, t: 0, life: 0.3,
      r0: this.cell * 0.12, r1: this.cell * 1.05,
    });
  }

  spawnSparks(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI * 0.85, -Math.PI * 0.15); // upward bias
      const sp = rand(70, 200);
      this.push({
        kind: 'spark', x: x + rand(-6, 6), y: y + rand(-6, 6),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        t: 0, life: rand(0.35, 0.75),
        size: this.cell * rand(0.05, 0.11), phase: rand(0, 6.28),
      });
    }
  }

  spawnFlame(x, y, smolder) {
    this.push({
      kind: 'flame',
      x: x + rand(-0.3, 0.3) * this.cell,
      y: y + rand(0.02, 0.42) * this.cell,
      vx: rand(-8, 8), vy: rand(-70, -38),
      t: 0, life: rand(0.4, 0.65),
      size: this.cell * rand(0.5, 0.68) * (smolder ? 0.65 : 1),
      phase: rand(0, 6.28), dim: smolder ? 0.5 : 1,
    });
  }

  spawnSmoke(x, y, big = false) {
    const smolder = big; // sunk smoke is bigger/darker
    this.push({
      kind: 'smoke',
      x: x + rand(-4, 4), y: y + rand(-4, 2),
      vx: rand(10, 30), vy: rand(-46, -26),
      t: 0, life: rand(2.4, 3.6),
      size: this.cell * rand(0.34, 0.48) * (smolder ? 1.5 : 1),
      grow: rand(1.6, 2.3), dark: smolder ? 1.25 : 1,
    });
  }

  spawnEmberDrift(x, y) {
    this.push({
      kind: 'spark',
      x: x + rand(-8, 8), y: y - rand(0, 6),
      vx: rand(-6, 14), vy: rand(-46, -26),
      t: 0, life: rand(0.9, 1.6),
      size: this.cell * rand(0.03, 0.06), phase: rand(0, 6.28),
    });
  }

  spawnSplash(x, y) {
    this.push({ kind: 'ring', x, y, t: 0, life: 0.6, r0: this.cell * 0.12, r1: this.cell * 0.9 });
    for (let i = 0; i < 6; i++) {
      const a = rand(-Math.PI, 0);
      const sp = rand(30, 90);
      this.push({
        kind: 'drop',
        x: x + rand(-4, 4), y: y + rand(-4, 4),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        t: 0, life: rand(0.35, 0.6),
        size: this.cell * rand(0.04, 0.08),
      });
    }
  }

  // ---------- loop ----------

  ensureLoop() {
    if (this.raf || this.reduced) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  tick(t) {
    const dt = Math.min((t - this.last) / 1000, 0.05);
    this.last = t;
    this.step(dt);
    this.render();
    if (this.particles.length || this.emitters.size) {
      this.raf = requestAnimationFrame((tt) => this.tick(tt));
    } else {
      this.raf = null;
      this.clear();
    }
  }

  step(dt) {
    // Spawn flame/smoke/ember particles on per-emitter timers.
    for (const [k, e] of this.emitters) {
      const [r, c] = k.split(',').map(Number);
      const p = this.center(r, c);
      const smolder = e.type === 'smolder';
      e.sAcc = (e.sAcc || 0) + dt;
      e.fAcc = (e.fAcc || 0) + dt;
      e.eAcc = (e.eAcc || 0) + dt;
      const smokeEvery = smolder ? 0.16 : 0.3;
      const flameEvery = smolder ? 0.14 : 0.085;
      if (e.sAcc >= smokeEvery) { e.sAcc = 0; this.spawnSmoke(p.x, p.y, smolder); }
      if (e.fAcc >= flameEvery) { e.fAcc = 0; this.spawnFlame(p.x, p.y, smolder); }
      if (smolder && e.eAcc >= 0.55) { e.eAcc = 0; this.spawnEmberDrift(p.x, p.y); }
    }

    const g = 150;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      if (p.t >= p.life) { this.particles.splice(i, 1); continue; }
      switch (p.kind) {
        case 'flame':
          p.x += (p.vx + Math.sin(p.t * 9 + p.phase) * 14) * dt;
          p.y += p.vy * dt;
          p.vy *= 1 - 0.6 * dt;
          break;
        case 'smoke':
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy *= 1 - 0.25 * dt;
          break;
        case 'spark':
          p.vy += g * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          break;
        case 'drop':
          p.vy += g * 0.7 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          break;
        case 'flash':
        case 'ring':
          break;
      }
    }
  }

  render() {
    const { ctx } = this;
    this.clear();

    // Smoke under everything else.
    for (const p of this.particles) {
      if (p.kind !== 'smoke') continue;
      const lt = p.t / p.life;
      const alpha = 0.5 * (1 - Math.max(0, (lt - 0.12) / 0.88)) * (p.dark > 1 ? 0.85 : 1);
      const s = p.size * (1 + p.grow * lt);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.drawImage(this.sprites.smoke, p.x - s / 2, p.y - s / 2, s, s);
    }

    // Rings and drops (miss).
    for (const p of this.particles) {
      const lt = p.t / p.life;
      if (p.kind === 'ring') {
        const ease = 1 - (1 - lt) * (1 - lt);
        const r = p.r0 + (p.r1 - p.r0) * ease;
        ctx.globalAlpha = 0.75 * (1 - lt);
        ctx.strokeStyle = 'rgba(170,220,255,0.9)';
        ctx.lineWidth = Math.max(1, this.cell * 0.05 * (1 - lt * 0.6));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'drop') {
        ctx.globalAlpha = 0.8 * (1 - lt);
        ctx.fillStyle = 'rgba(190,225,255,0.9)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Flames, sparks, flashes — additive for glow.
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      const lt = p.t / p.life;
      if (p.kind === 'flame') {
        const flicker = 0.78 + 0.16 * Math.sin(p.t * 31 + p.phase) + 0.1 * Math.sin(p.t * 57 + p.phase * 2.7);
        const s = p.size * (1 - 0.65 * lt);
        ctx.globalAlpha = Math.max(0, (1 - lt) * flicker * p.dim);
        ctx.drawImage(this.sprites.flame, p.x - s / 2, p.y - s * 0.95, s, s * 1.9);
      } else if (p.kind === 'spark') {
        const flicker = 0.7 + 0.3 * Math.sin(p.t * 40 + p.phase);
        ctx.globalAlpha = Math.max(0, (1 - lt) * flicker);
        const s = p.size * 2.4;
        ctx.drawImage(this.sprites.spark, p.x - s / 2, p.y - s / 2, s, s);
      } else if (p.kind === 'flash') {
        const ease = 1 - (1 - lt) * (1 - lt);
        const r = p.r0 + (p.r1 - p.r0) * ease;
        ctx.globalAlpha = (1 - lt) * 0.95;
        ctx.drawImage(this.sprites.flash, p.x - r, p.y - r, r * 2, r * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // Static frame for prefers-reduced-motion: one flame + smoke puffs per
  // burning cell, no animation.
  drawStatic() {
    this.clear();
    const { ctx } = this;
    for (const [k, e] of this.emitters) {
      const [r, c] = k.split(',').map(Number);
      const p = this.center(r, c);
      const smolder = e.type === 'smolder';
      const fs = this.cell * (smolder ? 0.55 : 0.8);
      ctx.globalAlpha = smolder ? 0.5 : 0.8;
      ctx.drawImage(this.sprites.flame, p.x - fs / 2, p.y - fs * 0.6, fs, fs * 1.7);
      for (let i = 0; i < (smolder ? 3 : 2); i++) {
        const s = this.cell * (0.5 + i * 0.18) * (smolder ? 1.3 : 1);
        ctx.globalAlpha = 0.3 - i * 0.07;
        ctx.drawImage(
          this.sprites.smoke,
          p.x - s / 2 + i * this.cell * 0.14,
          p.y - s * 0.8 - i * this.cell * 0.28,
          s, s
        );
      }
    }
    ctx.globalAlpha = 1;
  }
}
