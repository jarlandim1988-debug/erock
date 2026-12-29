import type { Vec } from '../../src/core/lib/math.ts';
import { Rng } from '../../src/core/lib/rng.ts';
import { Minigame, type Arena, type Intent, type MinigameDef } from '../../src/core/minigame/minigame.ts';
import { Round } from '../../src/core/minigame/round.ts';
import type { Obstacle, Surface } from '../../src/core/sim/types.ts';
import { World, type Player } from '../../src/core/sim/world.ts';
import { TICK } from '../../src/core/sim/tuning.ts';

export const FLOOR: Surface = { grip: 1, speed: 1, vx: 0, vy: 0 };
export const ICE: Surface = { grip: 0.12, speed: 1, vx: 0, vy: 0 };

export interface PlainOptions {
  ground?: (x: number, y: number) => Surface | null;
  spawns?: Vec[];
  obstacles?: Obstacle[];
  walls?: boolean;
  seconds?: number;
}

/** Minigame mínimo e real (sem mocks): um chão configurável e nenhuma regra extra. */
export class PlainGame extends Minigame<{ touches: number }> {
  readonly arena: Arena;
  touches = 0;
  private readonly options: PlainOptions;

  constructor(world: World, options: PlainOptions) {
    super(world);
    this.options = options;
    this.arena = { width: 40, height: 20, walls: options.walls ?? false };
  }
  spawn(index: number): Vec {
    return this.options.spawns?.[index] ?? { x: 5 + index * 4, y: 10 };
  }
  surfaceAt(x: number, y: number): Surface | null {
    return this.options.ground ? this.options.ground(x, y) : FLOOR;
  }
  override obstacles(): readonly Obstacle[] {
    return this.options.obstacles ?? [];
  }
  override onTouch(): void {
    this.touches++;
  }
  update(): void {}
  state(): { touches: number } {
    return { touches: this.touches };
  }
  layout(): null {
    return null;
  }
  think(): Intent {
    return { x: 0, y: 0, dash: false };
  }
}

export const plainDef = (options: PlainOptions = {}): MinigameDef => ({
  id: 'teste',
  name: 'Teste',
  rule: 'regra',
  hint: 'dica',
  seconds: options.seconds ?? 60,
  create: (world) => new PlainGame(world, options),
});

export function plainRound(ids: string[], options: PlainOptions = {}): Round {
  return new Round(plainDef(options), ids, 1);
}

/** Avança `seconds` de simulação em ticks fixos, chamando `each` antes de cada tick. */
export function run(round: Round, seconds: number, each?: (elapsed: number) => void): void {
  const ticks = Math.round(seconds / TICK);
  for (let i = 0; i < ticks; i++) {
    each?.(i * TICK);
    round.step(TICK);
  }
}

export function player(round: Round, id: string): Player {
  const found = round.world.players.find((p) => p.id === id);
  if (!found) throw new Error(`jogador ${id} não existe`);
  return found;
}

export const hold = (p: Player, x: number, y: number): void => {
  p.input = { ...p.input, x, y };
};

export const press = (p: Player): void => {
  p.input = { ...p.input, press: p.input.press + 1 };
};

export const freshWorld = (seed = 1): World => new World(new Rng(seed));
