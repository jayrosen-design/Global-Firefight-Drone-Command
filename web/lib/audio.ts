/**
 * Flight and hose audio, synthesised in Web Audio so there is nothing to download: a bed of rotors, wind,
 * fire and spray that follows the player, plus one-shot cues for the moments that matter.
 */
const KEY = 'gf-sound';

export const soundOn = () => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
};
export const saveSound = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Private window: the choice lasts for this session only.
  }
};

export interface FlightSound {
  /** 0..1 of top speed. */
  speed: number;
  /** Tank fill, 0..1: a full machine works harder. */
  load: number;
  climb: number;
  /** 0..1, how close and how big the nearest front is. */
  fire: number;
  /** Water running: the intake hose, or on foot the nozzle. */
  scooping: boolean;
  /** No rotors and little wind: a firefighter with their boots on the ground. */
  onFoot?: boolean;
}

export class FlightAudio {
  private readonly out: GainNode;
  private readonly noise: AudioBuffer;
  private readonly rotors: { osc: OscillatorNode; ratio: number }[] = [];
  private readonly rotorTone: BiquadFilterNode;
  private readonly rotorGain: GainNode;
  private readonly wind: { filter: BiquadFilterNode; gain: GainNode };
  private readonly roar: { filter: BiquadFilterNode; gain: GainNode };
  private readonly crackle: { filter: BiquadFilterNode; gain: GainNode };
  private readonly spray: { filter: BiquadFilterNode; gain: GainNode };

  constructor(private readonly ctx: BaseAudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    this.out = this.gain(0);
    this.out.connect(limiter).connect(ctx.destination);

    this.noise = this.buffer(2.5, () => Math.random() * 2 - 1);
    // Sparse pops with a fast decay, the sound of sap boiling in timber.
    let pop = 0;
    const pops = this.buffer(4, () => {
      if (Math.random() < 0.0007) pop = 0.35 + Math.random() * 0.65;
      pop *= 0.985;
      return (Math.random() * 2 - 1) * pop;
    });

    this.rotorTone = ctx.createBiquadFilter();
    this.rotorTone.type = 'lowpass';
    this.rotorTone.Q.value = 0.8;
    this.rotorGain = this.gain(0);
    this.rotorTone.connect(this.rotorGain).connect(this.out);
    // Slightly mismatched motors beat against each other, which is what makes a multirotor sound like one.
    for (const [ratio, level, type] of [[1, 0.5, 'sawtooth'], [1.013, 0.45, 'sawtooth'], [0.985, 0.4, 'sawtooth'], [2.02, 0.2, 'triangle'], [4.1, 0.05, 'square']] as [number, number, OscillatorType][]) {
      const osc = ctx.createOscillator(), g = this.gain(level);
      osc.type = type;
      osc.connect(g).connect(this.rotorTone);
      osc.start();
      this.rotors.push({ osc, ratio });
    }
    this.wind = this.bed(this.noise, 'bandpass', 700, 0.7);
    this.roar = this.bed(this.noise, 'lowpass', 260, 0.9);
    this.crackle = this.bed(pops, 'highpass', 900, 0.4);
    this.spray = this.bed(this.noise, 'highpass', 1500, 0.5);
  }

  private gain(v: number) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }
  private buffer(seconds: number, sample: () => number) {
    const b = this.ctx.createBuffer(1, Math.round(this.ctx.sampleRate * seconds), this.ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = sample();
    return b;
  }
  private bed(buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number) {
    const src = this.ctx.createBufferSource(), filter = this.ctx.createBiquadFilter(), gain = this.gain(0);
    src.buffer = buffer;
    src.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    src.connect(filter).connect(gain).connect(this.out);
    src.start();
    return { filter, gain };
  }

  /** `live` false (paused, muted) fades everything out. */
  update(s: FlightSound, live: boolean) {
    const t = this.ctx.currentTime, to = (p: AudioParam, v: number, k = 0.12) => p.setTargetAtTime(v, t, k);
    to(this.out.gain, live ? 0.8 : 0, 0.08);
    const base = 74 + s.speed * 38 + s.load * 8 + Math.max(0, s.climb) * 14;
    for (const r of this.rotors) to(r.osc.frequency, base * r.ratio);
    to(this.rotorTone.frequency, 340 + s.speed * 700 + Math.max(0, s.climb) * 300);
    to(this.rotorGain.gain, s.onFoot ? 0 : 0.14 + s.speed * 0.05);
    to(this.wind.filter.frequency, 380 + s.speed * 900);
    to(this.wind.gain.gain, 0.02 + s.speed * s.speed * 0.17);
    to(this.roar.filter.frequency, 150 + s.fire * 260);
    to(this.roar.gain.gain, s.fire * 0.75, 0.3);
    to(this.crackle.gain.gain, s.fire * s.fire * 0.9, 0.3);
    to(this.spray.gain.gain, s.scooping ? (s.onFoot ? 0.24 : 0.16) : 0, s.onFoot ? 0.05 : 0.15);
  }

  private burst(type: BiquadFilterType, from: number, to: number, level: number, seconds: number, attack = 0.02) {
    const { ctx } = this, t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = this.gain(0);
    src.buffer = this.noise;
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + seconds);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + seconds);
  }
  private tone(type: OscillatorType, from: number, to: number, level: number, delay: number, seconds: number) {
    const { ctx } = this, t = ctx.currentTime + delay, o = ctx.createOscillator(), g = this.gain(0);
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0005, t + seconds);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + seconds);
  }

  release() {
    this.tone('square', 190, 90, 0.07, 0, 0.09); // valve
    this.burst('lowpass', 2600, 420, 0.5, 0.75);
  }
  /** `quality` 0..1: a square hit thumps and hisses, a miss just slaps the dirt. */
  hit(quality: number) {
    this.tone('sine', 92, 34, 0.35 + quality * 0.4, 0, 0.5);
    this.burst('lowpass', 900, 160, 0.4, 0.4);
    if (quality > 0) this.burst('highpass', 1800, 4200, 0.14 + quality * 0.3, 1.1 + quality * 0.9, 0.12);
  }
  /** Boot on dry ground. */
  footstep() {
    this.burst('lowpass', 420 + Math.random() * 160, 90, 0.16, 0.11, 0.006);
  }
  /** Air through the mask, in or out. */
  breath(out: boolean, effort: number) {
    this.burst('bandpass', out ? 620 : 1500, out ? 380 : 2100, 0.05 + effort * 0.09, out ? 0.75 : 0.55, 0.16);
  }
  /** The suit has had enough. */
  overheat() {
    this.tone('sawtooth', 880, 440, 0.13, 0, 0.28);
    this.tone('sawtooth', 880, 440, 0.13, 0.3, 0.28);
    this.burst('highpass', 1200, 3400, 0.3, 0.9, 0.04);
  }
  /** Timber and masonry coming down: `size` 0–1, `near` 0–1. */
  collapse(size: number, near: number) {
    this.tone('sine', 74, 24, near * (0.25 + size * 0.5), 0, 0.5 + size * 1.1);
    this.burst('lowpass', 900, 60, near * (0.3 + size * 0.6), 0.7 + size * 1.9, 0.03);
    this.burst('bandpass', 2400, 260, near * (0.12 + size * 0.22), 0.25 + size * 0.6, 0.005);
  }
  /** A window blowing out. */
  glass(near: number) {
    this.burst('highpass', 3600, 8200, near * 0.3, 0.34, 0.004);
    for (let i = 0; i < 3; i++) this.tone('triangle', 2600 + Math.random() * 2600, 2200, near * 0.05, 0.03 + Math.random() * 0.16, 0.12);
  }
  /** The line has run out of pressure. */
  spent() {
    this.burst('bandpass', 1800, 240, 0.3, 0.5);
  }
  rescued() {
    [523.3, 659.3, 784].forEach((f, i) => this.tone('triangle', f, f, 0.16, i * 0.1, 0.5));
  }
  /** The Blitz clock. */
  cue(kind: 'pip' | 'go' | 'over') {
    if (kind === 'over') [440, 349.2, 261.6].forEach((f, i) => this.tone('sawtooth', f, f * 0.97, 0.12, i * 0.16, 0.45));
    else this.tone('square', kind === 'go' ? 1318.5 : 659.3, kind === 'go' ? 1318.5 : 659.3, 0.09, 0, kind === 'go' ? 0.5 : 0.12);
  }
  fireOut() {
    [392, 523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone('triangle', f, f, 0.18, i * 0.09, 0.9));
  }
}
