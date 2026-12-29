import { interpolate } from '../../core/lib/interpolate.ts';
import { clamp } from '../../core/lib/math.ts';
import type { RoundSnapshot } from '../../core/minigame/round.ts';
import type { GameEvent } from '../../core/sim/types.ts';

interface Entry {
  at: number;
  snap: RoundSnapshot;
}

export interface Frame {
  snap: RoundSnapshot | null;
  /** Acontecimentos que se tornaram visíveis neste quadro. */
  events: GameEvent[];
}

/** Atraso (s) acima do qual não vale a pena acelerar: pula direto para o presente. */
const JUMP = 0.5;

/**
 * Transforma estados que chegam aos trancos em movimento liso. É o que a sala
 * local usa; online, quem cuida disso é o Predictor.
 *
 * Mostra o mundo `delay` segundos atrás do último estado recebido, para quase
 * sempre haver um estado antes e um depois do instante exibido. O cursor nunca
 * anda para trás: ele acelera ou freia de leve até a distância certa.
 */
export class SnapshotBuffer {
  private readonly delay: number;
  private entries: Entry[] = [];
  private pending: { at: number; events: GameEvent[] }[] = [];
  private playhead: number | null = null;

  constructor(delay: number) {
    this.delay = delay;
  }

  push(at: number, snap: RoundSnapshot, events: GameEvent[]): void {
    this.entries.push({ at, snap });
    if (events.length > 0) this.pending.push({ at, events });
    if (this.entries.length > 90) this.entries.shift();
  }

  clear(): void {
    this.entries = [];
    this.pending = [];
    this.playhead = null;
  }

  /** Avança `dt` e devolve o que exibir. */
  advance(dt: number): Frame {
    const newest = this.entries.at(-1);
    if (!newest) return { snap: null, events: [] };

    const playhead = this.movePlayhead(dt, newest.at);
    while (this.entries.length > 2 && (this.entries[1] as Entry).at <= playhead) this.entries.shift();

    const events = this.pending.filter((p) => p.at <= playhead).flatMap((p) => p.events);
    if (events.length > 0) this.pending = this.pending.filter((p) => p.at > playhead);

    return { snap: this.sample(playhead), events };
  }

  private movePlayhead(dt: number, newest: number): number {
    const target = newest - this.delay;
    if (this.playhead === null) {
      this.playhead = target;
    } else {
      const drift = target - this.playhead;
      if (drift > JUMP) this.playhead = target;
      else this.playhead = Math.min(newest, Math.max(this.playhead, this.playhead + dt * clamp(1 + drift * 5, 0.4, 2.5)));
    }
    return this.playhead;
  }

  private sample(at: number): RoundSnapshot {
    const next = this.entries.findIndex((e) => e.at > at);
    if (next === 0) return (this.entries[0] as Entry).snap;
    if (next < 0) return (this.entries.at(-1) as Entry).snap;
    const a = this.entries[next - 1] as Entry;
    const b = this.entries[next] as Entry;
    return interpolate(a.snap, b.snap, (at - a.at) / (b.at - a.at));
  }
}
