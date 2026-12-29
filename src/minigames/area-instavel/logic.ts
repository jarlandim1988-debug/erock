import { feelsLikeShoving, findShove, steer, wobble, type Danger } from '../../core/bots/steering.ts';
import { TAU, approach, clamp, clamp01, lerp, normalize, round2, round3, type Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type BotMind, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import type { Surface } from '../../core/sim/types.ts';
import type { Player, World } from '../../core/sim/world.ts';

export type AreaShape = 'disco' | 'quadrado' | 'cruz' | 'rosca';

export interface AreaState {
  x: number;
  y: number;
  r: number;
  /** Acumula sem dar a volta, para girar liso na interpolação. */
  angle: number;
  /** No ritmo de agora, por segundo: translação, giro e encolhimento. */
  vx: number;
  vy: number;
  spin: number;
  squeeze: number;
  shrinking: boolean;
}

export interface AreaLayout {
  shape: AreaShape;
  width: number;
  height: number;
}

/** Proporções de cada formato em relação ao raio. A view usa as mesmas para desenhar. */
export const SHAPE = { squareSide: 0.88, crossArm: 0.42, ringHole: 0.32 } as const;

type Mood = 'gira' | 'anda' | 'encolhe';

const MIN_RADIUS = 0.6;
/** Depois disto a área encolhe sem parar: alguém vai cair. */
const FINAL_AT = 38;

/** A única plataforma do mundo anda, gira e encolhe. Jogue os outros para fora. */
class AreaInstavel extends Minigame<AreaState, AreaLayout> {
  readonly arena: Arena = { width: 24, height: 14.5, walls: false };
  private shape: AreaShape;
  private x: number;
  private y: number;
  private r: number;
  private angle = 0;
  private vx = 0;
  private vy = 0;
  private spin = 0;
  private spinTarget = 0;
  private cruise = 0;
  private waypoint: Vec;
  /** Quanto ainda falta encolher neste espasmo, e a velocidade com que encolhe agora. */
  private toShrink = 0;
  private squeeze = 0;
  private moods: Mood[] = [];
  private nextMoodAt = 2.5;
  private finale = false;

  constructor(world: World, playerCount: number) {
    super(world);
    this.shape = world.rng.pick(['disco', 'disco', 'quadrado', 'cruz', 'rosca'] as const);
    this.x = this.arena.width / 2;
    this.y = this.arena.height / 2;
    this.r = lerp(5, 6.6, clamp01((playerCount - 2) / 6));
    this.waypoint = { x: this.x, y: this.y };
  }

  spawn(index: number, total: number): Vec {
    const ring = this.r * 0.68;
    // Na cruz só os braços têm chão: ocupa os quatro, com fila dentro de cada um.
    if (this.shape === 'cruz') {
      const arm = (index % 4) * (TAU / 4);
      const depth = this.r * (index < 4 ? 0.8 : 0.48);
      return { x: this.x + Math.cos(arm) * depth, y: this.y + Math.sin(arm) * depth };
    }
    const angle = (index / total) * TAU;
    return { x: this.x + Math.cos(angle) * ring, y: this.y + Math.sin(angle) * ring };
  }

  surfaceAt(x: number, y: number): Surface | null {
    const dx = x - this.x;
    const dy = y - this.y;
    if (!this.contains(dx, dy)) return null;
    // Translação + rotação: quem está parado é levado junto.
    return { grip: 0.8, speed: 1, vx: this.vx - this.spin * dy, vy: this.vy + this.spin * dx };
  }

  update(dt: number): void {
    const now = this.world.time;
    // A plataforma é pequena: o empurrão começa contido e cresce até virar sentença.
    this.world.mods.knock = lerp(0.45, 1.2, clamp01(now / 38));
    if (now >= this.nextMoodAt) this.changeMood(now);

    this.spin = approach(this.spin, this.spinTarget, 2, dt);
    this.cruiseTowardWaypoint(dt);
    if (now > FINAL_AT) {
      if (!this.finale) this.world.say('VAI SUMIR!');
      this.finale = true;
    }
    this.squeeze = (this.toShrink > 0 ? 1.1 : 0) + (this.finale ? 0.16 : 0);
    this.toShrink = Math.max(0, this.toShrink - 1.1 * dt);
    this.coast(dt);
  }

  /** A plataforma segue no ritmo em que está. */
  override coast(dt: number): void {
    this.angle += this.spin * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.r = Math.max(MIN_RADIUS, this.r - this.squeeze * dt);
  }

  override restore(state: AreaState, layout: AreaLayout): void {
    const { x, y, r, angle, vx, vy, spin, squeeze, shrinking } = state;
    Object.assign(this, { x, y, r, angle, vx, vy, spin, squeeze, finale: shrinking, shape: layout.shape });
  }

  state(): AreaState {
    return {
      x: round2(this.x),
      y: round2(this.y),
      r: round2(this.r),
      angle: round3(this.angle),
      vx: round2(this.vx),
      vy: round2(this.vy),
      spin: round2(this.spin),
      squeeze: round2(this.squeeze),
      shrinking: this.toShrink > 0 || this.finale,
    };
  }

  layout(): AreaLayout {
    return { shape: this.shape, width: this.arena.width, height: this.arena.height };
  }

  // ------------------------------------------------------------------ regras

  private contains(dx: number, dy: number): boolean {
    const dist = Math.hypot(dx, dy);
    if (this.shape === 'disco') return dist <= this.r;
    if (this.shape === 'rosca') return dist <= this.r && dist >= this.r * SHAPE.ringHole;
    // Formatos com lado: olha o ponto no referencial girado da plataforma.
    const cos = Math.cos(-this.angle);
    const sin = Math.sin(-this.angle);
    const lx = Math.abs(dx * cos - dy * sin);
    const ly = Math.abs(dx * sin + dy * cos);
    if (this.shape === 'quadrado') return Math.max(lx, ly) <= this.r * SHAPE.squareSide;
    return Math.max(lx, ly) <= this.r && Math.min(lx, ly) <= this.r * SHAPE.crossArm;
  }

  /** Os efeitos se acumulam: depois de alguns avisos ela anda, gira e encolhe ao mesmo tempo. */
  private changeMood(now: number): void {
    const { rng } = this.world;
    if (this.moods.length === 0) this.moods = rng.shuffle(['gira', 'anda', 'encolhe'] as const);
    const mood = this.moods.pop() as Mood;
    const heat = clamp01(now / 40);
    if (mood === 'gira') {
      const direction = this.spinTarget === 0 ? rng.sign() : -Math.sign(this.spinTarget);
      this.spinTarget = direction * rng.range(0.6, 0.9 + heat * 0.6);
      this.world.say('GIRA!');
    } else if (mood === 'anda') {
      this.cruise = rng.range(1.7, 2.2 + heat * 1.4);
      this.waypoint = this.drawWaypoint();
      this.world.say('ANDA!');
    } else {
      this.toShrink += this.r * 0.22;
      this.world.say('ENCOLHE!');
    }
    this.nextMoodAt = now + rng.range(3.6, 5);
  }

  private cruiseTowardWaypoint(dt: number): void {
    const dx = this.waypoint.x - this.x;
    const dy = this.waypoint.y - this.y;
    if (this.cruise > 0 && Math.hypot(dx, dy) < 0.8) this.waypoint = this.drawWaypoint();
    const dir = normalize(dx, dy);
    this.vx = approach(this.vx, dir.x * this.cruise, 1.6, dt);
    this.vy = approach(this.vy, dir.y * this.cruise, 1.6, dt);
  }

  private drawWaypoint(): Vec {
    const { width, height } = this.arena;
    const margin = Math.min(this.r * 0.8, height / 2 - 0.5);
    const { rng } = this.world;
    return { x: rng.range(margin, width - margin), y: rng.range(margin, height - margin) };
  }

  // -------------------------------------------------------------------- bots

  think(me: Player, mind: BotMind): Intent {
    // Prevê onde a plataforma estará: um ponto só é seguro se continuar em cima dela.
    const soon = 0.35;
    const danger: Danger = (x, y) => {
      const dx = x - (this.x + this.vx * soon);
      const dy = y - (this.y + this.vy * soon);
      if (!this.contains(dx, dy)) return 1;
      return Math.hypot(dx, dy) > this.r * 0.82 ? 0.35 : 0;
    };
    const shove = findShove(this.world, this, me);
    if (shove && feelsLikeShoving(mind, this.world.time, shove.gain)) {
      return { ...wobble(shove.dir, mind), dash: true };
    }

    const dx = this.x - me.x;
    const dy = this.y - me.y;
    const dist = Math.hypot(dx, dy);
    // Na rosca o centro é um buraco: o lugar bom é o meio do anel.
    const home = this.shape === 'rosca' ? this.r * 0.66 : 0;
    const pull = clamp((dist - home) / this.r, -1, 1) * 1.6;
    const toCenter = normalize(dx, dy);
    const prowl = this.towardNearest(me);
    const want = {
      x: toCenter.x * pull + prowl.x * 0.55 * mind.skill,
      y: toCenter.y * pull + prowl.y * 0.55 * mind.skill,
    };
    return { ...wobble(steer(me, want, danger), mind, 0.4), dash: false };
  }

  private towardNearest(me: Player): Vec {
    let best = Infinity;
    let dir: Vec = { x: 0, y: 0 };
    for (const p of this.world.active()) {
      const dist = Math.hypot(p.x - me.x, p.y - me.y);
      if (p === me || dist >= best) continue;
      best = dist;
      dir = normalize(p.x - me.x, p.y - me.y);
    }
    return dir;
  }
}

export const areaInstavel: MinigameDef = {
  id: 'area-instavel',
  name: 'Área Instável',
  rule: 'Jogue os outros para fora da plataforma.',
  hint: 'Ela anda, gira e encolhe. Perto da borda, qualquer empurrão mata.',
  seconds: 65,
  create: (world, playerCount) => new AreaInstavel(world, playerCount),
};
