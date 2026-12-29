import { dashLandsSafely, leapDirection, steer, wobble, type Danger } from '../../core/bots/steering.ts';
import { round2, type Vec } from '../../core/lib/math.ts';
import { Minigame, type Arena, type BotMind, type Intent, type MinigameDef } from '../../core/minigame/minigame.ts';
import { TUNING } from '../../core/sim/tuning.ts';
import { SOLID, type Obstacle, type Surface } from '../../core/sim/types.ts';
import type { Player, World } from '../../core/sim/world.ts';
import { TRACK_HEIGHT, buildTrack, inside, makeMover, stepMover, type MoverKind, type Patch, type Rect, type Track } from './track.ts';

export interface PistaState {
  /** `v`, `to` e `wait` dizem como cada um segue (ver Mover). */
  movers: {
    id: string; kind: MoverKind; ax: number; ay: number; bx: number; by: number; r: number; v: number; to: number; wait: number;
  }[];
  rafts: { id: number; x: number; y: number; w: number; h: number; vy: number }[];
}

export interface PistaLayout {
  width: number;
  height: number;
  finishX: number;
  segments: { x: number; w: number; kind: string }[];
  holes: Rect[];
  patches: Patch[];
}

/** Depois da primeira chegada, os outros têm este tempo para completar. */
const GRACE_SECONDS = 9;

const PATCH_SURFACE: Record<Patch['kind'], Omit<Surface, 'vx' | 'vy'>> = {
  sabao: { grip: 0.13, speed: 1.12 },
  turbo: { grip: 0.7, speed: 1 },
  esteira: { grip: 1, speed: 1 },
};

/** Corrida curta numa pista sorteada a cada rodada. Cair atrasa, mas não elimina. */
class PistaInsana extends Minigame<PistaState, PistaLayout> {
  readonly arena: Arena;
  private readonly track: Track;
  private bodies: Obstacle[];
  private readonly finishOrder: string[] = [];
  private closesAt = Infinity;
  private readonly startRows: number[];

  constructor(world: World) {
    super(world);
    this.track = buildTrack(world.rng);
    this.arena = { width: this.track.width, height: this.track.height, walls: true };
    this.bodies = this.track.movers.map((m) => m.body);
    this.startRows = world.rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]);
  }

  spawn(index: number): Vec {
    const slot = this.startRows[index % 8] as number;
    return { x: slot < 4 ? 3.4 : 1.6, y: 1.9 + (slot % 4) * 2.4 };
  }

  surfaceAt(x: number, y: number): Surface | null {
    for (const raft of this.track.rafts) {
      if (inside(raft, x, y)) return { grip: 1, speed: 1, vx: 0, vy: raft.vy };
    }
    for (const hole of this.track.holes) if (inside(hole, x, y)) return null;
    for (const patch of this.track.patches) {
      if (inside(patch, x, y)) return { ...PATCH_SURFACE[patch.kind], vx: patch.vx, vy: 0 };
    }
    return SOLID;
  }

  override obstacles(): readonly Obstacle[] {
    return this.bodies;
  }

  update(dt: number): void {
    this.coast(dt);
    for (const p of this.world.active()) if (p.x >= this.track.finishX) this.arrive(p);
  }

  override coast(dt: number): void {
    for (const mover of this.track.movers) stepMover(mover, dt, this.world.rng);
    for (const raft of this.track.rafts) raft.step(dt);
  }

  override restore(state: PistaState, { holes, patches, segments }: PistaLayout): void {
    const movers = state.movers.map(({ id, kind, r, v, to, wait, ...ends }) => {
      const mover = Object.assign(makeMover(kind, id, ends, r), { v, to, wait });
      if (kind === 'helice') mover.body.spin = v;
      else mover.body.vy = v;
      return mover;
    });
    // Por um instante, a balsa segue reto na velocidade em que está.
    const rafts = state.rafts.map((r) => ({
      ...r,
      step(dt: number) {
        this.y += this.vy * dt;
      },
    }));
    Object.assign(this.track, { holes, patches, segments, movers, rafts });
    this.bodies = movers.map((m) => m.body);
  }

  /** Renasce no começo do trecho em que caiu. */
  override onFall(p: Player): void {
    const segment = this.track.segments.findLast((s) => s.x <= p.x) ?? this.track.segments[0];
    const x = (segment?.x ?? 0) + 0.8;
    const y = Math.min(TRACK_HEIGHT - 1.5, Math.max(1.5, p.y));
    Object.assign(p, { status: 'active', x, y, z: 2.4, vx: 0, vy: 0, vz: 0, stun: 0, dash: 0, lunging: false, guard: 1 });
    this.world.emit({ k: 'respawn', id: p.id, x, y });
  }

  override isOver(): boolean {
    return this.world.standing().length === 0 || this.world.time >= this.closesAt;
  }

  /** Ordem de chegada; depois, quem foi mais longe. */
  override ranking(): string[][] {
    const rest = this.world.players
      .filter((p) => !this.finishOrder.includes(p.id))
      .sort((a, b) => b.x - a.x)
      .map((p) => p.id);
    return [...this.finishOrder, ...rest].map((id) => [id]);
  }

  state(): PistaState {
    return {
      movers: this.track.movers.map(({ kind, body: b, v, to, wait }) => ({
        id: b.id, kind, ax: round2(b.ax), ay: round2(b.ay), bx: round2(b.bx), by: round2(b.by), r: b.r,
        v: round2(v), to: round2(to), wait: round2(wait),
      })),
      rafts: this.track.rafts.map((r) => ({ id: r.id, x: round2(r.x), y: round2(r.y), w: r.w, h: r.h, vy: round2(r.vy) })),
    };
  }

  layout(): PistaLayout {
    const { width, height, finishX, segments, holes, patches } = this.track;
    return { width, height, finishX, segments, holes, patches };
  }

  private arrive(p: Player): void {
    this.finishOrder.push(p.id);
    const place = this.finishOrder.length;
    p.status = 'done';
    // Estaciona depois da faixa, em fila, para ninguém tapar a chegada.
    Object.assign(p, {
      x: this.track.finishX + 1.8 + ((place - 1) % 3) * 1.4,
      y: 1.8 + (Math.floor((place - 1) / 3) + ((place - 1) % 3) * 0.33) * 2.6,
      z: 0, vx: 0, vy: 0, vz: 0,
    });
    this.world.emit({ k: 'finish', id: p.id, place });
    if (place === 1) {
      this.closesAt = this.world.time + GRACE_SECONDS;
      this.world.say('CHEGOU UM! CORRE!');
    }
  }

  // -------------------------------------------------------------------- bots

  think(me: Player, mind: BotMind): Intent {
    const { memory, rng } = mind;
    const now = this.world.time;

    // Preso há tempo demais? Investe para um lado qualquer e segue a vida.
    if (me.x > (memory.bestX ?? 0) + 0.8) {
      memory.bestX = me.x;
      memory.bestAt = now;
    } else if (me.x < (memory.bestX ?? 0) - 3) {
      memory.bestX = me.x;
      memory.bestAt = now;
    }
    if (now - (memory.bestAt ?? now) > 3) {
      memory.bestAt = now;
      return { x: 1, y: rng.range(-1, 1), dash: true };
    }

    const danger: Danger = (x, y) => {
      if (y < 0.7 || y > TRACK_HEIGHT - 0.7) return 0.6;
      if (!this.surfaceAt(x, y)) return 1;
      return this.nearObstacle(x, y) ? 0.9 : 0;
    };
    // Cada bot tem uma faixa preferida, que muda de vez em quando.
    if (now > (memory.laneUntil ?? 0)) {
      memory.lane = rng.range(1.5, TRACK_HEIGHT - 1.5);
      memory.laneUntil = now + rng.range(1.5, 3.5);
    }
    const want = { x: 1, y: Math.max(-0.5, Math.min(0.5, ((memory.lane ?? 5.5) - me.y) * 0.2)) };
    const dir = steer(me, want, danger);

    const blocked = !this.surfaceAt(me.x + 1.1, me.y) || dir.x < 0.2;
    if (blocked && me.cooldown === 0) {
      const leap = leapDirection(this, me, want);
      if (leap && leap.x > 0.3) return { ...leap, dash: true };
    }
    const clear = dir.x > 0.8 && dashLandsSafely(this, me, dir) && !this.nearObstacle(me.x + dir.x * 3, me.y + dir.y * 3);
    return { ...wobble(dir, mind, 0.4), dash: clear && rng.chance(mind.skill * 0.12) };
  }

  /** Algum obstáculo estará perto deste ponto daqui a um instante? */
  private nearObstacle(x: number, y: number): boolean {
    return this.bodies.some((o) => {
      const reach = o.r + TUNING.radius + 0.3;
      const shift = o.vy * 0.25;
      const abx = o.bx - o.ax;
      const aby = o.by - o.ay;
      const lengthSq = abx * abx + aby * aby;
      const t = lengthSq < 1e-6 ? 0 : Math.min(1, Math.max(0, ((x - o.ax) * abx + (y - o.ay - shift) * aby) / lengthSq));
      return Math.hypot(x - (o.ax + abx * t), y - (o.ay + shift + aby * t)) < reach;
    });
  }
}

export const pistaInsana: MinigameDef = {
  id: 'pista-insana',
  name: 'Pista Insana',
  rule: 'Chegue primeiro. A pista nunca é a mesma!',
  hint: 'Caiu? Volta no começo do trecho. Use a investida nos vãos.',
  seconds: 60,
  create: (world) => new PistaInsana(world),
};
