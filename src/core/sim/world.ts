import type { Vec } from '../lib/math.ts';
import type { Rng } from '../lib/rng.ts';
import { TUNING } from './tuning.ts';
import type { GameEvent, OutCause, PlayerInput, Surface } from './types.ts';

/**
 * active  = jogando
 * falling = passou da borda, sem volta
 * out     = eliminado
 * done    = terminou bem (cruzou a chegada)
 */
export type PlayerStatus = 'active' | 'falling' | 'out' | 'done';

export interface Player {
  readonly id: string;
  input: PlayerInput;
  status: PlayerStatus;

  x: number;
  y: number;
  /** Altura; 0 = no chão. */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Direção do olhar em radianos. Acumula sem dar a volta, para interpolar liso. */
  face: number;

  /** Cronômetros, em segundos restantes. */
  dash: number;
  cooldown: number;
  stun: number;
  guard: number;
  coyote: number;
  buffer: number;

  /** Investida ainda "armada": arremessa quem tocar até pousar. */
  lunging: boolean;
  /** Último valor do contador `press` já atendido. */
  pressSeen: number;
  /** Multiplicador individual de velocidade (ex.: quem está com a bomba). */
  pace: number;

  /** Ponto do chão que sustenta o jogador e o tipo de piso; null no ar. */
  footing: Vec | null;
  surface: Surface | null;

  lastHitBy: string | null;
  lastHitAt: number;
}

/** Estado físico de uma rodada. Não sabe qual minigame está rodando. */
export class World {
  /** Segundos de jogo desde o "VALENDO!". */
  time = 0;
  readonly rng: Rng;
  readonly players: Player[] = [];
  /** Modificadores globais que um minigame pode mexer para variar o caos. */
  readonly mods = { speed: 1, knock: 1, grip: 1 };

  private events: GameEvent[] = [];
  /** Grupos de eliminados, do primeiro ao último; quem sai no mesmo tick empata. */
  private readonly outs: { time: number; ids: string[] }[] = [];
  private sealed = false;

  constructor(rng: Rng) {
    this.rng = rng;
  }

  addPlayer(id: string, at: Vec, face: number): Player {
    const player: Player = {
      id,
      input: { x: 0, y: 0, press: 0 },
      status: 'active',
      x: at.x,
      y: at.y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      face,
      dash: 0,
      cooldown: 0,
      stun: 0,
      guard: 0,
      coyote: TUNING.coyote,
      buffer: 0,
      lunging: false,
      pressSeen: 0,
      pace: 1,
      footing: { x: at.x, y: at.y },
      surface: null,
      lastHitBy: null,
      lastHitAt: -Infinity,
    };
    this.players.push(player);
    return player;
  }

  find(id: string): Player | undefined {
    return this.players.find((p) => p.id === id);
  }

  /** Quem ainda está valendo (inclui quem está caindo mas ainda não saiu). */
  standing(): Player[] {
    return this.players.filter((p) => p.status === 'active' || p.status === 'falling');
  }

  active(): Player[] {
    return this.players.filter((p) => p.status === 'active');
  }

  emit(event: GameEvent): void {
    this.events.push(event);
  }

  /** Entrega e esvazia a fila de acontecimentos desde a última chamada. */
  drainEvents(): GameEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  say(text: string): void {
    this.emit({ k: 'say', text });
  }

  eliminate(player: Player, how: OutCause): void {
    if (player.status === 'out' || player.status === 'done') return;
    player.status = 'out';
    if (this.sealed) return;

    const last = this.outs.at(-1);
    if (last && last.time === this.time) last.ids.push(player.id);
    else this.outs.push({ time: this.time, ids: [player.id] });

    const recent = this.time - player.lastHitAt <= TUNING.creditSeconds;
    this.emit({ k: 'out', id: player.id, by: recent ? player.lastHitBy : null, how, x: player.x, y: player.y });
  }

  /** Fecha a classificação: daqui em diante ninguém mais é eliminado de verdade. */
  seal(): void {
    this.sealed = true;
  }

  /** Classificação padrão de sobrevivência: quem ficou primeiro, depois o último a sair... */
  survivalRanking(): string[][] {
    const outIds = new Set(this.outs.flatMap((group) => group.ids));
    const survivors = this.players.filter((p) => !outIds.has(p.id)).map((p) => p.id);
    const fallen = this.outs.map((group) => group.ids).reverse();
    return survivors.length > 0 ? [survivors, ...fallen] : fallen;
  }
}
