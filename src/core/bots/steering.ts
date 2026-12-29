import { TAU, normalize, type Vec } from '../lib/math.ts';
import type { BotMind } from '../minigame/minigame.ts';
import type { Arena, PhysicsRules } from '../sim/types.ts';
import type { Player, World } from '../sim/world.ts';

/**
 * Peças para montar o `think` de um bot.
 *
 * A ideia central: o minigame diz o que o bot QUER (uma direção) e o que é
 * PERIGOSO (uma função), e `steer` acha o melhor caminho entre os dois. Assim
 * um bot novo sai em poucas linhas e já sabe desviar.
 */

/** Perigo num ponto: 0 = tranquilo, 1 = não pise. */
export type Danger = (x: number, y: number) => number;

const DIRECTIONS: readonly Vec[] = Array.from({ length: 16 }, (_, i) => ({
  x: Math.cos((i / 16) * TAU),
  y: Math.sin((i / 16) * TAU),
}));

/** Distâncias à frente em que o perigo é medido, e o peso de cada uma. */
const LOOK_AHEAD: readonly (readonly [number, number])[] = [
  [0.9, 1.7],
  [1.9, 1.1],
  [3.0, 0.5],
];

/** Melhor direção para seguir `want` sem entrar em `danger`. Pode ser "fique parado". */
export function steer(me: Player, want: Vec, danger: Danger): Vec {
  let best: Vec = { x: 0, y: 0 };
  let bestScore = -2.4 * danger(me.x, me.y);
  for (const dir of DIRECTIONS) {
    let score = dir.x * want.x + dir.y * want.y;
    for (const [far, weight] of LOOK_AHEAD) score -= weight * danger(me.x + dir.x * far, me.y + dir.y * far);
    if (score > bestScore) {
      bestScore = score;
      best = dir;
    }
  }
  return best;
}

/** Direção em que há um buraco logo à frente e chão do outro lado, ao alcance da investida. */
export function leapDirection(rules: PhysicsRules, me: Player, want: Vec): Vec | null {
  const solid = (dir: Vec, far: number): boolean => rules.surfaceAt(me.x + dir.x * far, me.y + dir.y * far) !== null;
  let best: Vec | null = null;
  let bestScore = -0.5;
  for (const dir of DIRECTIONS) {
    if (solid(dir, 1.2) && solid(dir, 2.1)) continue;
    if (!solid(dir, 3.5) || !solid(dir, 4.2)) continue;
    const score = dir.x * want.x + dir.y * want.y;
    if (score > bestScore) {
      bestScore = score;
      best = dir;
    }
  }
  return best;
}

/** A investida nesta direção termina em chão firme? */
export const dashLandsSafely = (rules: PhysicsRules, me: Player, dir: Vec): boolean =>
  [2.6, 3.6, 4.4].every((far) => rules.surfaceAt(me.x + dir.x * far, me.y + dir.y * far) !== null);

export interface ShoveOption {
  dir: Vec;
  /** 1 = o empurrão joga a vítima no vazio; menor = só atrapalha. */
  gain: number;
}

/** Procura alguém ao alcance para arremessar, de preferência para fora. */
export function findShove(world: World, rules: PhysicsRules, me: Player, reach = 3): ShoveOption | null {
  if (me.cooldown > 0) return null;
  let best: ShoveOption | null = null;
  for (const other of world.players) {
    if (other === me || other.status !== 'active' || other.guard > 0) continue;
    const tx = other.x + other.vx * 0.1;
    const ty = other.y + other.vy * 0.1;
    const dist = Math.hypot(tx - me.x, ty - me.y);
    if (dist > reach || !rules.surfaceAt(tx, ty)) continue;
    const dir = normalize(tx - me.x, ty - me.y);
    const outside = [4, 5.5, 7].filter((far) => !rules.surfaceAt(tx + dir.x * far, ty + dir.y * far)).length;
    const gain = 0.3 + outside * 0.23;
    if (!best || gain > best.gain) best = { dir, gain };
  }
  return best;
}

/**
 * Vale a pena empurrar agora? Bots começam mansos e perdem a paciência com o
 * tempo, para o primeiro segundo da rodada não virar um massacre.
 */
export function feelsLikeShoving(mind: BotMind, now: number, gain: number): boolean {
  const patience = Math.min(1, Math.max(0, (now - 1.5) / 10));
  return mind.rng.chance(gain * patience * (0.06 + mind.skill * 0.2));
}

/** Passeio sem compromisso: escolhe um ponto da arena e vai até lá. */
export function wander(mind: BotMind, me: Player, arena: Arena, now: number, margin = 2): Vec {
  const { memory, rng } = mind;
  const arrived = Math.hypot((memory.wx ?? me.x) - me.x, (memory.wy ?? me.y) - me.y) < 1.2;
  if (arrived || now > (memory.wanderUntil ?? 0)) {
    memory.wx = rng.range(margin, arena.width - margin);
    memory.wy = rng.range(margin, arena.height - margin);
    memory.wanderUntil = now + rng.range(1.2, 3);
  }
  return normalize((memory.wx ?? me.x) - me.x, (memory.wy ?? me.y) - me.y);
}

/** Erra a pontaria: quanto menos habilidade, mais torto. */
export function wobble(dir: Vec, mind: BotMind, amount = 0.5): Vec {
  const angle = mind.rng.range(-1, 1) * amount * (1 - mind.skill);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: dir.x * cos - dir.y * sin, y: dir.x * sin + dir.y * cos };
}
