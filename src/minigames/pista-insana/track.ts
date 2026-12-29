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

/**
 * Obstáculo da pista. Como ele segue daqui em diante está todo em números, que
 * viajam no estado: é o que permite à tela prever o próximo instante.
 */
export interface Mover {
  kind: MoverKind;
  body: Obstacle;
  /** Velocidade de agora e a que ele busca: rad/s na hélice, unidades/s no pistão. */
  v: number;
  to: number;
  /** Segundos até a próxima virada (hélice) ou o fim da pausa (pistão). */
  wait: number;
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

/** Quanto cada obstáculo empurra além do próprio movimento. */
const KICK: Record<MoverKind, number> = { poste: 7, helice: 1, pistao: 2 };
const PISTON_HALF = 1.15;
const PISTON_ENDS = [1, H - 1] as const;

/** Um obstáculo pronto, parado, com as pontas onde foram pedidas. */
export function makeMover(kind: MoverKind, id: string, ends: Pick<Obstacle, 'ax' | 'ay' | 'bx' | 'by'>, r: number): Mover {
  const { ax, ay, bx, by } = ends;
  const body = { id, ax, ay, bx, by, r, vx: 0, vy: 0, spin: 0, px: (ax + bx) / 2, py: (ay + by) / 2, kick: KICK[kind] };
  return { kind, body, v: 0, to: 0, wait: 0 };
}

const place = (track: Track, kind: MoverKind, ends: Pick<Obstacle, 'ax' | 'ay' | 'bx' | 'by'>, r: number): Mover => {
  const mover = makeMover(kind, `${kind}${track.movers.length}`, ends, r);
  track.movers.push(mover);
  return mover;
};

/** Poste elástico: parado, mas devolve com força. */
function post(track: Track, x: number, y: number, r = 0.6): void {
  place(track, 'poste', { ax: x, ay: y, bx: x, by: y }, r);
}

/** Barra que gira e, de repente, troca de sentido. */
function spinner(track: Track, x: number, y: number, half: number, rng: Rng): void {
  const angle = rng.range(0, Math.PI);
  const [dx, dy] = [Math.cos(angle) * half, Math.sin(angle) * half];
  const mover = place(track, 'helice', { ax: x - dx, ay: y - dy, bx: x + dx, by: y + dy }, 0.38);
  mover.to = mover.v = rng.sign() * rng.range(1.7, 2.7);
  mover.wait = rng.range(1.5, 4);
  mover.body.spin = mover.v;
}

/** Rolo que atravessa a pista de parede a parede, com pausas sorteadas nas pontas. */
function piston(track: Track, x: number, rng: Rng): void {
  const y = rng.range(...PISTON_ENDS);
  const mover = place(track, 'pistao', { ax: x - PISTON_HALF, ay: y, bx: x + PISTON_HALF, by: y }, 0.55);
  mover.to = rng.sign() * rng.range(5, 8);
}

const MOTION: Record<MoverKind, (mover: Mover, dt: number, rng: Rng) => void> = {
  poste: () => {},

  helice: (m, dt, rng) => {
    m.wait -= dt;
    if (m.wait <= 0) {
      m.wait = rng.range(1.5, 4);
      m.to = -Math.sign(m.to) * rng.range(1.7, 2.7);
    }
    m.v += (m.to - m.v) * Math.min(1, dt * 5);
    const { body } = m;
    const [sin, cos] = [Math.sin(m.v * dt), Math.cos(m.v * dt)];
    const [dx, dy] = [body.bx - body.px, body.by - body.py];
    const [nx, ny] = [dx * cos - dy * sin, dx * sin + dy * cos];
    Object.assign(body, { spin: m.v, ax: body.px - nx, ay: body.py - ny, bx: body.px + nx, by: body.py + ny });
  },

  pistao: (m, dt, rng) => {
    m.wait = Math.max(0, m.wait - dt);
    m.v = m.wait > 0 ? 0 : m.to;
    let y = m.body.py + m.v * dt;
    const [top, bottom] = PISTON_ENDS;
    if ((m.to > 0 && y >= bottom) || (m.to < 0 && y <= top)) {
      y = m.to > 0 ? bottom : top;
      m.to = -m.to;
      m.wait = rng.range(0.15, 0.9);
    }
    Object.assign(m.body, { vy: m.v, ay: y, by: y, py: y });
  },
};

/** Avança um obstáculo. As surpresas (sentido, pausa) saem do `rng`. */
export const stepMover = (mover: Mover, dt: number, rng: Rng): void => MOTION[mover.kind](mover, dt, rng);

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
