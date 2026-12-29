import type { Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import { SOLID, type Surface } from '../../core/sim/types.ts';
import type { Player } from '../../core/sim/world.ts';

export interface TreinoLayout {
  width: number;
  height: number;
}

const WIDTH = 15;
const HEIGHT = 9;

/**
 * Arena do tutorial: uma plataforma, o jogador e um João-bobo.
 * Fica fora do catálogo de propósito (não entra no sorteio), mas usa o mesmo
 * contrato dos outros: o tutorial ensina com a física de verdade.
 */
class Treino extends Minigame<null, TreinoLayout> {
  readonly arena: Arena = { width: WIDTH, height: HEIGHT, walls: false };

  spawn(index: number): Vec {
    return index === 0 ? { x: 3.5, y: HEIGHT / 2 } : { x: 11, y: HEIGHT / 2 };
  }

  surfaceAt(x: number, y: number): Surface | null {
    return x >= 0 && y >= 0 && x <= WIDTH && y <= HEIGHT ? SOLID : null;
  }

  update(): void {}

  /** Ninguém perde no treino: quem cai volta. */
  override onFall(p: Player): void {
    const { x, y } = this.spawn(this.world.players.indexOf(p));
    Object.assign(p, { status: 'active', x, y, z: 3, vx: 0, vy: 0, vz: 0, stun: 0, dash: 0, lunging: false });
    this.world.emit({ k: 'respawn', id: p.id, x, y });
  }

  override isOver(): boolean {
    return false;
  }

  state(): null {
    return null;
  }

  layout(): TreinoLayout {
    return { width: WIDTH, height: HEIGHT };
  }

  think(): Intent {
    return { x: 0, y: 0, dash: false };
  }
}

export const treino: MinigameDef = {
  id: 'treino',
  name: 'Treino',
  rule: 'Aprenda a andar e a empurrar.',
  hint: 'Sem pressa: aqui ninguém perde.',
  seconds: 3600,
  create: (world) => new Treino(world),
};
