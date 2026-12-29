import { feelsLikeShoving, findShove, steer, wander, wobble, type Danger } from '../../core/bots/steering.ts';
import { TAU, clamp, clamp01, lerp, normalize, round2, round3, type Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type BotMind, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import { knock } from '../../core/sim/physics.ts';
import { SOLID, type Surface } from '../../core/sim/types.ts';
import type { Player, World } from '../../core/sim/world.ts';

/**
 * coco     = pequeno e rápido
 * jaca     = enorme, espalha todo mundo e deixa visgo que prende o pé
 * melancia = rola pela arena inteira
 */
export type HazardKind = 'coco' | 'jaca' | 'melancia';

export interface ChuvaState {
  hazards: {
    id: number;
    kind: HazardKind;
    x: number;
    y: number;
    /** Altura; 0 = no chão. */
    z: number;
    r: number;
    /** Avanço do aviso: 0 = sombra acabou de surgir, 1 = impacto. */
    warn: number;
    /** Direção (em radianos) e velocidade da melancia. */
    heading: number;
    speed: number;
    rolling: boolean;
  }[];
  goo: { id: number; x: number; y: number; r: number }[];
  /** Vidas por jogador, como texto (valor discreto). */
  lives: Record<string, string>;
}

export interface ChuvaLayout {
  width: number;
  height: number;
}

interface Hazard {
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  r: number;
  age: number;
  warnFor: number;
  dir: Vec;
  speed: number;
}

interface Goo {
  id: number;
  x: number;
  y: number;
  r: number;
  left: number;
}

/** O visgo encolhe no último meio segundo; o que se vê é o que prende o pé. */
const gooRadius = (g: Goo): number => g.r * clamp01(g.left * 2);

const KIND: Record<HazardKind, { r: number; warn: number }> = {
  coco: { r: 0.95, warn: 1.05 },
  jaca: { r: 1.9, warn: 1.55 },
  melancia: { r: 1.05, warn: 1 },
};

const LIVES = 2;
/** Fôlego depois de apanhar: sem isto, uma chuva só tiraria as duas vidas. */
const MERCY_SECONDS = 1.5;
const FALL_SECONDS = 0.45;
const DROP_HEIGHT = 13;
const GOO: Surface = { grip: 0.8, speed: 0.42, vx: 0, vy: 0 };
const STORM_AT = 36;

/** Olho no chão: a sombra mostra onde vai cair. O ritmo só aumenta. */
class ChuvaCaotica extends Minigame<ChuvaState, ChuvaLayout> {
  readonly arena: Arena = { width: 20, height: 12, walls: false };
  private hazards: Hazard[] = [];
  private goo: Goo[] = [];
  private readonly lives = new Map<string, number>();
  private readonly mercyUntil = new Map<string, number>();
  private nextDropAt = 0.3;
  private nextId = 1;
  private storm = false;

  constructor(world: World) {
    super(world);
    // Aqui a estrela é a fruta: empurrão atrapalha, mas não decide sozinho.
    world.mods.knock = 0.7;
  }

  override start(): void {
    for (const p of this.world.players) this.lives.set(p.id, LIVES);
  }

  spawn(index: number, total: number): Vec {
    const angle = (index / total) * TAU;
    const { width, height } = this.arena;
    return { x: width / 2 + Math.cos(angle) * width * 0.32, y: height / 2 + Math.sin(angle) * height * 0.32 };
  }

  surfaceAt(x: number, y: number): Surface | null {
    if (x < 0 || y < 0 || x > this.arena.width || y > this.arena.height) return null;
    return this.goo.some((g) => Math.hypot(x - g.x, y - g.y) < gooRadius(g)) ? GOO : SOLID;
  }

  update(dt: number): void {
    const now = this.world.time;
    if (now > STORM_AT && !this.storm) {
      this.storm = true;
      this.world.say('TEMPESTADE!');
    }
    while (now >= this.nextDropAt) {
      this.nextDropAt += this.storm ? 0.13 : lerp(0.95, 0.24, clamp01(now / STORM_AT));
      this.drop(now);
    }
    for (const h of this.move(dt)) this.splash(h);
    for (const h of this.hazards) if (this.isRolling(h)) this.runOver(h);
  }

  /** As frutas já no ar caem e as melancias rolam. Quem elas acertam, só o servidor diz. */
  override coast(dt: number): void {
    this.move(dt);
  }

  override restore(state: ChuvaState): void {
    this.hazards = state.hazards.map(({ id, kind, x, y, r, warn, heading, speed }) => {
      const warnFor = KIND[kind].warn;
      // A melancia só rola em quatro direções: arredondar desfaz o corte de casas do ângulo.
      const dir = { x: Math.round(Math.cos(heading)) || 0, y: Math.round(Math.sin(heading)) || 0 };
      return { id, kind, x, y, r, warnFor, age: warn * warnFor, dir, speed };
    });
    this.goo = state.goo.map((g) => ({ ...g, left: Infinity }));
    this.lives.clear();
    for (const [id, n] of Object.entries(state.lives)) this.lives.set(id, Number(n));
  }

  state(): ChuvaState {
    return {
      hazards: this.hazards.map((h) => {
        const warn = Math.min(1, h.age / h.warnFor);
        const untilImpact = h.warnFor - h.age;
        const falling = h.kind !== 'melancia' ? clamp01(untilImpact / FALL_SECONDS) * DROP_HEIGHT : 0;
        return {
          id: h.id,
          kind: h.kind,
          x: round2(h.x),
          y: round2(h.y),
          z: round2(falling),
          r: h.r,
          warn: round3(warn),
          heading: round3(Math.atan2(h.dir.y, h.dir.x)),
          speed: round2(h.speed),
          rolling: this.isRolling(h),
        };
      }),
      goo: this.goo.map((g) => ({ id: g.id, x: round2(g.x), y: round2(g.y), r: round2(gooRadius(g)) })),
      lives: Object.fromEntries([...this.lives].map(([id, n]) => [id, String(n)])),
    };
  }

  layout(): ChuvaLayout {
    return { width: this.arena.width, height: this.arena.height };
  }

  // ------------------------------------------------------------------ regras

  private drop(now: number): void {
    const { rng } = this.world;
    const roll = rng.next();
    const kind: HazardKind = now > 6 && roll < 0.17 ? 'melancia' : now > 3 && roll < 0.42 ? 'jaca' : 'coco';
    const { r, warn } = KIND[kind];
    const aim = this.pickTarget();
    const hazard: Hazard = {
      id: this.nextId++, kind, x: aim.x, y: aim.y, r, age: 0, warnFor: warn, dir: { x: 0, y: 0 }, speed: 0,
    };
    if (kind === 'melancia') this.aimRoller(hazard, aim);
    this.hazards.push(hazard);
  }

  /** Metade cai onde alguém vai estar; a outra metade, em qualquer canto. */
  private pickTarget(): Vec {
    const { rng } = this.world;
    const { width, height } = this.arena;
    const alive = this.world.active();
    if (alive.length === 0 || rng.chance(0.5)) {
      return { x: rng.range(0.8, width - 0.8), y: rng.range(0.8, height - 0.8) };
    }
    const p = rng.pick(alive);
    return {
      x: clamp(p.x + p.vx * 0.5 + rng.range(-1.2, 1.2), 0.5, width - 0.5),
      y: clamp(p.y + p.vy * 0.5 + rng.range(-1.2, 1.2), 0.5, height - 0.5),
    };
  }

  /** A melancia entra por uma borda e cruza passando pelo alvo. */
  private aimRoller(h: Hazard, through: Vec): void {
    const { rng } = this.world;
    const { width, height } = this.arena;
    const horizontal = rng.chance(0.6);
    const forward = rng.sign();
    if (horizontal) Object.assign(h, { x: forward > 0 ? -1.4 : width + 1.4, y: through.y, dir: { x: forward, y: 0 } });
    else Object.assign(h, { x: through.x, y: forward > 0 ? -1.4 : height + 1.4, dir: { x: 0, y: forward } });
    h.speed = rng.range(7.5, 10.5);
  }

  private isRolling(h: Hazard): boolean {
    return h.kind === 'melancia' && h.age >= h.warnFor;
  }

  /** Avança frutas e visgo. Devolve as que se espatifaram agora. */
  private move(dt: number): Hazard[] {
    this.goo = this.goo.filter((g) => (g.left -= dt) > 0);
    const { width, height } = this.arena;
    const landed: Hazard[] = [];
    this.hazards = this.hazards.filter((h) => {
      h.age += dt;
      if (h.age < h.warnFor) return true;
      if (h.kind !== 'melancia') {
        landed.push(h);
        return false;
      }
      h.x += h.dir.x * h.speed * dt;
      h.y += h.dir.y * h.speed * dt;
      return h.x > -3 && h.x < width + 3 && h.y > -3 && h.y < height + 3;
    });
    for (const h of landed) {
      this.world.emit({ k: 'fx', name: h.kind, x: h.x, y: h.y });
      if (h.kind === 'jaca') this.goo.push({ id: h.id, x: h.x, y: h.y, r: 1.75, left: 5 });
    }
    return landed;
  }

  private runOver(h: Hazard): void {
    for (const p of this.world.active()) {
      if (p.z < 1.2 && Math.hypot(p.x - h.x, p.y - h.y) < h.r + 0.45) this.hurt(p, this.sideways(h, p), 12);
    }
  }

  /** Atropelado voa para a frente e para o lado em que já estava. */
  private sideways(h: Hazard, p: Player): Vec {
    const side = (p.x - h.x) * -h.dir.y + (p.y - h.y) * h.dir.x >= 0 ? 1 : -1;
    return normalize(h.dir.x + -h.dir.y * side * 0.9, h.dir.y + h.dir.x * side * 0.9);
  }

  private splash(h: Hazard): void {
    const big = h.kind === 'jaca';
    for (const p of this.world.active()) {
      if (p.z > 1.5) continue;
      const dist = Math.hypot(p.x - h.x, p.y - h.y);
      const away = normalize(p.x - h.x, p.y - h.y);
      if (dist < h.r + 0.2) this.hurt(p, away, big ? 12 : 8);
      // A onda de choque da jaca só empurra, mas perto da borda isso basta.
      else if (big && dist < h.r + 1.8) knock(this.world, p, away, 7.5, { stun: 0.35 });
    }
  }

  private hurt(p: Player, away: Vec, power: number): void {
    const now = this.world.time;
    if (now < (this.mercyUntil.get(p.id) ?? 0)) return;
    this.mercyUntil.set(p.id, now + MERCY_SECONDS);
    const left = (this.lives.get(p.id) ?? 1) - 1;
    this.lives.set(p.id, left);
    if (left <= 0) this.world.eliminate(p, 'crush');
    else knock(this.world, p, away, power);
  }

  override onFall(p: Player): void {
    this.lives.set(p.id, 0);
    super.onFall(p);
  }

  // -------------------------------------------------------------------- bots

  think(me: Player, mind: BotMind): Intent {
    const { width, height } = this.arena;
    const danger: Danger = (x, y) => {
      const edge = Math.min(x, y, width - x, height - y);
      if (edge < 0) return 1;
      let risk = edge < 1.3 ? 0.45 : 0;
      for (const h of this.hazards) risk = Math.max(risk, this.threatAt(h, x, y));
      if (this.goo.some((g) => Math.hypot(x - g.x, y - g.y) < g.r)) risk = Math.max(risk, 0.3);
      return risk;
    };
    const shove = findShove(this.world, this, me);
    if (shove && feelsLikeShoving(mind, this.world.time, shove.gain * 0.6)) {
      return { ...wobble(shove.dir, mind), dash: true };
    }
    const stroll = wander(mind, me, this.arena, this.world.time, 3);
    const dir = steer(me, { x: stroll.x * 0.35, y: stroll.y * 0.35 }, danger);
    // Só os bots atentos usam a investida para escapar no último instante.
    const escape = danger(me.x, me.y) > 0.8 && me.cooldown === 0 && mind.rng.chance(mind.skill * 0.55);
    const safeLanding = danger(me.x + dir.x * 3.8, me.y + dir.y * 3.8) < 0.5;
    return { ...wobble(dir, mind, 0.5), dash: escape && safeLanding };
  }

  private threatAt(h: Hazard, x: number, y: number): number {
    if (h.kind !== 'melancia') {
      const near = Math.hypot(x - h.x, y - h.y) < h.r + 0.75;
      return near ? 0.6 + 0.4 * Math.min(1, h.age / h.warnFor) : 0;
    }
    // Faixa da melancia: perigosa só na frente dela.
    const ahead = (x - h.x) * h.dir.x + (y - h.y) * h.dir.y;
    const aside = Math.abs((x - h.x) * -h.dir.y + (y - h.y) * h.dir.x);
    return aside < h.r + 0.8 && ahead > -1 && ahead < 13 ? 0.9 : 0;
  }
}

export const chuvaCaotica: MinigameDef = {
  id: 'chuva-caotica',
  name: 'Chuva Caótica',
  rule: 'Está chovendo fruta! Fuja das sombras.',
  hint: 'Você aguenta uma pancada. A segunda é a última.',
  seconds: 60,
  create: (world) => new ChuvaCaotica(world),
};
