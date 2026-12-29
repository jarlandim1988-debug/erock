import {
  CylinderGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RingGeometry, SphereGeometry,
  TorusGeometry, Vector2, type BufferGeometry, type CanvasTexture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ArenaView, type ArenaKit, type ViewFrame } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import { setMaterial, toyMaterial } from '../../client/render/materials.ts';
import { addPalm, addUmbrella, causticsTexture, waterMaterial } from '../../client/render/scenery.ts';
import { Sculpture, mix, warp } from '../../client/render/sculpt.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import { SHAPE, type AreaLayout, type AreaShape, type AreaState } from './logic.ts';

const WATER = -1.5;

/** Boia gigante numa piscina: pizza, rosquinha, colchão ou cruz inflável. */
export class AreaView extends ArenaView<AreaState, AreaLayout> {
  readonly look: SkyLook = {
    sky: ['#2f9fe0', '#c6f0fb', '#2fbfd8'],
    sun: { color: '#fff3d6', power: 3.1, from: [-8, 20, 7] },
    ambient: { sky: '#e4f7ff', ground: '#6fd3e6', power: 0.95 },
  };
  private readonly floaty: Group;
  private readonly skin: MeshStandardMaterial;
  private readonly foam: Mesh;
  private readonly water: CanvasTexture;
  private readonly duck: Mesh;
  private readonly centerX: number;
  private readonly centerY: number;
  private readonly frameOn: { x: number; y: number; r: number };

  constructor(kit: ArenaKit, layout: AreaLayout) {
    super(kit, layout);
    this.centerX = layout.width / 2;
    this.centerY = layout.height / 2;
    this.frameOn = { x: this.centerX, y: this.centerY, r: 6 };

    this.water = causticsTexture('#22b4d2', '#a8f0fb', [9, 6.5]);
    const pool = this.mesh(new PlaneGeometry(42, 30).rotateX(-Math.PI / 2), waterMaterial(this.water), { cast: false });
    pool.position.set(this.centerX, WATER, this.centerY);

    // Cópia própria do vinil: a boia pisca em vermelho quando encolhe.
    this.skin = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32 });
    this.floaty = new Group();
    const body = new Mesh(buildFloaty(layout.shape), this.skin);
    body.castShadow = body.receiveShadow = true;
    this.floaty.add(body);
    this.root.add(this.floaty);

    this.foam = this.mesh(new RingGeometry(0.98, 1.07, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }), { cast: false, receive: false });

    this.duck = this.mesh(buildDuck(), toyMaterial);
    this.buildDeck();
  }

  shot(): CameraShot {
    // Acompanha a boia sem colar nela (senão não se percebe que ela anda) e
    // aproxima conforme ela encolhe.
    const { x, y, r } = this.frameOn;
    const width = Math.max(15, r * 2 + 7.5);
    return {
      x: this.centerX + (x - this.centerX) * 0.65,
      y: this.centerY + (y - this.centerY) * 0.65,
      width, depth: width * 0.62, headroom: 1.4, yaw: 0, pitch: 48,
    };
  }

  update(state: AreaState, frame: ViewFrame): void {
    this.water.offset.set(Math.sin(frame.clock * 0.22) * 0.03, frame.clock * 0.014);
    Object.assign(this.frameOn, { x: state.x, y: state.y, r: state.r });
    const bob = Math.sin(frame.clock * 1.6) * 0.03;
    // Escala só na horizontal: a boia encolhe sem afinar, e o tampo continua em 0.
    this.floaty.position.set(state.x, bob - 0.02, state.y);
    this.floaty.scale.set(state.r, 1, state.r);
    this.floaty.rotation.y = -state.angle;
    this.skin.emissive.set('#ff1f3a');
    this.skin.emissiveIntensity = state.shrinking ? 0.18 + Math.sin(frame.clock * 14) * 0.16 : 0;
    this.foam.position.set(state.x, WATER + 0.03, state.y);
    this.foam.scale.setScalar(state.r * (1.02 + Math.sin(frame.clock * 3) * 0.02));

    const angle = frame.clock * 0.12;
    this.duck.position.set(this.centerX + Math.cos(angle) * 14, WATER - 0.35 + Math.sin(frame.clock * 1.3) * 0.1, this.centerY - 11.6 + Math.sin(angle) * 0.8);
    this.duck.rotation.set(Math.sin(frame.clock * 1.1) * 0.05, -angle + 2.4, Math.sin(frame.clock * 1.4) * 0.05);
  }

  override onEvent(event: GameEvent): void {
    if (event.k !== 'fall') return;
    this.fx.splash(event.x, event.y, WATER + 0.1);
    this.sound('splash', 0.9);
  }

  private buildDeck(): void {
    const { width, height } = this.layout;
    const [cx, cz] = [width / 2, height / 2];
    const s = new Sculpture();
    const stone = (p: { x: number; z: number }): string => ((Math.floor(p.x / 2.2) + Math.floor(p.z / 2.2)) % 2 ? '#f1dcb4' : '#f8e8c8');
    const slab = (x: number, z: number, w: number, d: number): void => {
      s.add(new RoundedBoxGeometry(w, 1.4, d, 3, 0.25), stone, { at: [x, WATER + 0.4, z] });
    };
    slab(cx, cz - 22, 88, 14);
    slab(cx, cz + 22, 88, 14);
    slab(cx - 28, cz, 14, 32);
    slab(cx + 28, cz, 14, 32);
    // Bordinha azul em toda a volta.
    for (const z of [-14.9, 14.9]) s.add(new RoundedBoxGeometry(42.4, 0.3, 0.7, 2, 0.12), '#2b7de9', { at: [cx, WATER + 1.14, cz + z] });
    for (const x of [-20.9, 20.9]) s.add(new RoundedBoxGeometry(0.7, 0.3, 30, 2, 0.12), '#2b7de9', { at: [cx + x, WATER + 1.14, cz] });
    const colors = ['#f2385a', '#ffc71f', '#2b7de9', '#ff7a1a'];
    for (let i = 0; i < 7; i++) {
      const x = cx - 24 + i * 8;
      addUmbrella(s, x, -0.4, cz - 18.5, colors[i % 4] as string, i % 2 ? 0.1 : -0.1);
      // Espreguiçadeira.
      s.add(new RoundedBoxGeometry(1.1, 0.2, 2.4, 2, 0.08), '#fffaf0', { at: [x + 2.4, 0.05, cz - 18] });
      s.add(new RoundedBoxGeometry(1.1, 0.2, 1.3, 2, 0.08), '#fffaf0', { at: [x + 2.4, 0.5, cz - 19.6], turn: [-0.9, 0, 0] });
    }
    addPalm(s, cx - 24, -0.4, cz - 20, 6, 1.6, 0.4);
    addPalm(s, cx + 24, -0.4, cz - 21, 6.6, 1.4, 2.7);
    addPalm(s, cx + 3, -0.4, cz - 24, 6.4, 1.2, 1.4);
    // Escadinha.
    for (const x of [-0.6, 0.6]) s.add(new TorusGeometry(0.75, 0.09, 8, 16, Math.PI), '#dfe8ef', { at: [cx + 9 + x, -0.1, cz - 14.8], turn: [0, Math.PI / 2, 0] });
    this.mesh(s.build(), setMaterial);
  }
}

// ------------------------------------------------------------------- boias

/** Todas têm raio 1 e o tampo em y = 0; as proporções vêm da lógica (SHAPE). */
function buildFloaty(shape: AreaShape): BufferGeometry {
  switch (shape) {
    case 'disco':
      return pizza();
    case 'rosca':
      return donut();
    case 'quadrado':
      return mattress();
    case 'cruz':
      return cross();
  }
}

const lathe = (points: readonly (readonly [number, number])[], segments = 48): BufferGeometry =>
  new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), segments);

function pizza(): BufferGeometry {
  const s = new Sculpture();
  s.add(lathe([[0, -0.62], [0.9, -0.62], [0.985, -0.5], [1, -0.28], [0.985, -0.04], [0.94, 0.03], [0.89, 0.0], [0.88, -0.05], [0, -0.05]]), (p) => {
    const r = Math.hypot(p.x, p.z);
    if (r < 0.885) return '#ffcf4a';
    return mix('#c9822e', '#efb763', p.y * 1.6 + 1);
  });
  // Molho aparecendo e queijo derretido em manchas.
  s.add(new CylinderGeometry(0.885, 0.885, 0.03, 48), '#e2492d', { at: [0, -0.035, 0] });
  s.add(warp(new CylinderGeometry(0.85, 0.85, 0.03, 60, 1), (p) => {
    const wave = 1 + Math.sin(Math.atan2(p.x, p.z) * 9) * 0.022;
    p.x *= wave;
    p.z *= wave;
  }), '#ffd45c', { at: [0, -0.016, 0] });
  const slices = [[0, 0], [0.45, 0.12], [0.2, 0.5], [-0.32, 0.42], [-0.55, -0.02], [-0.28, -0.45], [0.18, -0.52], [0.58, -0.36], [0.62, 0.45], [-0.66, 0.36], [-0.06, 0.74]] as const;
  for (const [x, z] of slices) {
    s.add(new CylinderGeometry(0.115, 0.115, 0.02, 20), '#cf3a2b', { at: [x, 0.0, z] });
    s.add(new CylinderGeometry(0.09, 0.09, 0.006, 18), '#e85a45', { at: [x, 0.012, z] });
  }
  for (const [x, z] of [[0.3, 0.26], [-0.14, 0.2], [-0.1, -0.24], [0.34, -0.2], [-0.48, 0.66], [0.02, -0.78], [0.74, 0.06], [-0.74, -0.34]] as const) {
    s.add(new TorusGeometry(0.035, 0.014, 6, 12).rotateX(Math.PI / 2), '#3a2f45', { at: [x, 0.008, z] });
    s.add(new SphereGeometry(0.05, 8, 5), '#3f9a3c', { at: [x + 0.1, 0.004, z + 0.07], scale: [1.4, 0.12, 0.7], turn: [0, x * 9, 0] });
  }
  return s.build();
}

function donut(): BufferGeometry {
  const inner = SHAPE.ringHole;
  const s = new Sculpture();
  s.add(lathe([[inner + 0.06, -0.62], [0.92, -0.62], [0.985, -0.48], [1, -0.28], [0.98, -0.08], [0.92, 0], [inner + 0.07, 0], [inner + 0.015, -0.08], [inner, -0.3], [inner + 0.015, -0.5], [inner + 0.06, -0.62]], 56), (p) => mix('#c98436', '#f0bd72', p.y + 1));
  // Cobertura escorrida.
  // De fora para dentro: é a ordem dos pontos que vira a face para cima.
  const icing = warp(lathe([[1.005, -0.18], [0.965, -0.02], [0.9, 0.012], [inner + 0.09, 0.012], [inner + 0.05, -0.01], [inner + 0.005, -0.13]], 96), (p) => {
    const r = Math.hypot(p.x, p.z);
    if (r > 0.95) p.y -= Math.max(0, Math.sin(Math.atan2(p.x, p.z) * 11)) * 0.16;
  });
  s.add(icing, '#ff7fb6');
  const colors = ['#fffaf0', '#ffc71f', '#17c3cf', '#8fce2e', '#a04de0'];
  for (let i = 0; i < 54; i++) {
    const angle = i * 2.39996;
    const r = inner + 0.12 + ((i * 0.377) % 1) * (0.78 - inner);
    s.add(new RoundedBoxGeometry(0.085, 0.022, 0.026, 1, 0.01), colors[i % 5] as string, { at: [Math.cos(angle) * r, 0.014, Math.sin(angle) * r], turn: [0, i * 1.3, 0] });
  }
  return s.build();
}

function mattress(): BufferGeometry {
  const side = SHAPE.squareSide * 2;
  const s = new Sculpture();
  const strips = 8;
  const w = side / strips;
  for (let i = 0; i < strips; i++) {
    s.add(new RoundedBoxGeometry(w * 1.02, 0.6, side, 4, w * 0.24), i % 2 ? '#fffaf0' : '#2b7de9', { at: [-side / 2 + (i + 0.5) * w, -0.3, 0] });
  }
  return s.build();
}

function cross(): BufferGeometry {
  const arm = SHAPE.crossArm * 2;
  const s = new Sculpture();
  s.add(new RoundedBoxGeometry(2, 0.6, arm, 4, 0.07), (p) => (Math.floor((p.x + 1) * 5) % 2 ? '#ffc71f' : '#ff7a1a'), { at: [0, -0.3, 0] });
  s.add(new RoundedBoxGeometry(arm, 0.6, 2, 4, 0.07), (p) => (Math.floor((p.z + 1) * 5) % 2 ? '#ffc71f' : '#ff7a1a'), { at: [0, -0.301, 0] });
  s.add(new CylinderGeometry(arm * 0.42, arm * 0.42, 0.02, 28), '#fffaf0', { at: [0, 0.004, 0] });
  return s.build();
}

function buildDuck(): BufferGeometry {
  const s = new Sculpture();
  s.add(new SphereGeometry(1, 22, 16), '#ffd23a', { at: [0, 1.1, 0], scale: [1.7, 1.25, 2.2] });
  s.add(new SphereGeometry(1, 20, 14), '#ffd23a', { at: [0, 2.9, 1.3], scale: [1.12, 1.1, 1.12] });
  s.add(new SphereGeometry(0.5, 14, 10), '#ff8a1f', { at: [0, 2.75, 2.42], scale: [1.1, 0.45, 1] });
  s.addPair(new SphereGeometry(0.16, 10, 8), '#2f0f38', { at: [0.5, 3.25, 2.18] });
  s.addPair(new SphereGeometry(0.7, 14, 10), '#f7c220', { at: [1.5, 1.35, -0.2], scale: [0.35, 0.8, 1.5] });
  s.add(new SphereGeometry(0.5, 12, 9), '#ffd23a', { at: [0, 1.8, -2.1], scale: [0.9, 0.7, 1], turn: [0.6, 0, 0] });
  return s.build();
}
