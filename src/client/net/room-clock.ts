import { TICK } from '../../core/sim/tuning.ts';

/** Diferença (s) que só se explica por a sala ter parado, e não por um pacote atrasado. */
const STOPPED = 0.5;
/** Quanto a melhor viagem é "esquecida" a cada estado: a rede muda com o tempo. */
const FORGET = 0.0002;
const TRIPS = 7;
/** Até medir a primeira ida e volta. */
const GUESS = 0.1;

/**
 * O relógio da sala visto daqui. Responde à pergunta da qual a previsão
 * depende: um comando enviado agora passa a valer em que instante da sala?
 */
export class RoomClock {
  /** Relógio da sala menos o daqui, medido pelo estado que chegou mais depressa. */
  private offset: number | null = null;
  private readonly trips: number[] = [];

  /** Chegou um estado do instante `at` da sala. */
  arrived(at: number, now: number): void {
    const sample = at - now;
    if (this.offset === null || sample < this.offset - STOPPED) this.offset = sample;
    else this.offset = Math.max(sample, this.offset - FORGET);
  }

  /** Uma ida e volta medida, em segundos. */
  pong(trip: number): void {
    this.trips.push(trip);
    if (this.trips.length > TRIPS) this.trips.shift();
  }

  /** Ida e volta típica: a mediana ignora um soluço isolado. */
  get trip(): number {
    if (this.trips.length === 0) return GUESS;
    return [...this.trips].sort((a, b) => a - b)[Math.floor(this.trips.length / 2)] as number;
  }

  /** Instante da sala em que vale um comando enviado em `now`. O passo extra é a espera pelo próximo. */
  reach(now: number): number {
    return now + (this.offset ?? 0) + this.trip + TICK;
  }
}
