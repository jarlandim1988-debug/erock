import type { Player } from './world.ts';

/** O que o jogador está pedindo. É tudo o que um cliente pode mandar para a simulação. */
export interface PlayerInput {
  /** Direção analógica; tamanho acima de 1 é cortado pela física. */
  x: number;
  y: number;
  /**
   * Quantas vezes o botão de ação já foi apertado. É um contador, e não um
   * "está apertado", para nenhum toque rápido se perder entre dois pacotes.
   */
  press: number;
  /**
   * Número de ordem do comando, em jogo pela rede. Volta no estado, e é assim
   * que a tela sabe quais comandos dela o servidor já atendeu.
   */
  n?: number;
}

/** Chão num ponto. `null` no lugar de Surface significa vazio: quem pisar, cai. */
export interface Surface {
  /** Multiplica a tração: 1 = normal, 0.12 = sabão. */
  grip: number;
  /** Multiplica a velocidade: 0.5 = melado. */
  speed: number;
  /** Velocidade do próprio chão (esteira, plataforma que anda ou gira). */
  vx: number;
  vy: number;
}

export const SOLID: Surface = { grip: 1, speed: 1, vx: 0, vy: 0 };

/**
 * Obstáculo sólido: um segmento (a-b) com raio. Com a = b vira um círculo.
 * Cobre amortecedor, barra giratória, pistão e poste com a mesma colisão.
 */
export interface Obstacle {
  id: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
  /** Velocidade de translação do obstáculo. */
  vx: number;
  vy: number;
  /** Velocidade angular (rad/s) em torno de (px, py). */
  spin: number;
  px: number;
  py: number;
  /** Empurrão extra ao tocar (amortecedor). 0 = só bloqueia. */
  kick: number;
}

export interface Arena {
  width: number;
  height: number;
  /** Com paredes, ninguém sai pelos limites; sem paredes, quem decide é surfaceAt. */
  walls: boolean;
}

export type OutCause = 'fall' | 'bomb' | 'crush';

/**
 * Acontecimentos pontuais. A simulação só relata; quem transforma em som,
 * partícula e tremor de tela é o cliente.
 */
export type GameEvent =
  | { k: 'dash'; id: string; x: number; y: number }
  | { k: 'hit'; id: string; by: string | null; x: number; y: number }
  | { k: 'bounce'; id: string; x: number; y: number }
  | { k: 'land'; id: string; x: number; y: number }
  | { k: 'fall'; id: string; x: number; y: number }
  | { k: 'out'; id: string; by: string | null; how: OutCause; x: number; y: number }
  | { k: 'boom'; x: number; y: number; r: number }
  | { k: 'respawn'; id: string; x: number; y: number }
  | { k: 'finish'; id: string; place: number }
  /** Aviso grande no meio da tela ("GIRA!", "TURBO!"). */
  | { k: 'say'; text: string }
  /** Efeito próprio de um minigame, interpretado só pela view dele. */
  | { k: 'fx'; name: string; x: number; y: number; id?: string; n?: number };

/** O que a física precisa saber do minigame em andamento. */
export interface PhysicsRules {
  readonly arena: Arena;
  surfaceAt(x: number, y: number): Surface | null;
  obstacles(): readonly Obstacle[];
  onHit(attacker: Player, victim: Player): void;
  onTouch(a: Player, b: Player): void;
  onFall(player: Player): void;
}
