/** All sounds are synthesised with the Web Audio API – no audio files. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private verb: ConvolverNode | null = null;
  private buses: Record<'sfx' | 'ui' | 'ambient', GainNode> | null = null;
  private vol = { master: 0.8, sfx: 0.8, ui: 0.6, ambient: 0.35, muted: false };
  enabled = true;
  /** Christmas theme: layer sleigh bells and celesta chimes over key moments. */
  festive = false;
  /** Called once with the AudioContext after the first user gesture creates it. */
  onUnlock?: (ctx: AudioContext) => void;

  /** Live volume control: master → { sfx, ui, ambient } buses. */
  setVolumes(v: { master: number; sfx: number; ui: number; ambient: number; muted: boolean }) {
    this.vol = { ...v };
    this.enabled = !v.muted;
    if (!this.ctx || !this.master || !this.buses) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.muted ? 0 : v.master * 0.7, t, 0.03);
    this.buses.sfx.gain.setTargetAtTime(v.sfx, t, 0.03);
    this.buses.ui.gain.setTargetAtTime(v.ui, t, 0.03);
    this.buses.ambient.gain.setTargetAtTime(v.ambient, t, 0.2);
  }

  /** Looping procedural surf: brown-ish noise with slow swells, panned wide. */
  private startAmbient() {
    const ctx = this.ctx!;
    for (const [pan, rate, depth] of [[-0.6, 0.07, 0.5], [0.6, 0.053, 0.45]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.35;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.3;
      const swell = ctx.createGain(); swell.gain.value = 0.35;
      const lfo = ctx.createOscillator(); lfo.frequency.value = rate;
      const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.28 * depth;
      lfo.connect(lfoGain).connect(swell.gain);
      const lfo2 = ctx.createOscillator(); lfo2.frequency.value = rate * 1.7;
      const lfo2Gain = ctx.createGain(); lfo2Gain.gain.value = 220;
      lfo2.connect(lfo2Gain).connect(lp.frequency);
      const p = ctx.createStereoPanner(); p.pan.value = pan;
      src.connect(lp).connect(swell).connect(p).connect(this.buses!.ambient);
      src.start(); lfo.start(); lfo2.start();
    }
  }

  /** Must be called from a user gesture (browser autoplay policy). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
      const mk = () => { const g = this.ctx!.createGain(); g.connect(this.master!); return g; };
      this.buses = { sfx: mk(), ui: mk(), ambient: mk() };
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      // small synthetic room reverb
      const ir = this.ctx.createBuffer(2, this.ctx.sampleRate * 1.2, this.ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const ch = ir.getChannelData(c);
        for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 3);
      }
      this.verb = this.ctx.createConvolver();
      this.verb.buffer = ir;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.18;
      this.verb.connect(wet).connect(this.buses.sfx);
      this.startAmbient();
      this.setVolumes(this.vol);
      this.onUnlock?.(this.ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ready(): AudioContext | null {
    return this.enabled && this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  private uiMode = false;
  private out(node: AudioNode, reverb = false) {
    node.connect(this.uiMode ? this.buses!.ui : this.buses!.sfx);
    if (reverb && this.verb) node.connect(this.verb);
  }

  private noiseBurst(t: number, dur: number, type: BiquadFilterType, freq: number, q: number, gain: number, reverb = false) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g);
    this.out(g, reverb);
    src.start(t, Math.random() * 0.5, dur + 0.05);
    return f;
  }

  private tone(t: number, freq: number, dur: number, type: OscillatorType, gain: number, endFreq?: number, reverb = false) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    this.out(g, reverb);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** A single wooden die impact. */
  diceHit(strength = 1) {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const tt = t + i * (0.015 + Math.random() * 0.03);
      this.noiseBurst(tt, 0.05, 'bandpass', 1800 + Math.random() * 1600, 4, 0.5 * strength);
      this.tone(tt, 500 + Math.random() * 400, 0.06, 'triangle', 0.25 * strength, 300);
    }
  }

  /** Full rattle (used when dice animation is skipped). */
  diceRoll() {
    const ctx = this.ready(); if (!ctx) return;
    for (let i = 0; i < 7; i++) setTimeout(() => this.diceHit(1 - i * 0.1), i * (50 + i * 18));
  }

  thud() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(t, 150, 0.2, 'sine', 0.7, 50);
    this.noiseBurst(t, 0.08, 'lowpass', 500, 1, 0.5);
    this.noiseBurst(t, 0.03, 'bandpass', 2400, 3, 0.15);
  }

  flip() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 0.16, 'bandpass', 900, 1.5, 0.45);
    f.frequency.exponentialRampToValueAtTime(5000, t + 0.12);
    this.noiseBurst(t + 0.1, 0.04, 'highpass', 3000, 1, 0.2);
  }

  rumble() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    src.connect(f).connect(g); this.out(g, true);
    src.start(t); src.stop(t + 1.4);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(55, t); o.frequency.linearRampToValueAtTime(38, t + 1.2);
    const of = ctx.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 180;
    const og = ctx.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.25, t + 0.2); og.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(of).connect(og); this.out(og, true); o.start(t); o.stop(t + 1.3);
  }

  fanfare() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [[523.25, 0], [659.25, 0.16], [783.99, 0.32], [1046.5, 0.5]] as const;
    for (const [f, dt] of notes) { this.tone(t + dt, f, 0.32, 'triangle', 0.35, undefined, true); this.tone(t + dt, f * 2, 0.2, 'square', 0.04, undefined, true); }
    for (const f of [523.25, 659.25, 783.99, 1046.5]) this.tone(t + 0.72, f, 1.4, 'triangle', 0.2, undefined, true);
    this.tone(t + 0.72, 261.6, 1.4, 'sine', 0.3, undefined, true);
  }

  chime() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(t, 880, 0.5, 'sine', 0.25, undefined, true);
    this.tone(t + 0.09, 1318.5, 0.6, 'sine', 0.2, undefined, true);
  }

  coin() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(t, 1250, 0.09, 'square', 0.06);
    this.tone(t + 0.06, 1870, 0.18, 'sine', 0.12, undefined, true);
  }

  /** Hull meeting water: a filtered noise swell with a low plop. */
  splash() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 0.5, 'lowpass', 2400, 0.7, 0.55, true);
    f.frequency.exponentialRampToValueAtTime(380, t + 0.45);
    this.tone(t, 180, 0.22, 'sine', 0.35, 70);
  }

  /** Mist parting: airy rising whoosh with a glassy shimmer. */
  mist() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 1.1, 'bandpass', 500, 0.8, 0.35, true);
    f.frequency.exponentialRampToValueAtTime(4200, t + 1.0);
    for (const [fr, dt] of [[1318.5, 0.25], [1760, 0.4], [2093, 0.55]] as const) this.tone(t + dt, fr, 0.6, 'sine', 0.06, undefined, true);
  }

  /** Barbarian war horn. */
  horn() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    for (const [fr, g] of [[98, 0.3], [147, 0.18], [196, 0.08]] as const) this.tone(t, fr, 1.6, 'sawtooth', g, fr * 0.94, true);
    this.noiseBurst(t, 1.2, 'lowpass', 300, 1, 0.2, true);
  }

  /** Steel on steel. */
  clash() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    this.noiseBurst(t, 0.25, 'highpass', 3500, 2, 0.4, true);
    this.tone(t, 2650, 0.4, 'triangle', 0.12, 2500, true);
    this.tone(t, 3920, 0.3, 'sine', 0.06, undefined, true);
  }

  /** Stone blocks settling (walls). */
  stone() {
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) { this.noiseBurst(t + i * 0.07, 0.09, 'lowpass', 700, 1, 0.5); this.tone(t + i * 0.07, 110 - i * 12, 0.12, 'sine', 0.4, 60); }
  }

  // ───────────── festive accents (Christmas theme) ─────────────

  /** Sleigh-bell shake: clusters of bright inharmonic partials with airy noise. */
  private jingle(t: number, n = 6, gain = 0.06) {
    for (let i = 0; i < n; i++) {
      const tt = t + i * 0.035 + Math.random() * 0.015;
      for (const f of [5200, 7600, 9900]) this.tone(tt, f * (0.96 + Math.random() * 0.08), 0.14, 'sine', gain * 0.45, undefined, i === 0);
      this.noiseBurst(tt, 0.06, 'highpass', 6800, 1, gain * 0.8);
    }
  }

  /** Celesta / glockenspiel notes: pure tone plus a glassy 4th partial. */
  private celesta(t: number, freqs: number[], step = 0.09, gain = 0.1) {
    freqs.forEach((f, i) => {
      this.tone(t + i * step, f, 0.9, 'sine', gain, undefined, true);
      this.tone(t + i * step, f * 4, 0.25, 'sine', gain * 0.18, undefined, true);
    });
  }

  /** Festive layer for game moments; silent unless the Christmas theme is on. */
  accent(kind: 'roll' | 'build' | 'collect' | 'card' | 'victory') {
    if (!this.festive) return;
    const ctx = this.ready(); if (!ctx) return;
    const t = ctx.currentTime;
    switch (kind) {
      case 'roll': this.jingle(t, 7, 0.05); break;
      case 'build': this.celesta(t + 0.02, [1046.5, 1568], 0.08, 0.08); this.jingle(t + 0.05, 2, 0.03); break;
      case 'collect': this.celesta(t, [1318.5, 1760], 0.06, 0.06); break;
      case 'card': this.celesta(t, [1174.7, 1568, 1975.5], 0.07, 0.07); this.jingle(t + 0.1, 3, 0.035); break;
      case 'victory':
        this.jingle(t, 14, 0.06);
        this.celesta(t + 0.1, [1046.5, 1318.5, 1568, 2093, 1568, 2093, 2637], 0.12, 0.09);
        break;
    }
  }

  private onUi(fn: () => void) { this.uiMode = true; try { fn(); } finally { this.uiMode = false; } }

  click() {
    const ctx = this.ready(); if (!ctx) return;
    this.onUi(() => this.noiseBurst(ctx.currentTime, 0.025, 'bandpass', 3000, 2, 0.18));
  }

  /** Soft brass tick for cursor/UI feedback. */
  tick() {
    const ctx = this.ready(); if (!ctx) return;
    this.onUi(() => this.tone(ctx.currentTime, 1600, 0.05, 'sine', 0.05));
  }

  deny() {
    const ctx = this.ready(); if (!ctx) return;
    this.onUi(() => this.tone(ctx.currentTime, 220, 0.18, 'square', 0.06, 160));
  }
}
