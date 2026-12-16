import type { MusicId } from '../scene/theme';

/**
 * Procedural background music (Web Audio only).
 *
 * A single lookahead scheduler (setInterval + audioContext.currentTime) asks the active track to
 * schedule every 16th-note step that falls inside the next ~0.2 s. Tracks build each note from
 * short-lived oscillator/noise sources; every source disconnects itself (and its envelope chain)
 * when it ends, and a track's shared effect nodes are torn down when it is retired, so switching
 * modes or turning music off never leaks nodes. Switching crossfades over ~0.8 s.
 */

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
const XFADE = 0.8;
const LOOKAHEAD = 0.2;
const TICK_MS = 25;

interface Chord { root: number; iv: number[] }
const C = (root: number, ...iv: number[]): Chord => ({ root, iv });

interface Shared { noise: AudioBuffer; brown: AudioBuffer; crackle: AudioBuffer; ir: AudioBuffer }

function makeShared(ctx: AudioContext): Shared {
  const sr = ctx.sampleRate;
  const noise = ctx.createBuffer(1, sr * 2, sr);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const brown = ctx.createBuffer(1, sr * 4, sr);
  const bd = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
  // vinyl: sparse clicks and pops on a faint rumble
  const crackle = ctx.createBuffer(1, sr * 4, sr);
  const cd = crackle.getChannelData(0);
  for (let i = 0; i < cd.length; i++) cd[i] = (Math.random() * 2 - 1) * 0.012;
  for (let k = 0; k < 140; k++) {
    const at = Math.floor(Math.random() * (cd.length - 200));
    const amp = (Math.random() < 0.12 ? 0.6 : 0.2) * (Math.random() < 0.5 ? -1 : 1);
    for (let j = 0; j < 40; j++) cd[at + j] += amp * Math.exp(-j / 6) * (j % 2 ? -0.5 : 1);
  }
  // soft hall reverb: exponentially decaying, progressively darker noise
  const len = Math.floor(sr * 2.6);
  const ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const ch = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const a = 0.25 + 0.7 * t; // later = smoother/darker
      lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
      ch[i] = lp * Math.pow(1 - t, 2.4) * 1.8;
    }
  }
  return { noise, brown, crackle, ir };
}

abstract class Track {
  readonly out: GainNode;
  protected input: GainNode;
  protected fx: AudioNode[] = [];
  private live = new Set<AudioScheduledSourceNode>();
  abstract readonly bpm: number;
  /** Delay of the off-beat 8th, in 16th-note steps (0 = straight, 0.667 = triplet swing). */
  protected swing = 0;
  /** Random timing spread in seconds (humanisation). */
  protected human = 0.008;
  private step = 0;
  private next = 0;
  protected bar = 0;

  constructor(protected ctx: AudioContext, dest: AudioNode, protected sh: Shared, cutoff: number, delayBeats: number, delayFb: number, verbAmt: number) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    this.input = ctx.createGain();
    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass'; warm.frequency.value = cutoff; warm.Q.value = 0.5;
    this.input.connect(warm).connect(this.out);
    // tempo-synced feedback delay with a darkening filter in the loop
    const delay = ctx.createDelay(2);
    delay.delayTime.value = Math.min(1.9, (60 / this.tempo()) * delayBeats);
    const fb = ctx.createGain(); fb.gain.value = delayFb;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = cutoff * 0.6;
    const send = ctx.createGain(); send.gain.value = 0.32;
    warm.connect(send).connect(delay).connect(dlp).connect(fb).connect(delay);
    dlp.connect(this.out);
    const verb = ctx.createConvolver(); verb.buffer = sh.ir;
    const vs = ctx.createGain(); vs.gain.value = verbAmt;
    warm.connect(vs).connect(verb).connect(this.out);
    this.fx.push(this.input, warm, delay, fb, dlp, send, verb, vs);
  }

  /** bpm is an abstract field, unavailable during super(); subclasses override this for setup. */
  protected tempo(): number { return 80; }
  get stepDur() { return 60 / this.bpm / 4; }
  get sources() { return this.live.size; }

  start(t: number) {
    this.next = t + 0.05;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(0, t);
    this.out.gain.linearRampToValueAtTime(1, t + XFADE);
    this.onStart(t);
  }

  schedule(now: number) {
    // after a throttled background tab (long gap), resynchronise instead of bursting a backlog of
    // notes; short hiccups (e.g. a board rebuild on the main thread) just play slightly late
    if (this.next < now - 0.6) {
      const skip = Math.ceil((now - this.next) / this.stepDur);
      this.step += skip;
      this.next += skip * this.stepDur;
    }
    while (this.next < now + LOOKAHEAD) {
      const s = this.step % 16;
      if (s === 0) this.bar = Math.floor(this.step / 16);
      const sw = s % 4 === 2 ? this.swing * this.stepDur : 0;
      const jitter = (Math.random() * 2 - 1) * this.human;
      this.onStep(s, Math.max(now, this.next + sw + jitter), this.bar);
      this.next += this.stepDur;
      this.step++;
    }
  }

  /** Fade out, then stop and disconnect everything this track created. */
  retire(t: number): Promise<void> {
    const g = this.out.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + XFADE);
    return new Promise((res) => setTimeout(() => { this.dispose(); res(); }, (XFADE + 0.15) * 1000));
  }

  dispose() {
    for (const s of this.live) { try { s.stop(); } catch { /* not started */ } s.disconnect(); }
    this.live.clear();
    for (const n of this.fx) n.disconnect();
    this.fx = [];
    this.out.disconnect();
  }

  protected abstract onStep(step: number, t: number, bar: number): void;
  protected onStart(_t: number) { /* continuous beds */ }

  /** Register a source; it and its envelope chain disconnect themselves when it ends. */
  protected own(src: AudioScheduledSourceNode, ...chain: AudioNode[]) {
    this.live.add(src);
    src.onended = () => { this.live.delete(src); src.disconnect(); for (const n of chain) n.disconnect(); };
  }

  // ───────────── instruments ─────────────

  /** Generic enveloped oscillator note. */
  protected tone(t: number, freq: number, dur: number, o: { type?: OscillatorType; gain?: number; attack?: number; decay?: number; detune?: number; lp?: number; pan?: number; dest?: AudioNode; glideFrom?: number } = {}) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    if (o.glideFrom) { osc.frequency.setValueAtTime(o.glideFrom, t); osc.frequency.exponentialRampToValueAtTime(freq, t + 0.06); }
    else osc.frequency.setValueAtTime(freq, t);
    osc.detune.value = o.detune ?? 0;
    const g = ctx.createGain();
    const peak = o.gain ?? 0.1, a = o.attack ?? 0.006, d = o.decay ?? dur * 0.35;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(0, t + a, d);
    const chain: AudioNode[] = [g];
    let node: AudioNode = osc;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; node.connect(f); node = f; chain.push(f); }
    node.connect(g);
    let last: AudioNode = g;
    if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; g.connect(p); last = p; chain.push(p); }
    last.connect(o.dest ?? this.input);
    osc.start(t);
    osc.stop(t + a + Math.max(dur, d * 6));
    this.own(osc, ...chain);
  }

  /** Filtered noise burst. */
  protected noise(t: number, dur: number, type: BiquadFilterType, freq: number, gain: number, o: { q?: number; attack?: number; pan?: number; buf?: AudioBuffer; rate?: number } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = o.buf ?? this.sh.noise;
    src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const a = o.attack ?? 0.002;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.setTargetAtTime(0, t + a, dur / 3);
    const p = ctx.createStereoPanner(); p.pan.value = o.pan ?? 0;
    src.connect(f).connect(g).connect(p).connect(this.input);
    src.start(t, Math.random() * 1.2, a + dur * 2 + 0.05);
    this.own(src, f, g, p);
  }

  /** Looping bed (crackle, murmur, hiss) that lives as long as the track. */
  protected bed(buf: AudioBuffer, type: BiquadFilterType, freq: number, gain: number, lfoRate = 0, lfoDepth = 0, rate = 1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true; src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(this.out); // beds bypass the delay/reverb sends
    src.start();
    this.own(src, f, g);
    if (lfoRate) {
      const lfo = ctx.createOscillator(); lfo.frequency.value = lfoRate;
      const lg = ctx.createGain(); lg.gain.value = lfoDepth;
      lfo.connect(lg).connect(g.gain);
      lfo.start();
      this.own(lfo, lg);
    }
  }

  /** Music box / celesta: pure fundamental with a glassy inharmonic overtone. */
  protected celesta(t: number, midi: number, gain = 0.07, pan = 0) {
    const f = mtof(midi);
    this.tone(t, f, 1.6, { gain, decay: 0.55, pan });
    this.tone(t, f * 4.0, 0.4, { gain: gain * 0.28, decay: 0.12, pan });
    this.tone(t, f * 2.01, 0.8, { gain: gain * 0.2, decay: 0.25, pan });
  }

  /** Soft harp-like pluck. */
  protected pluck(t: number, midi: number, gain = 0.08, pan = 0) {
    const f = mtof(midi);
    this.tone(t, f, 1.4, { type: 'triangle', gain, decay: 0.45, lp: 2400, pan });
    this.tone(t, f * 2, 0.5, { gain: gain * 0.25, decay: 0.15, pan });
  }

  /** Low-passed detuned string pad. */
  protected pad(t: number, notes: number[], dur: number, gain = 0.025, lp = 1100) {
    for (const n of notes) {
      for (const det of [-7, 6]) this.tone(t, mtof(n), dur, { type: 'sawtooth', gain, attack: 0.9, decay: dur * 0.45, detune: det, lp, pan: det > 0 ? 0.3 : -0.3 });
    }
  }

  /** Electric-piano voice: sine pair with a bell-ish 2nd partial and slow decay. */
  protected rhodes(t: number, notes: number[], gain = 0.045, dur = 2.4) {
    notes.forEach((n, i) => {
      const f = mtof(n);
      const pan = (i / Math.max(1, notes.length - 1) - 0.5) * 0.5;
      this.tone(t, f, dur, { gain, decay: dur * 0.4, detune: -4, pan, attack: 0.01 });
      this.tone(t, f, dur, { gain: gain * 0.6, decay: dur * 0.38, detune: 5, pan: -pan, attack: 0.01 });
      this.tone(t, f * 2, 0.5, { gain: gain * 0.18, decay: 0.12, pan });
    });
  }

  protected piano(t: number, notes: number[], gain = 0.05) {
    notes.forEach((n, i) => {
      const f = mtof(n);
      const pan = (i / Math.max(1, notes.length - 1) - 0.5) * 0.4;
      this.tone(t, f, 1.4, { type: 'triangle', gain, decay: 0.5, lp: 2600, pan });
      this.tone(t, f * 2, 0.6, { gain: gain * 0.3, decay: 0.2, pan });
    });
  }

  /** Sleigh bells: clustered bright metallic partials + airy noise. */
  protected jingle(t: number, gain = 0.03, n = 4) {
    for (let i = 0; i < n; i++) {
      const tt = t + i * 0.022 + Math.random() * 0.012;
      for (const f of [5400, 7900, 10300]) this.tone(tt, f * (0.97 + Math.random() * 0.06), 0.12, { gain: gain * 0.5, decay: 0.05, pan: Math.random() - 0.5 });
      this.noise(tt, 0.06, 'highpass', 7000, gain * 0.6);
    }
  }

  protected kick(t: number, gain = 0.32) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(115, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.setTargetAtTime(0, t + 0.004, 0.09);
    o.connect(g).connect(this.out); // keep the kick dry and centred
    o.start(t); o.stop(t + 0.6);
    this.own(o, g);
  }
}

// ───────────────────────────── Holiday ─────────────────────────────

class Holiday extends Track {
  readonly bpm = 80;
  protected tempo() { return 80; }
  private prog: Chord[][] = [
    [C(53, 0, 4, 7, 11), C(52, 0, 3, 7, 10), C(50, 0, 3, 7, 10), C(48, 0, 4, 7, 11)],          // Fmaj7 Em7 Dm7 Cmaj7
    [C(53, 0, 4, 7, 11), C(55, 0, 4, 7, 9), C(52, 0, 3, 7, 10), C(57, 0, 3, 7, 10)],           // Fmaj7 G6 Em7 Am7
    [C(50, 0, 3, 7, 10, 14), C(55, 0, 5, 7, 10), C(48, 0, 4, 7, 11, 14), C(57, 0, 3, 7, 10)],  // Dm9 G7sus Cmaj9 Am7
  ];
  private arps = [[0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 1, 3, 2, 4, 3, 1], [4, 3, 2, 1, 2, 3, 4, 5]];
  private motif = [[7, 9, 11], [12, 11, 9, 7], [4, 7, 9]];
  constructor(ctx: AudioContext, dest: AudioNode, sh: Shared) { super(ctx, dest, sh, 4200, 0.75, 0.3, 0.55); this.human = 0.01; }
  private chord(bar: number) { const sec = Math.floor(bar / 4) % 6; const p = this.prog[sec < 2 ? 0 : sec < 4 ? 1 : 2]; return p[bar % 4]; }
  protected onStep(s: number, t: number, bar: number) {
    const ch = this.chord(bar);
    const tones = ch.iv.map((i) => ch.root + i);
    if (s === 0) {
      this.pad(t, tones.map((n) => n + 12), this.stepDur * 16 + 0.6, 0.02, 1000);
      this.tone(t, mtof(ch.root - 12), this.stepDur * 14, { gain: 0.09, attack: 0.04, decay: 1.2 });
    }
    if (s === 0 || s === 8) this.pluck(t, ch.root + (s === 8 ? 7 : 0), 0.07, -0.25);
    // music-box arpeggio in 8ths with occasional rests
    if (s % 2 === 0 && Math.random() > 0.12) {
      const pat = this.arps[(bar + Math.floor(bar / 8)) % this.arps.length];
      const idx = pat[(s / 2) % pat.length];
      const n = tones[idx % tones.length] + 24 + (idx >= tones.length ? 12 : 0);
      this.celesta(t, n, 0.055 * (s % 8 === 0 ? 1.15 : 0.9), 0.25);
    }
    // bell motif every other bar
    if (bar % 2 === 1 && (s === 4 || s === 6 || s === 10 || s === 12)) {
      const m = this.motif[Math.floor(bar / 2) % this.motif.length];
      const k = [4, 6, 10, 12].indexOf(s);
      if (k < m.length) this.celesta(t, ch.root + 24 + m[k], 0.045, -0.3);
    }
    // sleigh-bell shimmer on the backbeat, a longer shake every 4 bars
    if (s === 4 || s === 12) this.jingle(t, 0.012, 2);
    if (s === 14 && bar % 4 === 3) this.jingle(t, 0.02, 8);
  }
}

// ───────────────────────────── Lo-fi ─────────────────────────────

class LoFi extends Track {
  readonly bpm = 75;
  protected tempo() { return 75; }
  private progs: Chord[][] = [
    [C(50, 0, 3, 7, 10, 14), C(55, 0, 4, 10, 14, 21), C(48, 0, 4, 7, 11, 14), C(57, 0, 3, 7, 10, 14)],    // Dm9 G13 Cmaj9 Am9
    [C(53, 0, 4, 7, 11, 14), C(52, 0, 3, 7, 10, 14), C(50, 0, 3, 7, 10, 14), C(55, 0, 4, 7, 10, 13)],    // Fmaj9 Em9 Dm9 G7b9
  ];
  private penta = [0, 3, 5, 7, 10, 12, 15];
  constructor(ctx: AudioContext, dest: AudioNode, sh: Shared) { super(ctx, dest, sh, 2600, 0.75, 0.38, 0.35); this.swing = 0.55; this.human = 0.012; }
  protected onStart() {
    this.bed(this.sh.crackle, 'bandpass', 2500, 0.3);
    this.bed(this.sh.noise, 'lowpass', 5200, 0.006, 0.13, 0.002);       // tape hiss
  }
  protected onStep(s: number, t: number, bar: number) {
    const prog = this.progs[Math.floor(bar / 8) % 2];
    const ch = prog[bar % 4];
    const tones = ch.iv.map((i) => ch.root + i);
    if (s === 0) this.rhodes(t, tones.slice(0, 5), 0.032, this.stepDur * 13);
    if (s === 6 && bar % 2 === 1) this.rhodes(t, tones.slice(1, 4).map((n) => n + 12), 0.02, 1.2);
    // sine sub-bass
    if (s === 0) this.tone(t, mtof(ch.root - 24), this.stepDur * 7, { gain: 0.16, attack: 0.02, decay: 0.6 });
    if (s === 10) this.tone(t, mtof(ch.root - 24 + (bar % 2 ? 7 : 12)), this.stepDur * 4, { gain: 0.12, attack: 0.02, decay: 0.3, glideFrom: mtof(ch.root - 24) });
    // soft boom-bap
    if (s === 0 || (s === 10 && bar % 2 === 0) || (s === 7 && bar % 4 === 3)) this.kick(t, s === 0 ? 0.3 : 0.2);
    if (s === 4 || s === 12) { this.noise(t, 0.16, 'bandpass', 1700, 0.09, { q: 0.9 }); this.tone(t, 185, 0.12, { gain: 0.04, decay: 0.04 }); }
    if (s % 2 === 0) this.noise(t, 0.035, 'highpass', 7500, s % 4 === 0 ? 0.03 : 0.018, { pan: 0.2 });
    if (s % 2 === 1 && Math.random() < 0.18) this.noise(t, 0.02, 'highpass', 8500, 0.01, { pan: 0.25 });
    // sparse motif
    if (bar % 4 >= 2 && (s === 2 || s === 6 || s === 9 || s === 14) && Math.random() < 0.55) {
      const n = ch.root + 12 + this.penta[Math.floor(Math.random() * this.penta.length)];
      this.tone(t, mtof(n), 0.6, { type: 'triangle', gain: 0.03, decay: 0.3, lp: 1800, pan: -0.2 });
    }
  }
}

// ───────────────────────────── Café jazz trio ─────────────────────────────

class Cafe extends Track {
  readonly bpm = 90;
  protected tempo() { return 90; }
  // Bb major ii–V–I with turnarounds; bars hold one or two chords
  private formA: Chord[][] = [
    [C(48, 0, 3, 7, 10, 14)], [C(53, 0, 4, 10, 14, 21)], [C(46, 0, 4, 7, 11)], [C(43, 0, 3, 7, 10)],
    [C(48, 0, 3, 7, 10, 14)], [C(53, 0, 4, 7, 10)], [C(50, 0, 3, 7, 10), C(55, 0, 4, 7, 10)], [C(48, 0, 3, 7, 10), C(53, 0, 4, 7, 10)],
  ];
  private formB: Chord[][] = [
    [C(51, 0, 4, 7, 11)], [C(56, 0, 4, 10, 14, 21)], [C(50, 0, 3, 6, 10), C(55, 0, 4, 7, 10, 13)], [C(48, 0, 3, 7, 10, 14)],
    [C(53, 0, 3, 7, 10), C(58, 0, 4, 7, 10)], [C(51, 0, 4, 7, 11)], [C(48, 0, 3, 7, 10), C(53, 0, 4, 7, 10)], [C(46, 0, 4, 7, 11, 14)],
  ];
  private nextClink = 0;
  constructor(ctx: AudioContext, dest: AudioNode, sh: Shared) { super(ctx, dest, sh, 5200, 0.5, 0.18, 0.4); this.swing = 0.667; this.human = 0.01; }
  protected onStart(t: number) {
    this.bed(this.sh.brown, 'bandpass', 650, 0.09, 0.07, 0.035, 1);    // café murmur
    this.nextClink = t + 4 + Math.random() * 6;
  }
  private form(bar: number) { return (Math.floor(bar / 8) % 2 ? this.formB : this.formA)[bar % 8]; }
  private chordAt(bar: number, s: number) { const b = this.form(bar); return b[b.length > 1 && s >= 8 ? 1 : 0]; }
  protected onStep(s: number, t: number, bar: number) {
    const ch = this.chordAt(bar, s);
    // walking upright bass on every beat with a chromatic approach on beat 4
    if (s % 4 === 0) {
      const beat = s / 4;
      let n: number;
      if (beat === 0 || (beat === 2 && this.form(bar).length > 1)) n = ch.root;
      else if (beat === 3) {
        const nxt = s >= 12 ? this.chordAt(bar + 1, 0) : this.chordAt(bar, 12);
        n = nxt.root + (Math.random() < 0.5 ? -1 : 1);
      } else n = ch.root + ch.iv[beat === 1 ? 1 : 2];
      while (n > 45) n -= 12;
      while (n < 33) n += 12;
      this.tone(t, mtof(n), this.stepDur * 4, { type: 'triangle', gain: 0.17, attack: 0.008, decay: 0.32, lp: 750 });
      this.tone(t, mtof(n), 0.15, { gain: 0.06, decay: 0.05 });
    }
    // brushed ride: ding, ding-da, ding, ding-da
    if ([0, 4, 6, 8, 12, 14].includes(s)) this.noise(t, s % 4 === 2 ? 0.12 : 0.24, 'highpass', 5800, s % 4 === 2 ? 0.022 : 0.034, { pan: 0.35 });
    // brush sweep on 2 and 4
    if (s === 4 || s === 12) this.noise(t, 0.28, 'bandpass', 2600, 0.03, { attack: 0.06, q: 0.6, pan: -0.15 });
    if (s === 0 && Math.random() < 0.5) this.kick(t, 0.07);
    // piano comping: Charleston-ish rhythm with rootless voicings
    const comp = bar % 2 ? [0, 6] : [2, 10];
    if (comp.includes(s) && Math.random() > 0.1) {
      const v = ch.iv.length > 4 ? [ch.iv[1], ch.iv[3], ch.iv[4]] : [ch.iv[1], ch.iv[3], ch.iv[2] + 12];
      this.piano(t, v.map((i) => ch.root + 12 + i), 0.035);
    }
    // occasional vibraphone phrase
    if (bar % 4 === 2 && [0, 3, 6, 8, 11].includes(s) && Math.random() < 0.7) {
      const pick = ch.iv[Math.floor(Math.random() * ch.iv.length)];
      const f = mtof(ch.root + 24 + pick);
      this.tone(t, f, 1.3, { gain: 0.04, decay: 0.5, pan: 0.3 });
      this.tone(t, f * 4, 0.3, { gain: 0.008, decay: 0.08, pan: 0.3 });
    }
    // a cup clink somewhere in the room now and then
    if (t > this.nextClink) {
      this.nextClink = t + 6 + Math.random() * 9;
      const p = Math.random() - 0.5;
      for (const f of [2630, 3940]) this.tone(t, f * (0.98 + Math.random() * 0.04), 0.25, { gain: 0.012, decay: 0.07, pan: p });
    }
  }
}

// ───────────────────────────── engine ─────────────────────────────

export class Music {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private sh: Shared | null = null;
  private track: Track | null = null;
  private retiring = new Set<Track>();
  private timer: number | null = null;
  private mode: MusicId = 'off';
  private vol = { master: 0.8, music: 0.5, muted: false };

  /** Attach to the shared AudioContext (created on the first user gesture). */
  attach(ctx: AudioContext) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.sh = makeShared(ctx);
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18; this.comp.ratio.value = 3; this.comp.attack.value = 0.01; this.comp.release.value = 0.3;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(this.comp).connect(ctx.destination);
    this.applyVolume(true);
    this.setMode(this.mode, true);
  }

  setVolumes(v: { master: number; musicVol: number; muted: boolean }) {
    const mutedChanged = v.muted !== this.vol.muted;
    this.vol = { master: v.master, music: v.musicVol, muted: v.muted };
    this.applyVolume(mutedChanged);
  }

  private applyVolume(slow: boolean) {
    if (!this.ctx || !this.bus) return;
    const t = this.ctx.currentTime;
    const target = this.vol.muted ? 0 : this.vol.master * this.vol.music * 2.4;
    const g = this.bus.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    // mute/unmute crossfades over ~0.8 s; slider drags follow quickly but still smoothly
    if (slow) g.linearRampToValueAtTime(target, t + XFADE);
    else g.setTargetAtTime(target, t, 0.05);
  }

  setMode(id: MusicId, force = false) {
    if (id === 'custom') id = 'off'; // custom sources play outside the procedural engine
    if (id === this.mode && !force) return;
    this.mode = id;
    const ctx = this.ctx;
    if (!ctx || !this.bus || !this.sh) return;
    const t = ctx.currentTime;
    if (this.track) {
      const old = this.track;
      this.retiring.add(old);
      void old.retire(t).then(() => this.retiring.delete(old));
      this.track = null;
    }
    if (id !== 'off') {
      const T = id === 'holiday' ? Holiday : id === 'lofi' ? LoFi : Cafe;
      this.track = new T(ctx, this.bus, this.sh);
      this.track.start(t);
    }
    if (this.track && this.timer === null) this.timer = window.setInterval(() => this.tick(), TICK_MS);
    if (!this.track && this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
  }

  private tick() {
    if (!this.ctx || !this.track || this.ctx.state !== 'running') return;
    this.track.schedule(this.ctx.currentTime);
  }

  /** Debug/QA: current mode and live source counts (should drain to 0 after switching off). */
  get stats() {
    let retiring = 0;
    for (const r of this.retiring) retiring += r.sources;
    return { mode: this.mode, sources: this.track?.sources ?? 0, retiring, tracks: (this.track ? 1 : 0) + this.retiring.size, running: this.ctx?.state ?? 'none' };
  }
}
