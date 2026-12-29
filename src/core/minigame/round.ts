import { round2, round3 } from '../lib/math.ts';
import { Rng } from '../lib/rng.ts';
import { stepPhysics } from '../sim/physics.ts';
import type { PhysicsRules } from '../sim/types.ts';
import { World, type Player, type PlayerStatus } from '../sim/world.ts';
import type { Minigame, MinigameDef } from './minigame.ts';

/** Retrato de um jogador: basta para desenhá-lo e para continuar o movimento dele. */
export interface PlayerSnap {
  id: string;
  status: PlayerStatus;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  face: number;
  /** Cronômetros, em segundos restantes (ver Player). */
  stun: number;
  dash: number;
  cooldown: number;
  guard: number;
  buffer: number;
  lunging: boolean;
  pace: number;
  /** A direção que está sendo pedida e o número do último comando atendido. */
  ix: number;
  iy: number;
  n: number;
}

/** Tudo o que é preciso para desenhar um instante da rodada. Vira JSON na rede. */
export interface RoundSnapshot<State = unknown> {
  /** Segundos desde o "VALENDO!". */
  time: number;
  /** Segundos até o limite. */
  left: number;
  over: boolean;
  mods: World['mods'];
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
  /** Física sem consequências: para prever, os encontros não chamam as regras do minigame. */
  private readonly harmless: PhysicsRules;

  constructor(def: MinigameDef, playerIds: readonly string[], seed: number) {
    this.def = def;
    this.world = new World(new Rng(seed));
    this.game = def.create(this.world, playerIds.length);
    const { game } = this;
    this.harmless = {
      arena: game.arena,
      surfaceAt: (x, y) => game.surfaceAt(x, y),
      obstacles: () => game.obstacles(),
      onHit() {},
      onTouch() {},
      onFall() {},
    };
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
      this.settle(this.game, dt);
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

  // --------------------------------------------------------------- previsão

  /** Coloca esta rodada no instante de um retrato vindo do servidor. */
  restore(snap: RoundSnapshot, layout: unknown): void {
    this.over = snap.over;
    this.world.time = snap.time;
    Object.assign(this.world.mods, snap.mods);
    this.game.restore(snap.state, layout);
    for (const { ix, iy, n, ...body } of snap.players) {
      const player = this.world.find(body.id);
      if (!player) continue;
      Object.assign(player, body, {
        input: { x: ix, y: iy, press: 0, n },
        pressSeen: 0,
        coyote: 0,
        footing: null,
        surface: this.game.surfaceAt(body.x, body.y),
      });
    }
    this.world.drainEvents();
  }

  /**
   * Avança só o que é previsível: corpos, encontros e cenário em movimento.
   * Quem perde, quem recebe a bomba, o que cai do céu: isso só o servidor decide.
   */
  foresee(dt: number): void {
    if (this.over) {
      this.settle(this.harmless, dt);
      return;
    }
    this.world.time += dt;
    stepPhysics(this.world, this.harmless, dt);
    this.game.coast(dt);
  }

  /** Rodada encerrada: ninguém mais comanda, e os corpos terminam de parar. */
  private settle(rules: PhysicsRules, dt: number): void {
    for (const p of this.world.players) p.input = { ...p.input, x: 0, y: 0 };
    stepPhysics(this.world, rules, dt);
  }

  snapshot(): RoundSnapshot {
    return {
      time: round2(this.world.time),
      left: round2(Math.max(0, this.def.seconds - this.world.time)),
      over: this.over,
      mods: { ...this.world.mods, knock: round2(this.world.mods.knock) },
      players: this.world.players.map(toSnap),
      state: this.game.state(),
    };
  }
}

const toSnap = (p: Player): PlayerSnap => ({
  id: p.id,
  status: p.status,
  x: round2(p.x),
  y: round2(p.y),
  z: round2(p.z),
  vx: round2(p.vx),
  vy: round2(p.vy),
  vz: round2(p.vz),
  face: round2(p.face),
  stun: round3(p.stun),
  dash: round3(p.dash),
  cooldown: round3(p.cooldown),
  guard: round3(p.guard),
  buffer: round3(p.buffer),
  lunging: p.lunging,
  pace: p.pace,
  ix: round2(p.input.x),
  iy: round2(p.input.y),
  n: p.input.n ?? 0,
});
