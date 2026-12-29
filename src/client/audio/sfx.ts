/** Efeitos sonoros sintetizados: cada um é uma receita curta, sem arquivo de áudio. */

export interface Voice {
  ctx: AudioContext;
  out: AudioNode;
  /** Instante de início, no relógio do áudio. */
  at: number;
  /** Multiplicador de altura do som. */
  pitch: number;
}

interface ToneOptions {
  type?: OscillatorType;
  from: number;
  to?: number;
  length: number;
  gain?: number;
  delay?: number;
}

function tone(v: Voice, { type = 'sine', from, to = from, length, gain = 0.3, delay = 0 }: ToneOptions): void {
  const start = v.at + delay;
  const osc = v.ctx.createOscillator();
  const amp = v.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from * v.pitch, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to * v.pitch), start + length);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + Math.min(0.012, length / 4));
  amp.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(amp).connect(v.out);
  osc.start(start);
  osc.stop(start + length + 0.02);
}

let noiseBuffer: AudioBuffer | null = null;

function noise(v: Voice, o: { length: number; gain?: number; low?: number; high?: number; to?: number; delay?: number }): void {
  const { ctx } = v;
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const start = v.at + (o.delay ?? 0);
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = o.high ? 'highpass' : 'lowpass';
  const cutoff = (o.high ?? o.low ?? 2000) * v.pitch;
  filter.frequency.setValueAtTime(cutoff, start);
  if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, start + o.length);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(o.gain ?? 0.3, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + o.length);
  source.connect(filter).connect(amp).connect(v.out);
  source.start(start, Math.random() * 0.5);
  source.stop(start + o.length + 0.02);
}

const chord = (v: Voice, notes: readonly number[], step: number, type: OscillatorType, length: number, gain: number): void =>
  notes.forEach((from, i) => tone(v, { type, from, length, gain, delay: i * step }));

export const SFX = {
  click: (v) => tone(v, { type: 'triangle', from: 620, to: 880, length: 0.07, gain: 0.22 }),
  dash: (v) => {
    noise(v, { length: 0.2, gain: 0.22, low: 900, to: 4200 });
    tone(v, { type: 'triangle', from: 240, to: 560, length: 0.14, gain: 0.16 });
  },
  hit: (v) => {
    tone(v, { from: 190, to: 52, length: 0.2, gain: 0.6 });
    noise(v, { length: 0.09, gain: 0.42, low: 3200, to: 500 });
    tone(v, { type: 'square', from: 520, to: 160, length: 0.07, gain: 0.1 });
  },
  bounce: (v) => tone(v, { from: 210, to: 640, length: 0.2, gain: 0.3 }),
  land: (v) => tone(v, { from: 130, to: 60, length: 0.08, gain: 0.2 }),
  fall: (v) => tone(v, { type: 'triangle', from: 900, to: 130, length: 0.62, gain: 0.2 }),
  splash: (v) => {
    noise(v, { length: 0.42, gain: 0.4, low: 5200, to: 420 });
    tone(v, { from: 330, to: 90, length: 0.18, gain: 0.24 });
  },
  tile: (v) => noise(v, { length: 0.07, gain: 0.1, high: 2600 }),
  boom: (v) => {
    tone(v, { from: 120, to: 26, length: 0.75, gain: 0.95 });
    noise(v, { length: 0.65, gain: 0.7, low: 1900, to: 70 });
  },
  pass: (v) => {
    tone(v, { type: 'square', from: 760, length: 0.05, gain: 0.12 });
    tone(v, { type: 'square', from: 1140, length: 0.07, gain: 0.12, delay: 0.055 });
  },
  fuse: (v) => tone(v, { type: 'square', from: 980, length: 0.04, gain: 0.07 }),
  coco: (v) => tone(v, { type: 'triangle', from: 420, to: 170, length: 0.09, gain: 0.34 }),
  jaca: (v) => {
    tone(v, { from: 150, to: 44, length: 0.32, gain: 0.6 });
    noise(v, { length: 0.24, gain: 0.34, low: 900, to: 180 });
  },
  tick: (v) => tone(v, { type: 'triangle', from: 520, length: 0.13, gain: 0.34 }),
  go: (v) => chord(v, [523, 659, 784, 1047], 0.03, 'square', 0.34, 0.1),
  alert: (v) => chord(v, [880, 659, 880], 0.07, 'square', 0.1, 0.1),
  finish: (v) => chord(v, [784, 988, 1175], 0.06, 'triangle', 0.22, 0.2),
  win: (v) => chord(v, [523, 659, 784, 1047, 1319], 0.09, 'triangle', 0.42, 0.24),
  lose: (v) => chord(v, [392, 349, 294], 0.13, 'triangle', 0.3, 0.2),
  point: (v) => tone(v, { type: 'triangle', from: 700, to: 940, length: 0.08, gain: 0.2 }),
  coin: (v) => chord(v, [988, 1319], 0.06, 'square', 0.18, 0.09),
  buy: (v) => chord(v, [659, 784, 988, 1319], 0.055, 'triangle', 0.26, 0.22),
  deny: (v) => chord(v, [220, 175], 0.09, 'sawtooth', 0.13, 0.1),
  equip: (v) => chord(v, [523, 784], 0.05, 'triangle', 0.13, 0.22),
  ready: (v) => chord(v, [587, 880], 0.06, 'triangle', 0.16, 0.2),
} satisfies Record<string, (v: Voice) => void>;

export type SfxName = keyof typeof SFX;
