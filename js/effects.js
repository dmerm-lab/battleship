// Canvas particle effects for hit/miss cells.
// - Impact: expanding flash + ember sparks
// - Fire: ONE continuous teardrop flame per burning cell, drawn as an
//   animated bezier path with additive blending (no dot particles)
// - Smoke: large soft puffs that merge into a drifting plume
// - Miss: expanding ripple ring + droplets
// One instance per board; canvas covers exactly the 10x10 grid.

const PARTICLE_CAP = 380;
const DPR_CAP = 2;

function el(w, h) {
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

  function smokeSprite(r, gg, bb) {
    const c = el(S, S);
    const g = c.getContext('2d');
    const blobs = [
      [32, 32, 24, 0.5], [44, 24, 17, 0.4], [20, 40, 18, 0.42], [38, 44, 14, 0.35],
    ];
    for (const [x, y, rad, a] of blobs) {
      g.fillStyle = radial(g, x, y, rad, [
        [0, `rgba(${r},${gg},${bb},${a})`], [0.7, `rgba(${r},${gg},${bb},${a * 0.5})`], [1, `rgba(${r},${gg},${bb},0)`],
      ]);
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    return c;
  }

  // Soft orange glow halo drawn behind each flame.
  const glow = el(S, S);
  {
    const g = glow.getContext('2d');
    g.fillStyle = radial(g, 32, 32, 30, [
      [0, 'rgba(255,140,40,0.55)'], [0.5, 'rgba(230,80,10,0.22)'], [1, 'rgba(200,40,0,0)'],
    ]);
    g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
  }

  // Spark: tiny hot dot.
  const spark = el(32, 32);
  {
    const g = spark.getContext('2d');
    g.fillStyle = radial(g, 16, 16, 15, [
      [0, 'rgba(255,255,240,1)'], [0.35, 'rgba(255,210,90,0.95)'],
      [0.7, 'rgba(255,110,20,0.6)'], [1, 'rgba(255,60,0,0)'],
    ]);
    g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
  }

  // Flash: big soft white-orange burst for impacts.
  const flash = el(128, 128);
  {
    const g = flash.getContext('2d');
    g.fillStyle = radial(g, 64, 64, 62, [
      [0, 'rgba(255,255,244,1)'], [0.18, 'rgba(255,236,170,0.95)'],
      [0.42, 'rgba(255,160,60,0.75)'], [0.7, 'rgba(255,70,15,0.25)'], [1, 'rgba(255,50,0,0)'],
    ]);
    g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
  }

  return {
    smoke: smokeSprite(112, 116, 122),   // lit gray
    smokeDark: smokeSprite(64, 66, 74),  // charred plume for sunk ships
    glow, spark, flash,
  };
}

const rand = (a, b) => a + Math.random() * (b - a);
const key = (r, c) => `${r},${c}`;

export class BoardEffects {
  constructor(canvas, boardEl) {
    this.canvas = canvas;
    this.board = boardEl;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.emitters = new Map(); // "r,c" -> { type, phase, r, c, acc timers }
    this.raf = null;
    this.last = 0;
    this.cell = 30;
    this.time = 0;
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
    this.emitters.set(key(row, col), {
      type: result === 'sunk' ? 'smolder' : 'fire',
      phase: rand(0, Math.PI * 2), r: row, c: col,
      sAcc: 0, fAcc: 0, eAcc: 0,
    });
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
      if (!this.emitters.has(k)) {
        const [r, c] = k.split(',').map(Number);
        this.emitters.set(k, { type, phase: rand(0, Math.PI * 2), r, c, sAcc: 0, fAcc: 0, eAcc: 0 });
      }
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

  spawnSmoke(x, y, smolder) {
    this.push({
      kind: 'smoke',
      x: x + rand(-5, 5), y: y - rand(0, 8),
      vx: rand(14, 38), vy: rand(-52, -30),
      t: 0, life: rand(2.8, 4.4),
      size: this.cell * rand(0.55, 0.8) * (smolder ? 1.45 : 1),
      grow: rand(2.0, 2.8), dark: smolder,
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

  // ---------- flame ----------

  // One continuous teardrop flame. Control points wobble with layered sines
  // so the silhouette flickers organically. Additive blend makes it glow.
  drawFlame(cx, baseY, h, w, t, phase, alpha) {
    const ctx = this.ctx;
    const sway = Math.sin(t * 6.1 + phase) * w * 0.22 + Math.sin(t * 9.7 + phase * 1.7) * w * 0.1;
    const sway2 = Math.sin(t * 7.9 + phase * 0.6) * w * 0.28 + Math.sin(t * 12.3 + phase) * w * 0.08;
    const tipX = cx + sway * 1.7;
    const flick = 0.82 + 0.12 * Math.sin(t * 11 + phase * 2.3) + 0.08 * Math.sin(t * 23 + phase);

    const grad = ctx.createLinearGradient(0, baseY, 0, baseY - h);
    grad.addColorStop(0, 'rgba(255,248,205,0.95)');
    grad.addColorStop(0.28, 'rgba(255,205,70,0.9)');
    grad.addColorStop(0.62, 'rgba(255,110,20,0.75)');
    grad.addColorStop(0.88, 'rgba(205,35,0,0.35)');
    grad.addColorStop(1, 'rgba(160,20,0,0)');

    ctx.globalAlpha = Math.max(0, alpha * flick);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.30, baseY);
    ctx.bezierCurveTo(
      cx - w * 0.52 + sway, baseY - h * 0.28,
      cx - w * 0.40 + sway2, baseY - h * 0.62,
      tipX, baseY - h
    );
    ctx.bezierCurveTo(
      cx + w * 0.40 + sway2, baseY - h * 0.62,
      cx + w * 0.52 + sway, baseY - h * 0.28,
      cx + w * 0.30, baseY
    );
    ctx.closePath();
    ctx.fill();
  }

  // Flame + its soft outer glow for one emitter.
  drawEmitterFlame(e) {
    const { ctx } = this;
    const p = this.center(e.r, e.c);
    const smolder = e.type === 'smolder';
    const cell = this.cell;
    const baseY = p.y + cell * 0.30;
    const h = cell * (smolder ? 0.8 : 1.45) * (0.92 + 0.12 * Math.sin(this.time * 2.4 + e.phase));
    const w = cell * (smolder ? 0.38 : 0.5);

    ctx.globalCompositeOperation = 'lighter';

    // Outer glow halo lighting the water around the flame.
    const glowR = cell * (smolder ? 0.75 : 1.0);
    ctx.globalAlpha = smolder ? 0.13 : 0.2;
    ctx.drawImage(this.sprites.glow, p.x - glowR, baseY - glowR * 0.75, glowR * 2, glowR * 1.5);

    this.drawFlame(p.x, baseY, h, w, this.time, e.phase, smolder ? 0.55 : 0.9);

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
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
    this.time += dt;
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
    // Smoke/ember spawn timers per burning cell. Flames are drawn
    // procedurally each frame, so no flame particles are spawned.
    for (const [k, e] of this.emitters) {
      const p = this.center(e.r, e.c);
      const smolder = e.type === 'smolder';
      e.sAcc += dt;
      e.eAcc += dt;
      const smokeEvery = smolder ? 0.18 : 0.32;
      if (e.sAcc >= smokeEvery) { e.sAcc = 0; this.spawnSmoke(p.x, p.y - this.cell * 0.45, smolder); }
      if (smolder && e.eAcc >= 0.6) { e.eAcc = 0; this.spawnEmberDrift(p.x, p.y); }
    }

    const g = 150;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.t += dt;
      if (p.t >= p.life) { this.particles.splice(i, 1); continue; }
      switch (p.kind) {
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

    // Smoke plume first (under flames).
    for (const p of this.particles) {
      if (p.kind !== 'smoke') continue;
      const lt = p.t / p.life;
      const alpha = 0.46 * (1 - Math.max(0, (lt - 0.08) / 0.92)) * (p.dark ? 0.95 : 1);
      const s = p.size * (1 + p.grow * lt);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.drawImage(p.dark ? this.sprites.smokeDark : this.sprites.smoke, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // Miss effects: ripple ring + droplets.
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
    ctx.globalAlpha = 1;

    // Flames (additive glow).
    ctx.globalCompositeOperation = 'lighter';
    for (const e of this.emitters.values()) this.drawEmitterFlame(e);

    // Sparks and impact flashes.
    for (const p of this.particles) {
      const lt = p.t / p.life;
      if (p.kind === 'spark') {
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
    for (const e of this.emitters.values()) {
      const p = this.center(e.r, e.c);
      const smolder = e.type === 'smolder';
      // Static teardrop flame.
      ctx.globalCompositeOperation = 'lighter';
      const glowR = this.cell * (smolder ? 0.75 : 1.0);
      ctx.globalAlpha = smolder ? 0.13 : 0.2;
      ctx.drawImage(this.sprites.glow, p.x - glowR, p.y - glowR * 0.4, glowR * 2, glowR * 1.5);
      this.drawFlame(p.x, p.y + this.cell * 0.3, this.cell * (smolder ? 0.7 : 1.2), this.cell * 0.42, 1.2, e.phase, smolder ? 0.5 : 0.85);
      ctx.globalCompositeOperation = 'source-over';
      // Static smoke puffs.
      for (let i = 0; i < (smolder ? 4 : 3); i++) {
        const s = this.cell * (0.7 + i * 0.35) * (smolder ? 1.3 : 1);
        ctx.globalAlpha = 0.32 - i * 0.06;
        ctx.drawImage(
          smolder ? this.sprites.smokeDark : this.sprites.smoke,
          p.x - s / 2 + i * this.cell * 0.12,
          p.y - this.cell * 0.7 - i * this.cell * 0.5,
          s, s
        );
      }
    }
    ctx.globalAlpha = 1;
  }
}
