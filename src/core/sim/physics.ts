import { angleDelta, approach, clampToUnit, normalize, type Vec } from '../lib/math.ts';
import { SOLID, type Obstacle, type PhysicsRules, type Surface } from './types.ts';
import { TUNING } from './tuning.ts';
import type { Player, World } from './world.ts';

/**
 * Um tick de física para todos os jogadores.
 *
 * Ordem importa: primeiro cada um se move, depois resolvem-se os encontros
 * (jogador x jogador, jogador x obstáculo) e só então se confere o chão. Assim
 * um empurrão na beirada já conta a queda no mesmo tick.
 */
export function stepPhysics(world: World, rules: PhysicsRules, dt: number): void {
  for (const p of world.players) {
    if (p.status === 'active') control(world, p, dt);
    if (p.status === 'active' || p.status === 'falling') {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }
  collidePlayers(world, rules);
  collideObstacles(world, rules);
  if (rules.arena.walls) collideWalls(world, rules);
  for (const p of world.players) {
    if (p.status === 'active') settle(world, rules, p, dt);
    else if (p.status === 'falling') plunge(rules, p, dt);
  }
}

/**
 * Arremessa um jogador. Usado pela investida e por qualquer perigo de minigame
 * (explosão, fruta, barra), para todo impacto ter a mesma linguagem.
 */
export function knock(
  world: World,
  victim: Player,
  dir: Vec,
  speed: number,
  options: { by?: string; lift?: number; stun?: number } = {},
): void {
  const power = speed * world.mods.knock;
  victim.vx = dir.x * power;
  victim.vy = dir.y * power;
  victim.vz = options.lift ?? TUNING.hit.lift;
  victim.z = Math.max(victim.z, 0.01);
  victim.stun = options.stun ?? TUNING.hit.stun;
  victim.guard = TUNING.hit.guard;
  victim.dash = 0;
  victim.lunging = false;
  if (options.by !== undefined) {
    victim.lastHitBy = options.by;
    victim.lastHitAt = world.time;
  }
  world.emit({ k: 'hit', id: victim.id, by: options.by ?? null, x: victim.x, y: victim.y });
}

// ---------------------------------------------------------------- movimento

function control(world: World, p: Player, dt: number): void {
  p.dash = Math.max(0, p.dash - dt);
  p.cooldown = Math.max(0, p.cooldown - dt);
  p.stun = Math.max(0, p.stun - dt);
  p.guard = Math.max(0, p.guard - dt);
  p.buffer = Math.max(0, p.buffer - dt);
  if (p.input.press !== p.pressSeen) {
    p.pressSeen = p.input.press;
    p.buffer = TUNING.dash.buffer;
  }

  const grounded = p.z <= 0 && p.vz <= 0;
  const wish = clampToUnit(p.input.x, p.input.y);

  // Vale também no ar: quem foi arremessado pode se salvar se reagir a tempo.
  if (p.buffer > 0 && p.cooldown === 0 && p.stun === 0) {
    startDash(world, p, wish);
    return;
  }
  // Durante a investida a trajetória é fixa: é um compromisso, não um atalho.
  if (p.dash > 0) return;

  const surface = p.surface ?? SOLID;
  const speed = TUNING.walkSpeed * world.mods.speed * p.pace * surface.speed;

  if (p.stun > 0) {
    const grip = grounded ? TUNING.stunGrip * surface.grip : 0;
    p.vx = approach(p.vx, grounded ? surface.vx : p.vx, grip, dt);
    p.vy = approach(p.vy, grounded ? surface.vy : p.vy, grip, dt);
    return;
  }

  const grip = grounded ? TUNING.grip * surface.grip * world.mods.grip : TUNING.airGrip;
  p.vx = approach(p.vx, wish.x * speed + (grounded ? surface.vx : 0), grip, dt);
  p.vy = approach(p.vy, wish.y * speed + (grounded ? surface.vy : 0), grip, dt);

  if (Math.hypot(wish.x, wish.y) > 0.1) {
    p.face += angleDelta(p.face, Math.atan2(wish.y, wish.x)) * (1 - Math.exp(-16 * dt));
  }
}

function startDash(world: World, p: Player, wish: Vec): void {
  const aiming = Math.hypot(wish.x, wish.y) > 0.1;
  const dir = aiming ? normalize(wish.x, wish.y) : { x: Math.cos(p.face), y: Math.sin(p.face) };
  const speed = TUNING.dash.speed * Math.max(0.8, world.mods.speed);
  p.vx = dir.x * speed;
  p.vy = dir.y * speed;
  p.vz = TUNING.dash.hop;
  p.z = 0.01;
  p.face += angleDelta(p.face, Math.atan2(dir.y, dir.x));
  p.dash = TUNING.dash.duration;
  p.cooldown = TUNING.dash.cooldown;
  p.buffer = 0;
  p.lunging = true;
  world.emit({ k: 'dash', id: p.id, x: p.x, y: p.y });
}

// ------------------------------------------------------------------- chão

/** Decide se o jogador está no ar, no chão ou acabou de perder o chão. */
function settle(world: World, rules: PhysicsRules, p: Player, dt: number): void {
  if (p.z > 0 || p.vz > 0) {
    p.vz -= TUNING.gravity * dt;
    p.z += p.vz * dt;
    if (p.z > 0) {
      p.footing = null;
      return;
    }
  }

  const footing = findFooting(rules, p);
  if (footing) {
    if (p.vz < -2) world.emit({ k: 'land', id: p.id, x: p.x, y: p.y });
    p.z = 0;
    p.vz = 0;
    p.footing = footing.at;
    p.surface = footing.surface;
    p.coyote = TUNING.coyote;
    if (p.dash === 0) p.lunging = false;
    return;
  }

  p.footing = null;
  p.coyote -= dt;
  if (p.coyote > 0 && p.vz === 0) return;
  p.vz = Math.min(p.vz, -TUNING.dropSpeed) - TUNING.gravity * dt;
  p.z += p.vz * dt;
  if (p.z < -TUNING.sinkDepth) {
    p.status = 'falling';
    p.lunging = false;
    world.emit({ k: 'fall', id: p.id, x: p.x, y: p.y });
  }
}

/** Procura chão no centro e, se não houver, em volta do pé. */
function findFooting(rules: PhysicsRules, p: Player): { at: Vec; surface: Surface } | null {
  const reach = TUNING.radius * TUNING.footReach;
  for (const [ox, oy] of FOOT_OFFSETS) {
    const at = { x: p.x + ox * reach, y: p.y + oy * reach };
    const surface = rules.surfaceAt(at.x, at.y);
    if (surface) return { at, surface };
  }
  return null;
}

const FOOT_OFFSETS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function plunge(rules: PhysicsRules, p: Player, dt: number): void {
  p.vz -= TUNING.gravity * dt;
  p.z += p.vz * dt;
  p.vx = approach(p.vx, 0, 1.5, dt);
  p.vy = approach(p.vy, 0, 1.5, dt);
  if (p.z < -TUNING.fallDepth) rules.onFall(p);
}

// ------------------------------------------------------------- encontros

function collidePlayers(world: World, rules: PhysicsRules): void {
  const list = world.players;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i] as Player;
      const b = list[j] as Player;
      if (a.status !== 'active' || b.status !== 'active') continue;
      if (Math.abs(a.z - b.z) > TUNING.radius * 2) continue;

      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const reach = TUNING.radius * 2;
      if (dist >= reach) continue;
      if (dist < 1e-4) {
        // Exatamente no mesmo ponto: qualquer direção serve, desde que seja uma.
        dx = 1;
        dy = 0;
        dist = 1;
      }
      const n = { x: dx / dist, y: dy / dist };

      separate(a, b, n, reach - Math.hypot(b.x - a.x, b.y - a.y));
      if (!tryShove(world, rules, a, b, n)) bump(a, b, n);
      rules.onTouch(a, b);
    }
  }
}

function separate(a: Player, b: Player, n: Vec, overlap: number): void {
  a.x -= (n.x * overlap) / 2;
  a.y -= (n.y * overlap) / 2;
  b.x += (n.x * overlap) / 2;
  b.y += (n.y * overlap) / 2;
}

/** Investida acertou alguém? Trata também a trombada de duas investidas. */
function tryShove(world: World, rules: PhysicsRules, a: Player, b: Player, n: Vec): boolean {
  const aHits = a.lunging && b.guard === 0 && a.vx * n.x + a.vy * n.y > 1;
  const bHits = b.lunging && a.guard === 0 && -(b.vx * n.x + b.vy * n.y) > 1;
  if (!aHits && !bHits) return false;

  // Direções calculadas antes de mexer nas velocidades: a trombada é simultânea.
  const aDir = shoveDirection(a, n);
  const bDir = shoveDirection(b, { x: -n.x, y: -n.y });
  if (aHits) shove(world, a, b, aDir, bHits);
  if (bHits) shove(world, b, a, bDir, aHits);
  if (aHits) rules.onHit(a, b);
  if (bHits) rules.onHit(b, a);
  return true;
}

/** Mistura o rumo de quem bateu com a posição da vítima: dá para mirar o arremesso. */
function shoveDirection(attacker: Player, towardVictim: Vec): Vec {
  const heading = normalize(attacker.vx, attacker.vy);
  return normalize(heading.x * 0.6 + towardVictim.x * 0.4, heading.y * 0.6 + towardVictim.y * 0.4);
}

function shove(world: World, attacker: Player, victim: Player, dir: Vec, clash: boolean): void {
  if (!clash) {
    attacker.vx *= TUNING.hit.recoil;
    attacker.vy *= TUNING.hit.recoil;
    attacker.dash = 0;
    attacker.lunging = false;
  }
  knock(world, victim, dir, TUNING.hit.speed, { by: attacker.id });
}

function bump(a: Player, b: Player, n: Vec): void {
  const closing = (b.vx - a.vx) * n.x + (b.vy - a.vy) * n.y;
  if (closing >= 0) return;
  const impulse = (-(1 + TUNING.bumpBounce) * closing) / 2;
  a.vx -= n.x * impulse;
  a.vy -= n.y * impulse;
  b.vx += n.x * impulse;
  b.vy += n.y * impulse;
}

function collideObstacles(world: World, rules: PhysicsRules): void {
  const obstacles = rules.obstacles();
  if (obstacles.length === 0) return;
  for (const p of world.players) {
    if (p.status !== 'active') continue;
    for (const o of obstacles) hitObstacle(world, p, o);
  }
}

function hitObstacle(world: World, p: Player, o: Obstacle): void {
  const contact = closestOnSegment(p.x, p.y, o);
  const dx = p.x - contact.x;
  const dy = p.y - contact.y;
  const dist = Math.hypot(dx, dy);
  const reach = o.r + TUNING.radius;
  if (dist >= reach) return;

  const n = dist < 1e-4 ? { x: 0, y: -1 } : { x: dx / dist, y: dy / dist };
  p.x = contact.x + n.x * reach;
  p.y = contact.y + n.y * reach;

  // Velocidade do obstáculo no ponto de contato: translação + rotação.
  const surfaceVx = o.vx - o.spin * (contact.y - o.py);
  const surfaceVy = o.vy + o.spin * (contact.x - o.px);
  const closing = (p.vx - surfaceVx) * n.x + (p.vy - surfaceVy) * n.y;
  if (closing >= 0) return;

  const push = -closing * (1 + TUNING.obstacleBounce) + o.kick;
  p.vx += n.x * push;
  p.vy += n.y * push;
  if (-closing + o.kick > TUNING.obstacleThreshold) {
    p.stun = Math.max(p.stun, TUNING.obstacleStun);
    p.dash = 0;
    p.lunging = false;
    world.emit({ k: 'bounce', id: p.id, x: contact.x, y: contact.y });
  }
}

function closestOnSegment(x: number, y: number, o: Obstacle): Vec {
  const abx = o.bx - o.ax;
  const aby = o.by - o.ay;
  const lengthSq = abx * abx + aby * aby;
  if (lengthSq < 1e-8) return { x: o.ax, y: o.ay };
  const t = Math.min(1, Math.max(0, ((x - o.ax) * abx + (y - o.ay) * aby) / lengthSq));
  return { x: o.ax + abx * t, y: o.ay + aby * t };
}

function collideWalls(world: World, rules: PhysicsRules): void {
  const { width, height } = rules.arena;
  const r = TUNING.radius;
  for (const p of world.players) {
    if (p.status !== 'active') continue;
    if (p.x < r) bounceWall(p, 'x', r, 1);
    else if (p.x > width - r) bounceWall(p, 'x', width - r, -1);
    if (p.y < r) bounceWall(p, 'y', r, 1);
    else if (p.y > height - r) bounceWall(p, 'y', height - r, -1);
  }
}

function bounceWall(p: Player, axis: 'x' | 'y', limit: number, inward: 1 | -1): void {
  const speed = axis === 'x' ? 'vx' : 'vy';
  p[axis] = limit;
  if (p[speed] * inward < 0) p[speed] *= -TUNING.obstacleBounce;
}
