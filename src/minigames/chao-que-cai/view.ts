import { Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ArenaView, type ArenaKit, type ViewFrame } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import { setMaterial } from '../../client/render/materials.ts';
import { addCloud } from '../../client/render/scenery.ts';
import { Sculpture } from '../../client/render/sculpt.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import { paintTexture } from '../../client/render/textures.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import { tileMark, type ChaoLayout, type ChaoState, type TileMark } from './logic.ts';

const THICKNESS = 0.6;

interface TileMemory {
  mark: TileMark;
  /** Há quanto tempo está assim (relógio da tela). */
  age: number;
}

/** Azulejo português: quartos de círculo que formam desenhos novos conforme giram. */
const azulejo = () =>
  paintTexture(256, 256, (ctx, w) => {
    ctx.fillStyle = '#fdfaf2';
    ctx.fillRect(0, 0, w, w);
    const arc = (x: number, y: number, r: number, width: number, color: string): void => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    for (const [x, y] of [[0, 0], [w, w]] as const) {
      arc(x, y, w * 0.52, 26, '#1f5fc4');
      arc(x, y, w * 0.34, 10, '#6ea6ee');
      ctx.beginPath();
      ctx.arc(x, y, w * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = '#1f5fc4';
      ctx.fill();
    }
    ctx.fillStyle = '#ffb322';
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 9 : 26;
      ctx.lineTo(w / 2 + Math.cos((i * Math.PI) / 8) * r, w / 2 + Math.sin((i * Math.PI) / 8) * r);
    }
    ctx.fill();
  });

/** Azulejos flutuando sobre um mar de nuvens. */
export class ChaoView extends ArenaView<ChaoState, ChaoLayout> {
  readonly look: SkyLook = {
    sky: ['#1f8fd6', '#7fd0f2', '#3f9fe0'],
    sun: { color: '#fff0cf', power: 3, from: [-9, 20, 8] },
    ambient: { sky: '#e0f4ff', ground: '#a8d8ea', power: 0.95 },
  };
  private readonly blocks: InstancedMesh;
  private readonly tops: InstancedMesh;
  private readonly tiles: TileMemory[];
  private readonly clouds = new Group();
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly spot = new Vector3();
  private readonly scale = new Vector3();
  private readonly tint = new Color();

  constructor(kit: ArenaKit, layout: ChaoLayout) {
    super(kit, layout);
    const { cols, rows, size } = layout;
    const count = cols * rows;
    this.tiles = Array.from({ length: count }, () => ({ mark: '#', age: 9 }));

    const block = new RoundedBoxGeometry(size * 0.965, THICKNESS, size * 0.965, 3, 0.1).translate(0, -THICKNESS / 2, 0);
    this.blocks = new InstancedMesh(block, new MeshStandardMaterial({ color: '#f3ead6', roughness: 0.6 }), count);
    const face = new PlaneGeometry(size * 0.82, size * 0.82).rotateX(-Math.PI / 2).translate(0, 0.004, 0);
    this.tops = new InstancedMesh(face, new MeshStandardMaterial({ map: azulejo(), roughness: 0.28 }), count);
    for (const mesh of [this.blocks, this.tops]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.tint.set('#ffffff'));
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    this.blocks.castShadow = true;
    this.buildSky();
  }

  shot(): CameraShot {
    const { cols, rows, size } = this.layout;
    return { x: (cols * size) / 2, y: (rows * size) / 2, width: cols * size + 1, depth: rows * size + 0.6, headroom: 1.8, yaw: 0, pitch: 54 };
  }

  update(state: ChaoState, frame: ViewFrame): void {
    this.clouds.position.x = Math.sin(frame.clock * 0.05) * 6;
    this.tiles.forEach((tile, i) => {
      const mark = tileMark(state.tiles[i]);
      tile.age += frame.dt;
      if (mark !== tile.mark) {
        tile.mark = mark;
        tile.age = 0;
      }
      this.placeTile(tile, i, frame.clock);
    });
    for (const mesh of [this.blocks, this.tops]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private placeTile(tile: TileMemory, i: number, clock: number): void {
    const { cols, size } = this.layout;
    const x = ((i % cols) + 0.5) * size;
    const z = (Math.floor(i / cols) + 0.5) * size;
    let y = 0;
    let scale = 1;
    let shakeX = 0;
    let shakeZ = 0;
    const tilt = new Euler();
    this.tint.set('#ffffff');

    if (tile.mark === '#') {
      // Acabou de voltar: sobe encaixando no lugar.
      const t = Math.min(1, tile.age / 0.28);
      y = -((1 - t) ** 2) * 1.6;
      scale = 0.55 + 0.45 * t;
    } else if (tile.mark === 'x') {
      const t = Math.min(1, tile.age / 0.6);
      shakeX = Math.sin(clock * 74 + i) * 0.03 * (0.4 + t);
      shakeZ = Math.cos(clock * 67 + i * 2) * 0.03 * (0.4 + t);
      y = -0.05 - t * 0.12;
      this.tint.lerpColors(WARN, DANGER, t);
    } else {
      const t = tile.age;
      y = -0.17 - 11 * t * t;
      tilt.set(t * ((i % 5) - 2) * 0.9, 0, t * ((i % 7) - 3) * 0.7);
      scale = t > 1.1 ? 0 : 1;
      this.tint.copy(DANGER);
    }
    // Giros de 90° por posição: a mesma peça vira um mosaico.
    const quarter = ((i * 7 + Math.floor(i / cols) * 3) % 4) * (Math.PI / 2);
    this.turn.setFromEuler(tilt);
    this.scale.setScalar(scale);
    this.matrix.compose(this.spot.set(x + shakeX, y, z + shakeZ), this.turn, this.scale);
    this.blocks.setMatrixAt(i, this.matrix);
    this.blocks.setColorAt(i, this.tint);
    this.matrix.multiply(QUARTERS[Math.round(quarter / (Math.PI / 2))] as Matrix4);
    this.tops.setMatrixAt(i, this.matrix);
    this.tops.setColorAt(i, this.tint);
  }

  override onEvent(event: GameEvent): void {
    if (event.k === 'fx' && event.name === 'tile') {
      this.fx.shards(event.x, event.y, -0.3, ['#f3ead6', '#1f5fc4', '#f2385a'], 4);
      this.sound('tile', 0.6);
    }
    if (event.k === 'fall') this.fx.dust(event.x, event.y, 6, '#ffffff', 3);
  }

  private buildSky(): void {
    const { cols, rows, size } = this.layout;
    const [cx, cz] = [(cols * size) / 2, (rows * size) / 2];
    const s = new Sculpture();
    for (let i = 0; i < 24; i++) {
      const angle = i * 2.4;
      const reach = 6 + ((i * 6.7) % 34);
      addCloud(s, cx + Math.cos(angle) * reach, -15 - ((i * 3.1) % 9), cz + Math.sin(angle) * reach * 0.9 - 4, 1.5 + (i % 4) * 0.55, '#eef9ff', '#8fcdf0');
    }
    const mesh = new Mesh(s.build(), setMaterial);
    this.clouds.add(mesh);
    this.root.add(this.clouds);
  }
}

const WARN = new Color('#ffd9a0');
const DANGER = new Color('#ff5a5f');
const QUARTERS = [0, 1, 2, 3].map((q) => new Matrix4().makeRotationY((q * Math.PI) / 2));
