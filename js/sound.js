// Synthesized sound effects via Web Audio API — no audio assets required.
// Sounds: miss (splash), hit (explosion), sunk (deep blast).
// The AudioContext is created lazily on first user gesture to satisfy
// browser autoplay policies.

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this._noiseBuf = null;
  }

  // Must be called from a user gesture at least once before sounds play.
  unlock() {
    this.ensure();
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.4;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.4 : 0;
  }

  noiseBuffer(duration = 1) {
    if (!this._noiseBuf || this._noiseBuf.duration < duration) {
      const len = Math.ceil(this.ctx.sampleRate * duration);
      this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this._noiseBuf;
  }

  // Filtered noise burst with an exponential gain envelope.
  noise({ dur = 0.5, type = 'lowpass', freq = 800, freqEnd = null, q = 1, gain = 0.5, attack = 0.005 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(dur + 0.1);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, ctx.currentTime);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, ctx.currentTime + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  // Oscillator thump / boom.
  tone({ freq = 100, freqEnd = 40, dur = 0.4, type = 'sine', gain = 0.4 }) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  play(result, who = 'you') {
    if (!this.enabled) return;
    this.ensure();
    if (!this.ctx) return;
    // Slight random detune so repeated sounds don't sound mechanical.
    const detune = () => 0.94 + Math.random() * 0.12;

    if (result === 'miss') {
      // Splash: band-passed noise sweeping down + a soft plip + tiny bubble.
      this.noise({ dur: 0.38, type: 'bandpass', freq: 1400 * detune(), freqEnd: 350, q: 1.4, gain: 0.32 });
      this.tone({ freq: 500 * detune(), freqEnd: 180, dur: 0.18, type: 'sine', gain: 0.08 });
      this.tone({ freq: 900 * detune(), freqEnd: 1400, dur: 0.1, type: 'sine', gain: 0.04 });
    } else if (result === 'hit') {
      // Explosion: lowpassed noise burst + crack + sub thump.
      this.noise({ dur: 0.45, type: 'lowpass', freq: 900 * detune(), freqEnd: 120, gain: 0.5 });
      this.noise({ dur: 0.2, type: 'highpass', freq: 1800, gain: 0.18 });
      this.tone({ freq: 130 * detune(), freqEnd: 38, dur: 0.4, type: 'sine', gain: 0.45 });
      this.tone({ freq: 260 * detune(), freqEnd: 90, dur: 0.25, type: 'triangle', gain: 0.12 });
    } else if (result === 'sunk') {
      // Sinking: longer, deeper blast + rumble tail.
      this.noise({ dur: 0.9, type: 'lowpass', freq: 700 * detune(), freqEnd: 60, gain: 0.6 });
      this.noise({ dur: 0.5, type: 'bandpass', freq: 300, freqEnd: 80, q: 0.8, gain: 0.3 });
      this.tone({ freq: 95 * detune(), freqEnd: 28, dur: 0.85, type: 'sine', gain: 0.55 });
      this.tone({ freq: 55 * detune(), freqEnd: 24, dur: 1.1, type: 'triangle', gain: 0.25 });
    }
  }
}
