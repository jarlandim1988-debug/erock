import { steer, wander, wobble, type Danger } from '../../core/bots/steering.ts';
import { TAU, clamp01, normalize, round2, type Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type BotMind, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import { knock } from '../../core/sim/physics.ts';
import { SOLID, type Obstacle, type Surface } from '../../core/sim/types.ts';
import type { Player, World } from '../../core/sim/world.ts';

export type BombaMode = 'normal' | 'turbo' | 'lento' | 'sabao';

export interface BombaState {
  mode: BombaMode;
  /** `heat` vai de 0 (recém-acesa) a 1 (explode agora), em `total` segundos. */
  bombs: { id: number; holder: string; heat: number; total: number }[];
}

export interface BombaLayout {
  pillars: { x: number; y: number; r: number }[];
}

interface Bomb {
  id: number;
  holder: Player;
  fuse: number;
  total: number;
  /** Logo após trocar de mão a bomba fica "colada": impede devolver no mesmo instante. */
  sticky: number;
}

/** Variação de velocidade: cada leva de bombas muda o ritmo da arena inteira. */
const MODES: Record<BombaMode, { speed: number; knock: number; grip: number; say: string }> = {
  normal: { speed: 1, knock: 1, grip: 1, say: '' },
  turbo: { speed: 1.4, knock: 1.2, grip: 1, say: 'TURBO!' },
  lento: { speed: 0.62, knock: 0.85, grip: 1, say: 'CÂMERA LENTA!' },
  sabao: { speed: 1.15, knock: 1.1, grip: 0.14, say: 'CHÃO ENSABOADO!' },
};

const BLAST_RADIUS = 3.4;
const HOLDER_PACE = 1.16;

const pillar = (index: number, x: number, y: number, r: number): Obstacle => ({
  id: `pilar${index}`, ax: x, ay: y, bx: x, by: y, r, vx: 0, vy: 0, spin: 0, px: x, py: y, kick: 6,
});

/** Batata quente com explosivo: encoste em alguém para se livrar da bomba. */
class BombaCaotica extends Minigame<BombaState, BombaLayout> {
  readonly arena: Arena = { width: 21, height: 12.5, walls: true };
  private pillars: Obstacle[];
  private bombs: Bomb[] = [];
  private mode: BombaMode = 'normal';
  private upcomingModes: BombaMode[] = [];
  private nextWaveAt = 0.9;
  private wave = 0;
  private nextBombId = 1;
  private readonly timesHeld = new Map<string, number>();

  constructor(world: World) {
    super(world);
    this.pillars = this.placePillars();
  }

  spawn(index: number, total: number): Vec {
    const angle = (index / total) * TAU;
    const { width, height } = this.arena;
    return { x: width * (0.5 + Math.cos(angle) * 0.41), y: height * (0.5 + Math.sin(angle) * 0.4) };
  }

  surfaceAt(): Surface {
    return SOLID;
  }

  override obstacles(): readonly Obstacle[] {
    return this.pillars;
  }

  update(dt: number): void {
    if (this.bombs.length === 0) {
      if (this.world.time >= this.nextWaveAt) this.lightBombs();
      return;
    }
    for (const bomb of this.bombs) {
      bomb.fuse -= dt;
      bomb.sticky = Math.max(0, bomb.sticky - dt);
    }
    const spent = this.bombs.filter((b) => b.fuse <= 0);
    if (spent.length === 0) return;
    this.bombs = this.bombs.filter((b) => b.fuse > 0);
    spent.forEach((b) => this.explode(b));
    if (this.bombs.length === 0) this.nextWaveAt = this.world.time + 1.5;
  }

  override onTouch(a: Player, b: Player): void {
    const bomb = this.bombs.find((held) => held.holder === a || held.holder === b);
    if (!bomb || bomb.sticky > 0) return;
    const from = bomb.holder;
    const to = from === a ? b : a;
    if (this.isHolding(to)) return;

    bomb.holder = to;
    bomb.sticky = 0.55;
    from.pace = 1;
    to.pace = HOLDER_PACE;
    // Um susto curto em quem recebe dá tempo de quem passou fugir.
    to.stun = Math.max(to.stun, 0.22);
    this.countHold(to);
    this.world.emit({ k: 'fx', name: 'pass', x: to.x, y: to.y, id: to.id });
  }

  state(): BombaState {
    return {
      mode: this.mode,
      bombs: this.bombs.map((b) => ({
        id: b.id, holder: b.holder.id, heat: round2(1 - b.fuse / b.total), total: round2(b.total),
      })),
    };
  }

  override restore(state: BombaState, layout: BombaLayout): void {
    this.mode = state.mode;
    this.pillars = layout.pillars.map(({ x, y, r }, i) => pillar(i, x, y, r));
    this.bombs = state.bombs.flatMap(({ id, holder, heat, total }) => {
      const player = this.world.find(holder);
      return player ? [{ id, holder: player, fuse: (1 - heat) * total, total, sticky: 0 }] : [];
    });
  }

  override coast(dt: number): void {
    for (const bomb of this.bombs) bomb.fuse = Math.max(0, bomb.fuse - dt);
  }

  layout(): BombaLayout {
    return { pillars: this.pillars.map((p) => ({ x: round2(p.ax), y: round2(p.ay), r: p.r })) };
  }

  // ------------------------------------------------------------------ regras

  private lightBombs(): void {
    const { world } = this;
    const alive = world.active();
    if (alive.length < 2) return;
    this.setMode(this.wave === 0 ? 'normal' : this.drawMode());
    this.wave++;

    // Prioriza quem segurou menos vezes; sorteio decide o empate.
    const order = world.rng
      .shuffle(alive)
      .sort((a, b) => (this.timesHeld.get(a.id) ?? 0) - (this.timesHeld.get(b.id) ?? 0));
    const count = alive.length >= 6 ? 2 : 1;
    for (const holder of order.slice(0, count)) {
      const total = Math.max(4.5, world.rng.range(7, 9.5) - this.wave * 0.5);
      this.bombs.push({ id: this.nextBombId++, holder, fuse: total, total, sticky: 0.4 });
      holder.pace = HOLDER_PACE;
      this.countHold(holder);
      world.emit({ k: 'fx', name: 'pass', x: holder.x, y: holder.y, id: holder.id });
    }
  }

  private explode(bomb: Bomb): void {
    const { holder } = bomb;
    this.world.emit({ k: 'boom', x: holder.x, y: holder.y, r: BLAST_RADIUS });
    holder.pace = 1;
    this.world.eliminate(holder, 'bomb');
    for (const p of this.world.active()) {
      const dist = Math.hypot(p.x - holder.x, p.y - holder.y);
      if (dist > BLAST_RADIUS) continue;
      knock(this.world, p, normalize(p.x - holder.x, p.y - holder.y), 13 * (1 - (dist / BLAST_RADIUS) * 0.5));
    }
  }

  private drawMode(): BombaMode {
    if (this.upcomingModes.length === 0) {
      const all: BombaMode[] = this.wave === 1 ? ['turbo', 'lento', 'sabao'] : ['normal', 'turbo', 'lento', 'sabao'];
      this.upcomingModes = this.world.rng.shuffle(all.filter((m) => m !== this.mode));
    }
    return this.upcomingModes.pop() as BombaMode;
  }

  private setMode(mode: BombaMode): void {
    this.mode = mode;
    const { speed, knock: power, grip, say } = MODES[mode];
    Object.assign(this.world.mods, { speed, knock: power, grip });
    if (say) this.world.say(say);
  }

  private isHolding(p: Player): boolean {
    return this.bombs.some((b) => b.holder === p);
  }

  private countHold(p: Player): void {
    this.timesHeld.set(p.id, (this.timesHeld.get(p.id) ?? 0) + 1);
  }

  /** Quatro pilares elásticos, espelhados para ninguém nascer em desvantagem. */
  private placePillars(): Obstacle[] {
    const { rng } = this.world;
    const dx = rng.range(3.2, 5);
    const dy = rng.range(1.9, 2.7);
    const tilt = rng.sign() * rng.range(0, 0.9);
    const spots = [
      [dx, dy + tilt],
      [-dx, -dy - tilt],
      [dx, -dy + tilt],
      [-dx, dy - tilt],
    ] as const;
    return spots.map(([ox, oy], i) => pillar(i, this.arena.width / 2 + ox, this.arena.height / 2 + oy, 0.8));
  }

  // -------------------------------------------------------------------- bots

  think(me: Player, mind: BotMind): Intent {
    const nearPillar = (x: number, y: number): number =>
      this.pillars.some((p) => Math.hypot(x - p.ax, y - p.ay) < p.r + 0.75) ? 0.7 : 0;
    return this.isHolding(me) ? this.chase(me, mind, nearPillar) : this.flee(me, mind, nearPillar);
  }

  private chase(me: Player, mind: BotMind, pillars: Danger): Intent {
    let prey: Player | undefined;
    let best = Infinity;
    for (const p of this.world.active()) {
      const dist = Math.hypot(p.x - me.x, p.y - me.y);
      if (p !== me && !this.isHolding(p) && dist < best) {
        best = dist;
        prey = p;
      }
    }
    if (!prey) return { x: 0, y: 0, dash: false };
    const lead = clamp01(best / 8) * 0.5;
    const aim = normalize(prey.x + prey.vx * lead - me.x, prey.y + prey.vy * lead - me.y);
    const dash = best < 3.4 && me.cooldown === 0 && mind.rng.chance(0.3 + mind.skill * 0.6);
    return { ...wobble(dash ? aim : steer(me, aim, pillars), mind), dash };
  }

  private flee(me: Player, mind: BotMind, pillars: Danger): Intent {
    const { width, height } = this.arena;
    const threats = this.bombs.map((b) => b.holder);
    const danger: Danger = (x, y) => {
      const edge = Math.min(x, y, width - x, height - y);
      const wall = edge < 0.4 ? 1 : edge < 1.6 ? 0.45 : 0;
      const bomb = threats.reduce((sum, t) => sum + clamp01(1.3 - Math.hypot(x - t.x, y - t.y) / 4), 0);
      return Math.max(wall, pillars(x, y), Math.min(1.4, bomb));
    };
    const closest = threats.reduce((min, t) => Math.min(min, Math.hypot(t.x - me.x, t.y - me.y)), Infinity);
    const stroll = wander(mind, me, this.arena, this.world.time);
    const want = closest > 7 ? { x: stroll.x * 0.6, y: stroll.y * 0.6 } : this.awayFrom(me, threats);
    const dir = steer(me, want, danger);
    const dash = closest < 2.4 && me.cooldown === 0 && mind.rng.chance(mind.skill * 0.5);
    return { ...wobble(dir, mind, 0.4), dash };
  }

  private awayFrom(me: Player, threats: Player[]): Vec {
    let x = 0;
    let y = 0;
    for (const t of threats) {
      const dist = Math.max(0.5, Math.hypot(me.x - t.x, me.y - t.y));
      x += (me.x - t.x) / (dist * dist);
      y += (me.y - t.y) / (dist * dist);
    }
    return normalize(x, y);
  }
}

export const bombaCaotica: MinigameDef = {
  id: 'bomba-caotica',
  name: 'Bomba Caótica',
  rule: 'Está com a bomba? Encoste em alguém, rápido!',
  hint: 'A cada explosão o ritmo da arena muda.',
  seconds: 75,
  create: (world) => new BombaCaotica(world),
};
