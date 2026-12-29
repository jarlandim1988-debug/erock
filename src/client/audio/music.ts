/**
 * Trilha gerada: uma batucada em 16 passos com surdo, tamborim, ganzá e cuíca,
 * mais baixo e marimba. Uma levada mansa para os menus, outra acesa para o jogo.
 */

export type Track = 'menu' | 'jogo';

interface Groove {
  bpm: number;
  surdo: string;
  caixa: string;
  tamborim: string;
  ganza: string;
  /** Graus da escala por passo ('.' = silêncio). */
  marimba: readonly string[];
  cuica: string;
}

const GROOVES: Record<Track, Groove> = {
  menu: {
    bpm: 98,
    surdo: 'x.......X.......',
    caixa: '................',
    tamborim: 'x..x..x...x.x...',
    ganza: 'x.x.x.x.x.x.x.x.',
    marimba: ['0..2..4...2.0...', '4..2..0...2.4...', '0..2..4...5.4...', '2..0..2.........'],
    cuica: '................',
  },
  jogo: {
    bpm: 134,
    surdo: 'x..x....X.....x.',
    caixa: '..x...x...x..xx.',
    tamborim: 'x.x.xx.x.x.x.xx.',
    ganza: 'xxxxxxxxxxxxxxxx',
    marimba: ['0.0.2.4.5.4.2.4.', '0.0.2.4.7.5.4.2.', '4.4.5.7.5.4.2.0.', '2.2.4.2.0.2.4...'],
    cuica: '......x.......x.',
  },
};

/** Fundamentais de um ciclo de quatro compassos (Dó, Lá menor, Fá, Sol). */
const ROOTS = [130.81, 110, 87.31, 98] as const;
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16] as const;
const LOOKAHEAD = 0.12;

export class Music {
  private readonly ctx: AudioContext;
  private readonly out: AudioNode;
  private readonly hiss: AudioBuffer;
  private track: Track | null = null;
  private step = 0;
  private nextAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private rush = 1;

  constructor(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.out = out;
    this.hiss = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const data = this.hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  play(track: Track | null): void {
    if (track === this.track) return;
    this.track = track;
    this.rush = 1;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!track) return;
    this.step = 0;
    this.nextAt = this.ctx.currentTime + 0.08;
    // O relógio do navegador é impreciso: agenda-se um pouco à frente, no relógio do áudio.
    this.timer = setInterval(() => this.schedule(), 40);
  }

  /** Reta final da rodada: acelera a levada. */
  hurry(on: boolean): void {
    this.rush = on ? 1.16 : 1;
  }

  private schedule(): void {
    if (!this.track) return;
    // Voltando de uma aba suspensa: recomeça do agora em vez de tocar tudo atrasado.
    if (this.nextAt < this.ctx.currentTime - 0.2) this.nextAt = this.ctx.currentTime + 0.05;
    const groove = GROOVES[this.track];
    while (this.nextAt < this.ctx.currentTime + LOOKAHEAD) {
      this.playStep(groove, this.step, this.nextAt);
      this.nextAt += 60 / (groove.bpm * this.rush) / 4;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(g: Groove, step: number, at: number): void {
    const i = step % 16;
    const bar = Math.floor(step / 16);
    const root = ROOTS[bar] as number;
    if (g.surdo[i] !== '.') this.drum(at, g.surdo[i] === 'X' ? 62 : 82, g.surdo[i] === 'X' ? 0.75 : 0.42, 0.26);
    if (g.caixa[i] === 'x') this.shake(at, 0.13, 1500, 0.09);
    if (g.tamborim[i] === 'x') this.drum(at, 660, 0.12, 0.045);
    if (g.ganza[i] === 'x') this.shake(at, i % 4 === 0 ? 0.06 : 0.032, 6500, 0.04);
    if (g.cuica[i] === 'x' && bar % 2 === 1) this.cuica(at, i > 8);
    if (i % 8 === 0 || i === 6) this.pluck(at, root / 2, 0.3, 0.28, 'triangle');
    const degree = g.marimba[bar]?.[i];
    if (degree && degree !== '.') {
      const semitones = PENTATONIC[Number(degree)] as number;
      this.pluck(at, root * 2 * 2 ** (semitones / 12), 0.13, 0.22, 'sine');
      this.pluck(at, root * 8 * 2 ** (semitones / 12), 0.025, 0.07, 'sine');
    }
  }

  private envelope(at: number, gain: number, length: number): GainNode {
    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + 0.005);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    amp.connect(this.out);
    return amp;
  }

  private drum(at: number, frequency: number, gain: number, length: number): void {
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(frequency * 1.7, at);
    osc.frequency.exponentialRampToValueAtTime(frequency, at + 0.04);
    osc.connect(this.envelope(at, gain, length));
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  private shake(at: number, gain: number, cutoff: number, length: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.hiss;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = cutoff;
    source.connect(filter).connect(this.envelope(at, gain, length));
    source.start(at);
    source.stop(at + length + 0.02);
  }

  private pluck(at: number, frequency: number, gain: number, length: number, type: OscillatorType): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency;
    osc.connect(this.envelope(at, gain, length));
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  /** O "uh-ih" da cuíca: um glissando para cima ou para baixo. */
  private cuica(at: number, up: boolean): void {
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(up ? 330 : 560, at);
    osc.frequency.exponentialRampToValueAtTime(up ? 620 : 300, at + 0.11);
    osc.connect(this.envelope(at, 0.1, 0.16));
    osc.start(at);
    osc.stop(at + 0.18);
  }
}
