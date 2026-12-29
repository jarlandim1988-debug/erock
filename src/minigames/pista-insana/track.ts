import type { Rng } from '../../core/lib/rng.ts';
import type { Obstacle } from '../../core/sim/types.ts';

/**
 * Montagem da pista: cada trecho é uma função que coloca coisas na pista.
 * Para inventar um trecho novo, escreva a função e registre em SEGMENTS.
 */

export const TRACK_HEIGHT = 11;
export const SEGMENT_LENGTH = 12.5;
const START_LENGTH = 6;
const FINISH_LENGTH = 6;
const SEGMENT_COUNT = 6;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PatchKind = 'sabao' | 'turbo' | 'esteira';

/** Pedaço de piso especial. `vx` é a velocidade do chão. */
export interface Patch extends Rect {
  kind: PatchKind;
  vx: number;
}

export type MoverKind = 'poste' | 'helice' | 'pistao';

/** Obstáculo que sabe se mexer. `step` atualiza a posição e a velocidade dele. */
export interface Mover {
  kind: MoverKind;
  body: Obstacle;
  step: (dt: number) => void;
}

/** Balsa: chão que sobe e desce sobre um vão. */
export interface Raft extends Rect {
  id: number;
  vy: number;
  step: (dt: number) => void;
}

export interface Track {
  width: number;
  height: number;
  finishX: number;
  segments: { x: number; w: number; kind: string }[];
  holes: Rect[];
  patches: Patch[];
  movers: Mover[];
  rafts: Raft[];
}

type SegmentBuilder = (track: Track, x0: number, rng: Rng) => void;

const H = TRACK_HEIGHT;

const still = (id: string, x: number, y: number, r: number, kick: number): Obstacle => ({
  id, ax: x, ay: y, bx: x, by: y, r, vx: 0, vy: 0, spin: 0, px: x, py: y, kick,
});

/** Poste elástico: parado, mas devolve com força. */
function post(track: Track, x: number, y: number, r = 0.6): void {
  track.movers.push({ kind: 'poste', body: still(`poste${track.movers.length}`, x, y, r, 7), step: () => {} });
}

/** Barra que gira e, de repente, troca de sentido. */
function spinner(track: Track, x: number, y: number, half: number, rng: Rng): void {
  const body = still(`helice${track.movers.length}`, x, y, 0.38, 1);
  let angle = rng.range(0, Math.PI);
  let target = rng.sign() * rng.range(1.7, 2.7);
  let flipIn = rng.range(1.5, 4);
  body.spin = target;
  const place = (): void => {
    const dx = Math.cos(angle) * half;
    const dy = Math.sin(angle) * half;
    Object.assign(body, { ax: x - dx, ay: y - dy, bx: x + dx, by: y + dy });
  };
  place();
  track.movers.push({
    kind: 'helice',
    body,
    step: (dt) => {
      flipIn -= dt;
      if (flipIn <= 0) {
        flipIn = rng.range(1.5, 4);
        target = -Math.sign(target) * rng.range(1.7, 2.7);
      }
      body.spin += (target - body.spin) * Math.min(1, dt * 5);
      angle += body.spin * dt;
      place();
    },
  });
}

/** Rolo que atravessa a pista de parede a parede, com pausas sorteadas nas pontas. */
function piston(track: Track, x: number, rng: Rng): void {
  const half = 1.15;
  const [top, bottom] = [1, H - 1];
  let y = rng.range(top, bottom);
  let dir: number = rng.sign();
  let rest = 0;
  const speed = rng.range(5, 8);
  const body = still(`pistao${track.movers.length}`, x, y, 0.55, 2);
  const place = (): void => {
    Object.assign(body, { ax: x - half, ay: y, bx: x + half, by: y, py: y });
  };
  place();
  track.movers.push({
    kind: 'pistao',
    body,
    step: (dt) => {
      rest -= dt;
      body.vy = rest > 0 ? 0 : dir * speed;
      y += body.vy * dt;
      if ((dir > 0 && y >= bottom) || (dir < 0 && y <= top)) {
        y = dir > 0 ? bottom : top;
        dir = -dir;
        rest = rng.range(0.15, 0.9);
      }
      place();
    },
  });
}

/** Balsa que sobe e desce em vaivém. */
function raft(track: Track, x: number, w: number, rng: Rng): void {
  const h = 3.6;
  const mid = (H - h) / 2;
  const reach = rng.range(2.4, 3.3);
  const pace = rng.sign() * rng.range(0.9, 1.5);
  let phase = rng.range(0, Math.PI * 2);
  const self: Raft = {
    id: track.rafts.length + 1,
    x,
    y: mid + Math.sin(phase) * reach,
    w,
    h,
    vy: 0,
    step: (dt) => {
      phase += pace * dt;
      const next = mid + Math.sin(phase) * reach;
      self.vy = (next - self.y) / dt;
      self.y = next;
    },
  };
  track.rafts.push(self);
}

/** Cada trecho deixa ~1.5 de chão limpo no começo: é ali que quem caiu renasce. */
export const SEGMENTS: Record<string, SegmentBuilder> = {
  /** Sabão na pista inteira com postes elásticos espalhados. */
  sabao: (track, x0, rng) => {
    track.patches.push({ kind: 'sabao', x: x0 + 1.6, y: 0, w: 10, h: H, vx: 0 });
    const lanes = rng.shuffle([1.8, 3.8, 5.5, 7.2, 9.2]);
    lanes.slice(0, 4).forEach((y, i) => post(track, x0 + 3 + i * 2.4, y + rng.range(-0.5, 0.5)));
  },

  helices: (track, x0, rng) => {
    const up = rng.chance(0.5);
    spinner(track, x0 + 4, H * (up ? 0.3 : 0.7), 2.5, rng);
    spinner(track, x0 + 9, H * (up ? 0.7 : 0.3), 2.5, rng);
  },

  /** Dois vãos que a investida atravessa; quem preferir, usa a ponte estreita. */
  buracos: (track, x0, rng) => {
    for (const x of [x0 + 2.8, x0 + 8]) {
      const bridge = rng.range(1, H - 3);
      track.holes.push({ x, y: 0, w: 2.2, h: bridge }, { x, y: bridge + 2, w: 2.2, h: H - bridge - 2 });
    }
  },

  pistoes: (track, x0, rng) => {
    for (const x of [x0 + 3.2, x0 + 6.6, x0 + 10]) piston(track, x, rng);
  },

  /** Três faixas: algumas empurram para a frente, outras para trás. */
  esteiras: (track, x0, rng) => {
    const speeds = rng.shuffle([5, -3.6, -3.6]);
    speeds.forEach((vx, i) => {
      track.patches.push({ kind: 'esteira', x: x0 + 1.6, y: (H / 3) * i, w: 9.6, h: H / 3, vx });
    });
    post(track, x0 + 4.5, H / 3 + rng.range(-0.8, 0.8));
    post(track, x0 + 8, (H * 2) / 3 + rng.range(-0.8, 0.8));
  },

  balsas: (track, x0, rng) => {
    track.holes.push({ x: x0 + 1.9, y: 0, w: 8.8, h: H });
    for (const x of [x0 + 2.05, x0 + 5, x0 + 7.95]) raft(track, x, 2.6, rng);
  },

  /** Impulso forte... direto para uma fileira de postes. */
  turbo: (track, x0, rng) => {
    for (const y of rng.shuffle([0.8, 4.2, 7.6]).slice(0, 2)) {
      track.patches.push({ kind: 'turbo', x: x0 + 1.8, y, w: 3, h: 2.6, vx: 9 });
    }
    const gap = rng.int(0, 3);
    [1.6, 4.2, 6.8, 9.4].forEach((y, i) => {
      if (i !== gap) post(track, x0 + 8.8, y, 0.7);
    });
  },
};

export function buildTrack(rng: Rng): Track {
  const kinds = rng.shuffle(Object.keys(SEGMENTS)).slice(0, SEGMENT_COUNT);
  const finishX = START_LENGTH + kinds.length * SEGMENT_LENGTH;
  const track: Track = {
    width: finishX + FINISH_LENGTH,
    height: H,
    finishX,
    segments: [{ x: 0, w: START_LENGTH, kind: 'largada' }],
    holes: [],
    patches: [],
    movers: [],
    rafts: [],
  };
  kinds.forEach((kind, i) => {
    const x0 = START_LENGTH + i * SEGMENT_LENGTH;
    track.segments.push({ x: x0, w: SEGMENT_LENGTH, kind });
    (SEGMENTS[kind] as SegmentBuilder)(track, x0, rng);
  });
  return track;
}

export const inside = (r: Rect, x: number, y: number): boolean =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
