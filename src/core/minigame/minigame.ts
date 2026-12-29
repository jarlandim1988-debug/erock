import type { Vec } from '../lib/math.ts';
import type { Rng } from '../lib/rng.ts';
import type { Arena, Obstacle, PhysicsRules, Surface } from '../sim/types.ts';
import type { Player, World } from '../sim/world.ts';

export type { Arena } from '../sim/types.ts';

/** O que um bot quer fazer agora. */
export interface Intent {
  x: number;
  y: number;
  dash: boolean;
}

/** Personalidade e memória de um bot. */
export interface BotMind {
  readonly rng: Rng;
  /** 0 = distraído, 1 = afiado. Afeta tempo de reação e pontaria. */
  readonly skill: number;
  /** Rascunho livre para o minigame guardar algo entre decisões. */
  readonly memory: Record<string, number>;
}

/** Ficha de um minigame: textos do anúncio, duração e como criar uma rodada. */
export interface MinigameDef {
  readonly id: string;
  readonly name: string;
  /** Objetivo em uma frase; é o que aparece no anúncio e no tutorial. */
  readonly rule: string;
  /** Dica curta. */
  readonly hint: string;
  /** Tempo limite da rodada, em segundos. */
  readonly seconds: number;
  readonly create: (world: World, playerCount: number) => Minigame;
}

/**
 * Contrato de um minigame.
 *
 * O núcleo cuida de movimento, investida, colisão, queda, tempo e placar.
 * Quem estende só responde: onde tem chão, o que acontece a cada tick, o que a
 * tela precisa saber e como um bot joga. O resto tem padrão de "sobrevivência"
 * (último em pé vence) e pode ser sobrescrito.
 */
export abstract class Minigame<State = unknown, Layout = unknown> implements PhysicsRules {
  protected readonly world: World;

  constructor(world: World) {
    this.world = world;
  }

  // ------------------------------------------------------------ obrigatório

  /** Tamanho da arena; a câmera enquadra e as paredes (se houver) usam isto. */
  abstract readonly arena: Arena;

  /** Posição inicial do jogador `index` de `total`. */
  abstract spawn(index: number, total: number): Vec;

  /** Chão sob um ponto; null = vazio. Chamado várias vezes por tick: mantenha barato. */
  abstract surfaceAt(x: number, y: number): Surface | null;

  /** Regras próprias. Chamado uma vez por tick, depois da física. */
  abstract update(dt: number): void;

  /** O que muda durante a rodada. Só dados simples (vira JSON); regras em interpolate.ts. */
  abstract state(): State;

  /** O que NÃO muda durante a rodada (mapa, tamanhos). Enviado uma única vez. */
  abstract layout(): Layout;

  /** Decisão de um bot. Chamado algumas vezes por segundo por bot. */
  abstract think(me: Player, mind: BotMind): Intent;

  // --------------------------------------------------- opcional, com padrão

  /** Chamado uma vez, com todos os jogadores já posicionados. */
  start(): void {}

  obstacles(): readonly Obstacle[] {
    return NO_OBSTACLES;
  }

  /** Uma investida acertou. */
  onHit(_attacker: Player, _victim: Player): void {}

  /** Dois jogadores se encostaram (chamado a cada tick de contato). */
  onTouch(_a: Player, _b: Player): void {}

  /** Alguém terminou de cair. */
  onFall(player: Player): void {
    this.world.eliminate(player, 'fall');
  }

  /** A rodada acabou antes do tempo limite? */
  isOver(): boolean {
    return this.world.standing().length <= 1;
  }

  /** Classificação: lista de grupos, do primeiro ao último; mesmo grupo = empate. */
  ranking(): string[][] {
    return this.world.survivalRanking();
  }

  // ------------------------------------------- previsão (só em jogo online)

  /**
   * O inverso de `state` + `layout`: deixa esta instância como a do servidor.
   * A tela parte daí para prever o próximo instante com a mesma física. O
   * padrão serve a arenas em que nada muda; nas outras, o teste de contrato avisa.
   */
  restore(_state: State, _layout: Layout): void {}

  /** Continua por um passo o que já está em movimento, sem decidir quem perde nem o que surge. */
  coast(_dt: number): void {}
}

const NO_OBSTACLES: readonly Obstacle[] = [];
