import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry,
  type CanvasTexture, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ArenaView, type ArenaKit, type ViewFrame } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import { INK, SEAT_COLORS } from '../../client/render/palette.ts';
import { setMaterial, toyMaterial } from '../../client/render/materials.ts';
import { addCloud, addHill, addPalm, addUmbrella, causticsTexture, chevronTexture, waterMaterial } from '../../client/render/scenery.ts';
import { Sculpture, mix } from '../../client/render/sculpt.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import { DISPLAY_FONT, paintTexture } from '../../client/render/textures.ts';
import type { Vec } from '../../core/lib/math.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import type { PistaLayout, PistaState } from './logic.ts';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DECK = 0.7;
const SEA = -1.25;

/** Divide a pista em retângulos de chão, deixando de fora os buracos. */
export function floorCells(width: number, height: number, holes: readonly Rect[]): Rect[] {
  const cut = (limit: number, edges: number[]): number[] =>
    [...new Set([0, limit, ...edges.filter((e) => e > 0 && e < limit)])].sort((a, b) => a - b);
  const xs = cut(width, holes.flatMap((h) => [h.x, h.x + h.w]));
  const ys = cut(height, holes.flatMap((h) => [h.y, h.y + h.h]));
  const cells: Rect[] = [];
  for (let i = 1; i < xs.length; i++) {
    const [x0, x1] = [xs[i - 1] as number, xs[i] as number];
    let open: Rect | null = null;
    for (let j = 1; j < ys.length; j++) {
      const [y0, y1] = [ys[j - 1] as number, ys[j] as number];
      const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
      const solid = !holes.some((h) => mx > h.x && mx < h.x + h.w && my > h.y && my < h.y + h.h);
      if (!solid) open = null;
      else if (open) open.h = y1 - open.y;
      else cells.push((open = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }));
    }
  }
  return cells;
}

/** As ondas do calçadão, em pedrinhas pretas e brancas. */
const calcadao = (): CanvasTexture => {
  const texture = paintTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f7f1e6';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3b3340';
    const bands = 2;
    for (let b = 0; b < bands; b++) {
      const mid = ((b + 0.5) * h) / bands;
      const edge = (x: number, side: number): number => mid + side * 58 + Math.sin((x / w) * Math.PI * 4) * 52 * (side > 0 ? 1 : 0.55);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 8) ctx.lineTo(x, edge(x, -1));
      for (let x = w; x >= 0; x -= 8) ctx.lineTo(x, edge(x, 1));
      ctx.closePath();
      ctx.fill();
    }
    // Junta entre as pedras.
    for (let y = 0; y < h; y += 16) {
      for (let x = 0; x < w; x += 16) {
        const shade = ((x * 7 + y * 13) % 5) / 5;
        ctx.fillStyle = shade > 0.5 ? `rgba(255,255,255,${(shade - 0.5) * 0.18})` : `rgba(0,0,0,${(0.5 - shade) * 0.14})`;
        ctx.fillRect(x + 1, y + 1, 14, 14);
      }
    }
  }, [1, 1]);
  return texture;
};

/** Tampo com UV em coordenadas do mundo: o desenho continua de um pedaço para o outro. */
function deckTop(cells: readonly Rect[], tile: number): BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const normal: number[] = [];
  for (const { x, y, w, h } of cells) {
    for (const [px, pz] of [[x, y], [x, y + h], [x + w, y + h], [x, y], [x + w, y + h], [x + w, y]] as const) {
      position.push(px, 0, pz);
      uv.push(px / tile, pz / tile);
      normal.push(0, 1, 0);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return geometry;
}

/** Corrida no calçadão: mar de um lado, areia do outro, e nada fica no lugar. */
export class PistaView extends ArenaView<PistaState, PistaLayout> {
  readonly look: SkyLook = {
    sky: ['#2f9fe0', '#ffe9b8', '#18a7c4'],
    sun: { color: '#fff0c4', power: 3.2, from: [4, 18, 12] },
    ambient: { sky: '#dff3ff', ground: '#e6c68e', power: 0.85 },
  };
  private readonly movers = new Map<string, { mesh: Group; lastY: number }>();
  private readonly rafts = new Map<number, Mesh>();
  private readonly moving: { map: CanvasTexture; speed: number }[] = [];
  private readonly raftGeometry: BufferGeometry;
  private readonly sea: CanvasTexture;

  constructor(kit: ArenaKit, layout: PistaLayout) {
    super(kit, layout);
    this.sea = causticsTexture('#16a0c0', '#7fe0ef', [46, 46]);
    this.buildDeck();
    this.buildBeach();
    this.buildGates();
    this.raftGeometry = jangada();
  }

  shot(focus: Vec | null): CameraShot {
    const { width, height } = this.layout;
    const x = Math.min(width - 7, Math.max(5, focus?.x ?? 0) + 4.6);
    // PI/2: a pista corre para dentro da tela, como quem olha por cima do ombro.
    return { x: x + 0.8, y: height / 2, width: height + 1.6, depth: 18.5, headroom: 1.5, yaw: Math.PI / 2, pitch: 35 };
  }

  update(state: PistaState, frame: ViewFrame): void {
    this.sea.offset.set(frame.clock * 0.012, Math.sin(frame.clock * 0.4) * 0.02);
    for (const { map, speed } of this.moving) map.offset.x = -((frame.clock * speed) % 1);

    for (const m of state.movers) {
      let entry = this.movers.get(m.id);
      if (!entry) {
        entry = { mesh: makeMover(m), lastY: m.ay };
        this.movers.set(m.id, entry);
        this.root.add(entry.mesh);
      }
      const { mesh } = entry;
      mesh.position.set((m.ax + m.bx) / 2, 0, (m.ay + m.by) / 2);
      if (m.kind === 'helice') mesh.rotation.y = -Math.atan2(m.by - m.ay, m.bx - m.ax);
      if (m.kind === 'pistao') {
        (mesh.children[0] as Mesh).rotation.x += (m.ay - entry.lastY) / m.r;
        entry.lastY = m.ay;
      }
    }
    for (const r of state.rafts) {
      let mesh = this.rafts.get(r.id);
      if (!mesh) {
        mesh = this.mesh(this.raftGeometry, toyMaterial);
        this.rafts.set(r.id, mesh);
      }
      mesh.position.set(r.x + r.w / 2, Math.sin(frame.clock * 2 + r.id) * 0.03 - 0.03, r.y + r.h / 2);
    }
  }

  override onEvent(event: GameEvent): void {
    if (event.k === 'fall') {
      this.fx.splash(event.x, event.y, SEA);
      this.sound('splash', 0.6);
    }
    if (event.k === 'finish') {
      const { finishX, height } = this.layout;
      this.fx.confetti(finishX + 1, height * 0.25, 2.5, 34);
      this.fx.confetti(finishX + 1, height * 0.75, 2.5, 34);
    }
  }

  // ----------------------------------------------------------------- cenário

  private buildDeck(): void {
    const { width, height, holes, patches, segments } = this.layout;
    const cells = floorCells(width, height, holes);
    this.mesh(deckTop(cells, 5.5), new MeshStandardMaterial({ map: calcadao(), roughness: 0.75 }), { cast: false });
    const body = new Sculpture();
    for (const c of cells) {
      body.add(new BoxGeometry(c.w, DECK, c.h), '#d9c39a', { at: [c.x + c.w / 2, -DECK / 2 - 0.004, c.y + c.h / 2] });
    }
    // Guia nas laterais: lê-se de longe onde a pista acaba.
    for (const z of [-0.18, height + 0.18]) {
      const length = 3.1;
      for (let i = 0; i * length < width; i++) {
        body.add(new RoundedBoxGeometry(length - 0.08, 0.5, 0.36, 2, 0.1), i % 2 ? '#f2385a' : '#fffaf0', { at: [(i + 0.5) * length, 0.12, z] });
      }
    }
    // Linha de luzes no começo de cada trecho: é onde quem cair renasce.
    for (const s of segments.slice(1)) body.add(new BoxGeometry(0.16, 0.02, height - 0.6), '#ffc71f', { at: [s.x + 0.1, 0.012, height / 2] });
    this.mesh(body.build(), setMaterial);

    for (const p of patches) {
      const geometry = new PlaneGeometry(p.w, p.h).rotateX(-Math.PI / 2);
      let material: MeshStandardMaterial;
      if (p.kind === 'sabao') {
        material = new MeshStandardMaterial({ color: '#a9e6ff', transparent: true, opacity: 0.62, roughness: 0.02, depthWrite: false });
      } else if (p.kind === 'turbo') {
        const map = chevronTexture('#ff7a1a', '#ffe14d', [p.w / 1.3, p.h / 1.3]);
        material = new MeshStandardMaterial({ map, emissive: '#ff7a1a', emissiveIntensity: 0.35, roughness: 0.4 });
        this.moving.push({ map, speed: 2.4 });
      } else {
        const map = chevronTexture('#4a4355', p.vx > 0 ? '#8fce2e' : '#ff8ccb', [(p.w / 1.6) * Math.sign(p.vx), p.h / 1.6]);
        material = new MeshStandardMaterial({ map, roughness: 0.8 });
        this.moving.push({ map, speed: Math.abs(p.vx) / 1.6 });
      }
      const mesh = this.mesh(geometry, material, { cast: false });
      mesh.position.set(p.x + p.w / 2, 0.02, p.y + p.h / 2);
      if (p.kind === 'sabao') this.addFoam(p);
    }
  }

  private addFoam(p: Rect): void {
    const s = new Sculpture();
    for (let i = 0; i < 26; i++) {
      const x = p.x + ((i * 3.71) % p.w);
      const y = p.y + 0.3 + ((i * 5.13) % (p.h - 0.6));
      s.add(new SphereGeometry(0.1 + (i % 4) * 0.05, 10, 7), '#ffffff', { at: [x, 0.02, y], scale: [1, 0.55, 1] });
    }
    this.mesh(s.build(), toyMaterial, { cast: false });
  }

  private buildBeach(): void {
    const { width, height } = this.layout;
    const sea = this.mesh(new PlaneGeometry(420, 420).rotateX(-Math.PI / 2), waterMaterial(this.sea), { cast: false, receive: false });
    sea.position.set(width / 2, SEA, 0);

    const s = new Sculpture();
    s.add(new RoundedBoxGeometry(width + 160, 2, 60, 3, 0.9), (p) => (p.z < -27.5 ? '#e2bf7f' : '#f7dda6'), { at: [width / 2 + 20, -1.75, height + 33.4] });
    const colors = ['#f2385a', '#2b7de9', '#ff7a1a', '#25b562', '#a04de0'];
    for (let i = 0; i * 7.5 < width + 24; i++) {
      const x = i * 7.5 + ((i * 3.3) % 3);
      const z = height + 6 + ((i * 4.7) % 5);
      addUmbrella(s, x, -0.78, z, colors[i % colors.length] as string, i % 2 ? 0.14 : -0.14);
      s.add(new RoundedBoxGeometry(2, 0.07, 0.95, 2, 0.03), colors[(i + 2) % colors.length] as string, { at: [x + 1.7, -0.73, z + 0.9], turn: [0, i, 0] });
      if (i % 2) addPalm(s, x + 3, -0.8, height + 13 + (i % 3) * 3, 5.4 + (i % 3), 1.2, 2.2 + i);
    }
    // Barquinhos do lado do mar.
    for (let i = 0; i < 6; i++) {
      const [x, z] = [8 + i * 17, -13 - ((i * 7) % 15)];
      s.add(new RoundedBoxGeometry(3, 0.7, 1.3, 3, 0.3), colors[i % colors.length] as string, { at: [x, SEA + 0.25, z], turn: [0, i * 0.7, 0] });
      s.add(new CylinderGeometry(0.02, 1.15, 3, 3), '#fffaf0', { at: [x, SEA + 2.2, z], turn: [0, i * 0.7, 0], scale: [1, 1, 0.12] });
    }
    this.mesh(s.build(), setMaterial);

    const far = new Sculpture();
    addHill(far, width + 78, SEA - 1, -34, 17, 40, '#4c9c84', '#cfe9e0');
    addHill(far, width + 90, SEA - 1, -4, 24, 24, '#5caa8d', '#d6ecdf');
    addHill(far, width + 84, SEA - 1, 40, 26, 32, '#4c9c84', '#cfe9e0');
    for (let i = 0; i < 9; i++) addCloud(far, width + 40 + (i % 3) * 26, 19 + (i % 4) * 5, -64 + i * 16, 3 + (i % 3));
    this.mesh(far.build(), setMaterial, { cast: false, receive: false });
  }

  private buildGates(): void {
    const { finishX, height } = this.layout;
    this.addGate(4.6, 'LARGADA', '#25b562');
    this.addGate(finishX, 'CHEGADA', '#f2385a');
    const checker = paintTexture(64, 64, (ctx, w) => {
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(0, 0, w, w);
      ctx.fillStyle = INK;
      ctx.fillRect(0, 0, w / 2, w / 2);
      ctx.fillRect(w / 2, w / 2, w / 2, w / 2);
    }, [1, height / 1.1]);
    const line = this.mesh(new PlaneGeometry(1.1, height).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: checker, roughness: 0.6 }), { cast: false });
    line.position.set(finishX + 0.3, 0.024, height / 2);
  }

  private addGate(x: number, text: string, color: string): void {
    const { height } = this.layout;
    const s = new Sculpture();
    for (const z of [-0.5, height + 0.5]) {
      for (let i = 0; i < 6; i++) s.add(new CylinderGeometry(0.42, 0.42, 0.82, 16), i % 2 ? '#fffaf0' : color, { at: [x, 0.4 + i * 0.82, z] });
      s.add(new SphereGeometry(0.55, 14, 10), '#ffc71f', { at: [x, 5.2, z] });
    }
    this.mesh(s.build(), toyMaterial);
    const banner = paintTexture(1024, 160, (ctx, w, h) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,.16)';
      for (let i = -1; i < 14; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 90, h);
        ctx.lineTo(i * 90 + 45, h);
        ctx.lineTo(i * 90 + 115, 0);
        ctx.lineTo(i * 90 + 70, 0);
        ctx.fill();
      }
      ctx.font = `118px ${DISPLAY_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 22;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK;
      ctx.strokeText(text, w / 2, h / 2 + 6);
      ctx.fillStyle = '#fffaf0';
      ctx.fillText(text, w / 2, h / 2 + 6);
    });
    const face = new MeshStandardMaterial({ map: banner, roughness: 0.6 });
    const side = new MeshStandardMaterial({ color, roughness: 0.6 });
    // Só a face voltada para quem corre leva o texto (senão ele aparece espelhado atrás).
    const faces: Material[] = [side, side, side, side, face, side];
    const board = new Mesh(new BoxGeometry(height + 0.6, 1.5, 0.22), faces);
    board.castShadow = true;
    board.position.set(x, 4.5, height / 2);
    board.rotation.y = -Math.PI / 2;
    this.root.add(board);
  }
}

// ------------------------------------------------------------------- peças

function makeMover(m: PistaState['movers'][number]): Group {
  const group = new Group();
  const s = new Sculpture();
  if (m.kind === 'poste') {
    // Bola de praia: seis gomos.
    const gores = ['#f2385a', '#fffaf0', '#2b7de9', '#fffaf0', '#ffc71f', '#fffaf0'];
    const r = m.r * 1.12;
    s.add(new SphereGeometry(r, 30, 18), (p) => (Math.abs(p.y) > r * 0.93 ? '#fffaf0' : (gores[Math.floor(((Math.atan2(p.x, p.z) + Math.PI) / (Math.PI * 2)) * 6) % 6] as string)), { at: [0, r * 0.94, 0] });
  } else if (m.kind === 'helice') {
    // Prancha de surfe girando num poste.
    const half = Math.hypot(m.bx - m.ax, m.by - m.ay) / 2 + m.r;
    s.add(new SphereGeometry(1, 32, 12), (p) => (Math.abs(p.z) < 0.16 ? '#fffaf0' : Math.abs(p.x) > 0.62 ? '#ffc71f' : '#17c3cf'), { at: [0, 0.72, 0], scale: [half, 0.17, m.r * 1.35] });
    s.add(new CylinderGeometry(0.22, 0.3, 0.9, 16), '#fffaf0', { at: [0, 0.4, 0] });
    s.add(new SphereGeometry(0.26, 14, 10), '#f2385a', { at: [0, 0.95, 0] });
  } else {
    // Barril rolando.
    const length = Math.abs(m.bx - m.ax) + m.r * 1.6;
    const barrel = new CylinderGeometry(m.r, m.r, length, 22, 8).rotateZ(Math.PI / 2);
    s.add(barrel, (p) => {
      const t = Math.abs(p.x) / (length / 2);
      if (t > 0.62 && t < 0.86) return '#5a4a5e';
      return Math.floor(((Math.atan2(p.y, p.z) + Math.PI) / (Math.PI * 2)) * 10) % 2 ? '#c8783a' : '#a85f28';
    });
  }
  const mesh = new Mesh(s.build(), toyMaterial);
  mesh.castShadow = mesh.receiveShadow = true;
  if (m.kind === 'pistao') mesh.position.y = m.r;
  group.add(mesh);
  return group;
}

/** Jangada de troncos, do tamanho exato do chão que a lógica usa (2.6 x 3.6). */
function jangada(): BufferGeometry {
  const s = new Sculpture();
  for (let i = 0; i < 6; i++) {
    s.add(new CylinderGeometry(0.22, 0.22, 3.7, 10).rotateX(Math.PI / 2), (p) => mix('#a4662f', '#e0a763', p.y * 2 + 0.6), { at: [-1.08 + i * 0.432, -0.2, 0] });
  }
  for (const z of [-1.25, 1.25]) s.add(new RoundedBoxGeometry(2.7, 0.1, 0.24, 2, 0.04), '#f7e3b5', { at: [0, 0.0, z] });
  for (const [x, z] of [[-1.2, -1.7], [1.2, 1.7]] as const) s.add(new SphereGeometry(0.17, 10, 8), SEAT_COLORS[0], { at: [x, 0.05, z] });
  return s.build();
}
