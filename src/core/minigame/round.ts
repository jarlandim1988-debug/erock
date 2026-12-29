import { round2 } from '../lib/math.ts';
import { Rng } from '../lib/rng.ts';
import { stepPhysics } from '../sim/physics.ts';
import { TUNING } from '../sim/tuning.ts';
import { World, type Player, type PlayerStatus } from '../sim/world.ts';
import type { Minigame, MinigameDef } from './minigame.ts';

/** Retrato de um jogador para a tela. */
export interface PlayerSnap {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  face: number;
  status: PlayerStatus;
  stunned: boolean;
  dashing: boolean;
  /** Recarga da investida: 0 = pronta, 1 = acabou de usar. */
  recharge: number;
}

/** Tudo o que é preciso para desenhar um instante da rodada. Vira JSON na rede. */
export interface RoundSnapshot<State = unknown> {
  /** Segundos desde o "VALENDO!". */
  time: number;
  /** Segundos até o limite. */
  left: number;
  players: PlayerSnap[];
  /** Estado próprio do minigame, entendido só pela view dele. */
  state: State;
}

/**
 * O loop base: uma rodada de um minigame qualquer.
 *
 * Não conhece placar, sala, rede nem tela. Quem usa (a Match, o tutorial, a
 * vitrine da tela inicial) chama `step` em passo fixo e lê `snapshot`.
 */
export class Round {
  readonly def: MinigameDef;
  readonly world: World;
  readonly game: Minigame;
  private over = false;

  constructor(def: MinigameDef, playerIds: readonly string[], seed: number) {
    this.def = def;
    this.world = new World(new Rng(seed));
    this.game = def.create(this.world, playerIds.length);
    const { width, height } = this.game.arena;
    playerIds.forEach((id, i) => {
      const at = this.game.spawn(i, playerIds.length);
      this.world.addPlayer(id, at, Math.atan2(height / 2 - at.y, width / 2 - at.x));
    });
    this.game.start();
  }

  get finished(): boolean {
    return this.over;
  }

  /** Avança um tick. Depois do fim, só a física continua, para a cena não congelar. */
  step(dt: number): void {
    if (this.over) {
      for (const p of this.world.players) p.input = { ...p.input, x: 0, y: 0 };
      stepPhysics(this.world, this.game, dt);
      return;
    }
    this.world.time += dt;
    stepPhysics(this.world, this.game, dt);
    this.game.update(dt);
    if (this.game.isOver() || this.world.time >= this.def.seconds) {
      this.over = true;
      this.world.seal();
    }
  }

  ranking(): string[][] {
    return this.game.ranking();
  }

  snapshot(): RoundSnapshot {
    return {
      time: round2(this.world.time),
      left: round2(Math.max(0, this.def.seconds - this.world.time)),
      players: this.world.players.map(toSnap),
      state: this.game.state(),
    };
  }
}

const toSnap = (p: Player): PlayerSnap => ({
  id: p.id,
  x: round2(p.x),
  y: round2(p.y),
  z: round2(p.z),
  vx: round2(p.vx),
  vy: round2(p.vy),
  face: round2(p.face),
  status: p.status,
  stunned: p.stun > 0,
  dashing: p.dash > 0 || p.lunging,
  recharge: round2(p.cooldown / TUNING.dash.cooldown),
});
