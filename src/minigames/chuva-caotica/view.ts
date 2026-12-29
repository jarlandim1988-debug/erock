import {
  CircleGeometry, Color, ConeGeometry, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, RingGeometry, SphereGeometry, Vector3, type BufferGeometry, type Sprite,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ArenaView, LABEL_HEIGHT, disposeTree, type ArenaKit, type ViewFrame } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import { setMaterial, toyMaterial } from '../../client/render/materials.ts';
import { addCloud, addPalm, chevronTexture, islandRock } from '../../client/render/scenery.ts';
import { Sculpture, mix, warp, wobbleNoise } from '../../client/render/sculpt.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import { textSprite } from '../../client/render/labels.ts';
import { paintTexture } from '../../client/render/textures.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import type { ChuvaLayout, ChuvaState, HazardKind } from './logic.ts';

interface FruitMesh {
  fruit: Mesh;
  mark: Group;
  /** Miolo da sombra (cresce) ou faixa da melancia (pisca). */
  fill: Mesh;
  kind: HazardKind;
}

const DANGER = '#ff2342';

/** Quintal flutuante debaixo de um temporal de fruta. */
export class ChuvaView extends ArenaView<ChuvaState, ChuvaLayout> {
  readonly look: SkyLook = {
    sky: ['#3f86cf', '#9fd2ee', '#6db3e2'],
    sun: { color: '#fff2d4', power: 3, from: [-7, 20, 8] },
    ambient: { sky: '#e2f1ff', ground: '#9ecb74', power: 0.9 },
  };
  private readonly fruits = new Map<number, FruitMesh>();
  private readonly puddles = new Map<number, Mesh>();
  private readonly hearts = new Map<string, { sprite: Sprite; lives: string }>();
  private readonly models: Record<HazardKind, BufferGeometry> = { coco: coconut(), jaca: jackfruit(), melancia: watermelon() };
  private readonly goo = gooBlob();
  private readonly gooMaterial = new MeshStandardMaterial({ color: '#f0b429', roughness: 0.12, transparent: true, opacity: 0.88 });
  private readonly storm = new Group();
  /** Cópia própria: escurece com a tempestade sem afetar o resto do cenário. */
  private readonly cloudSkin = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  private gloom = 0;

  constructor(kit: ArenaKit, layout: ChuvaLayout) {
    super(kit, layout);
    this.buildIsland();
  }

  shot(): CameraShot {
    const { width, height } = this.layout;
    return { x: width / 2, y: height / 2, width: width + 1.4, depth: height + 0.8, headroom: 2, yaw: 0, pitch: 54 };
  }

  override mood(): readonly [string, number] {
    return ['#6a6fb8', this.gloom];
  }

  update(state: ChuvaState, frame: ViewFrame): void {
    this.gloom = Math.min(0.75, frame.time / 48);
    this.cloudSkin.color.set('#ffffff').lerp(STORM, this.gloom);
    this.storm.position.y = -frame.time * 0.06;
    this.storm.position.x = Math.sin(frame.clock * 0.08) * 3;

    const alive = new Set(state.hazards.map((h) => h.id));
    for (const [id, f] of this.fruits) {
      if (alive.has(id)) continue;
      f.fruit.removeFromParent();
      f.mark.removeFromParent();
      // São centenas por rodada: sem isto, a memória de vídeo só cresceria.
      disposeTree(f.mark);
      this.fruits.delete(id);
    }
    for (const h of state.hazards) this.moveFruit(h, frame);

    const wet = new Set(state.goo.map((g) => g.id));
    for (const [id, mesh] of this.puddles) {
      if (wet.has(id)) continue;
      mesh.removeFromParent();
      this.puddles.delete(id);
    }
    for (const g of state.goo) {
      let mesh = this.puddles.get(g.id);
      if (!mesh) {
        mesh = this.mesh(this.goo, this.gooMaterial, { cast: false });
        mesh.rotation.y = g.id * 1.7;
        this.puddles.set(g.id, mesh);
      }
      mesh.position.set(g.x, 0.02, g.y);
      mesh.scale.set(g.r, 1, g.r);
    }
    this.showHearts(state, frame);
  }

  private moveFruit(h: ChuvaState['hazards'][number], frame: ViewFrame): void {
    let f = this.fruits.get(h.id);
    if (!f) {
      f = this.makeFruit(h);
      this.fruits.set(h.id, f);
    }
    if (h.kind === 'melancia') {
      const lane = f.fill.material as MeshBasicMaterial;
      lane.opacity = h.rolling ? 0 : 0.28 + 0.24 * Math.sin(frame.clock * 18);
      f.fruit.visible = h.rolling;
      f.fruit.position.set(h.x, h.r, h.y);
      if (h.rolling) {
        // Rola no eixo perpendicular ao caminho.
        const axis = AXIS.set(Math.sin(h.heading), 0, -Math.cos(h.heading));
        f.fruit.rotateOnWorldAxis(axis, -frame.dt * 8.5);
        if (Math.random() < frame.dt * 20) this.fx.dust(h.x, h.y, 1, '#b7dd8a', 1.5);
      }
      return;
    }
    f.fruit.visible = h.z < 12.9;
    f.fruit.position.set(h.x, h.z + h.r * 0.7, h.y);
    f.fruit.rotation.set(frame.clock * 4 + h.id, frame.clock * 2, 0);
    f.fill.scale.setScalar(Math.max(0.05, h.warn));
    const hurry = h.warn > 0.6 ? Math.sin(frame.clock * 30) * 0.2 : 0;
    (f.fill.material as MeshBasicMaterial).opacity = 0.32 + h.warn * 0.3 + hurry;
  }

  private makeFruit(h: ChuvaState['hazards'][number]): FruitMesh {
    const fruit = this.mesh(this.models[h.kind], toyMaterial);
    fruit.scale.setScalar(h.kind === 'melancia' ? h.r : h.r * 0.86);
    const mark = new Group();
    this.root.add(mark);
    const flat = (geometry: BufferGeometry, opacity: number, color = DANGER): Mesh => {
      const mesh = new Mesh(geometry, new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }));
      mesh.rotation.x = -Math.PI / 2;
      mark.add(mesh);
      return mesh;
    };
    if (h.kind === 'melancia') {
      const length = 28;
      const map = chevronTexture('rgba(255,35,66,.55)', '#ffffff', [length / 2, 1]);
      const lane = flat(new PlaneGeometry(length, h.r * 2), 0.4, '#ffffff');
      (lane.material as MeshBasicMaterial).map = map;
      mark.position.set(h.x + Math.cos(h.heading) * (length / 2 + 0.6), 0.05, h.y + Math.sin(h.heading) * (length / 2 + 0.6));
      mark.rotation.y = -h.heading;
      return { fruit, mark, fill: lane, kind: h.kind };
    }
    flat(new RingGeometry(h.r * 0.93, h.r * 1.04, 40), 0.95);
    const fill = flat(new CircleGeometry(h.r, 36), 0.35);
    mark.position.set(h.x, 0.05, h.y);
    return { fruit, mark, fill, kind: h.kind };
  }

  /** Corações acima de cada um: mostram quem está por um fio. */
  private showHearts(state: ChuvaState, frame: ViewFrame): void {
    for (const p of frame.players) {
      const lives = state.lives[p.id] ?? '0';
      let entry = this.hearts.get(p.id);
      if (entry && entry.lives !== lives) {
        entry.sprite.removeFromParent();
        entry.sprite.material.dispose();
        this.hearts.delete(p.id);
        entry = undefined;
      }
      if (!entry) {
        const sprite = heartsSprite(Number(lives));
        this.root.add(sprite);
        entry = { sprite, lives };
        this.hearts.set(p.id, entry);
      }
      entry.sprite.visible = p.status === 'active' && lives !== '0';
      entry.sprite.position.set(p.x, p.z + LABEL_HEIGHT, p.y);
    }
  }

  override onEvent(event: GameEvent): void {
    if (event.k !== 'fx') return;
    if (event.name === 'coco') {
      this.fx.shards(event.x, event.y, 0.3, ['#7a4a26', '#5c3518', '#fffaf0'], 9);
      this.fx.dust(event.x, event.y, 6, '#fffaf0', 3.4);
      this.sound('coco', 0.5);
    } else if (event.name === 'jaca') {
      this.fx.shards(event.x, event.y, 0.5, ['#f5c53d', '#e8a91c', '#8fae3a'], 18);
      this.fx.splash(event.x, event.y, 0.2, '#ffd75e');
      this.fx.ring(event.x, event.y, 3.7, '#ffe9a0', 0.45);
      this.fx.word('PLOFT!', event.x, event.y, 2, '#ffd23a', 1.2);
      this.sound('jaca', 0.8);
    }
  }

  override dispose(): void {
    super.dispose();
    for (const model of [...Object.values(this.models), this.goo]) model.dispose();
    this.gooMaterial.dispose();
  }

  // ----------------------------------------------------------------- cenário

  private buildIsland(): void {
    const { width, height } = this.layout;
    const [cx, cz] = [width / 2, height / 2];
    const lawn = paintTexture(512, 320, (ctx, w, h) => {
      const bands = 10;
      for (let i = 0; i < bands; i++) {
        ctx.fillStyle = i % 2 ? '#7cc651' : '#8ad35c';
        ctx.fillRect((i * w) / bands, 0, w / bands + 1, h);
      }
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(40,110,30,.16)' : 'rgba(230,255,190,.2)';
        ctx.fillRect((i * 97) % w, (i * 53) % h, 2, 5);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 5;
      ctx.strokeRect(9, 9, w - 18, h - 18);
    });
    const top = this.mesh(new PlaneGeometry(width, height).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: lawn, roughness: 0.95 }), { cast: false });
    top.position.set(cx, 0, cz);

    const s = new Sculpture();
    s.add(new RoundedBoxGeometry(width, 0.9, height, 3, 0.12), (p) => (p.y > 0.18 ? '#6db545' : '#a5713f'), { at: [cx, -0.456, cz] });
    // Pedra por baixo, como se o quintal tivesse sido arrancado do chão.
    const rock = islandRock();
    s.add(rock, (p) => mix('#6b4a30', '#a5713f', p.y + 1), { at: [cx, -0.8, cz], scale: [width * 0.47, 7, height * 0.47] });
    for (let i = 0; i < 44; i++) {
      const x = 0.7 + ((i * 7.31) % (width - 1.4));
      const z = 0.7 + ((i * 4.17) % (height - 1.4));
      s.add(new SphereGeometry(0.075, 7, 5), ['#fffaf0', '#ffc71f', '#ff8ccb'][i % 3] as string, { at: [x, 0.03, z], scale: [1, 0.5, 1] });
    }
    // Ilhotas com coqueiro em volta.
    for (const [x, y, z, r] of [[-6.5, -6.5, -4, 2.3], [width + 6, -6, -5, 2.6], [cx - 5, -8, -10, 2.8], [cx + 7, -9, -13, 2.4]] as const) {
      s.add(rock, (p) => mix('#6b4a30', '#a5713f', p.y + 1), { at: [x, y, z], scale: [r, r * 1.5, r] });
      s.add(new SphereGeometry(1, 16, 8), '#7cc651', { at: [x, y, z], scale: [r * 0.98, 0.35, r * 0.98] });
      addPalm(s, x, y + 0.2, z, 3.4 + r * 0.4, 0.8, x);
    }
    this.mesh(s.build(), setMaterial);

    const clouds = new Sculpture();
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4;
      const reach = 17 + ((i * 6.1) % 24);
      addCloud(clouds, cx + Math.cos(angle) * reach, -10 - ((i * 2.7) % 8), cz - 6 + Math.sin(angle) * reach, 3 + (i % 3), '#f4f8ff', '#b9c6e2');
    }
    this.storm.add(new Mesh(clouds.build(), this.cloudSkin));
    this.root.add(this.storm);
  }
}

const AXIS = new Vector3();
const STORM = new Color('#5b5f94');

// ------------------------------------------------------------------ frutas

function coconut(): BufferGeometry {
  const s = new Sculpture();
  const shell = warp(new SphereGeometry(1, 20, 14), (p) => {
    p.y *= 1.08;
    p.multiplyScalar(1 + Math.sin(p.x * 23) * Math.sin(p.y * 19) * Math.sin(p.z * 21) * 0.03);
  });
  s.add(shell, (p) => mix('#5c3518', '#94602f', 0.5 + wobbleNoise(p.x * 3, p.y * 3, p.z * 3) + p.y * 0.25));
  for (const [x, z] of [[0, 0.24], [0.21, -0.12], [-0.21, -0.12]] as const) {
    s.add(new SphereGeometry(0.12, 8, 6), '#2f1a0c', { at: [x, 1.0, z], scale: [1, 0.5, 1] });
  }
  return s.build();
}

function jackfruit(): BufferGeometry {
  const s = new Sculpture();
  s.add(new SphereGeometry(1, 22, 16), '#a9b83c', { scale: [0.86, 1.12, 0.86] });
  const spike = new ConeGeometry(0.1, 0.16, 5);
  const count = 150;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const angle = i * 2.39996;
    const dir = new Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
    s.add(spike, i % 2 ? '#c6cc4e' : '#8f9f2c', { at: [dir.x * 0.88, dir.y * 1.14, dir.z * 0.88], along: dir });
  }
  s.add(new RoundedBoxGeometry(0.16, 0.5, 0.16, 2, 0.05), '#6b4a30', { at: [0, 1.35, 0] });
  return s.build();
}

function watermelon(): BufferGeometry {
  const s = new Sculpture();
  s.add(new SphereGeometry(1, 40, 22), (p) => {
    const stripe = Math.sin(Math.atan2(p.x, p.z) * 9 + Math.sin(p.y * 9) * 0.55);
    return stripe > 0.15 ? '#1f7a37' : '#79c74a';
  });
  s.add(new IcosahedronGeometry(0.12, 0), '#6b4a30', { at: [0, 1.02, 0] });
  return s.build();
}

function gooBlob(): BufferGeometry {
  return warp(new SphereGeometry(1, 26, 8, 0, Math.PI * 2, 0, Math.PI / 2), (p) => {
    const edge = 1 + Math.sin(Math.atan2(p.x, p.z) * 5) * 0.08 + Math.sin(Math.atan2(p.x, p.z) * 8 + 1) * 0.05;
    p.x *= edge;
    p.z *= edge;
    p.y *= 0.2;
  });
}

const heartCache = new Map<number, ReturnType<typeof paintTexture>>();

function heartsSprite(count: number): Sprite {
  const sprite = textSprite(' ', '#ffffff', 0.42);
  let texture = heartCache.get(count);
  if (!texture) {
    texture = paintTexture(144, 72, (ctx) => {
      for (let i = 0; i < 2; i++) {
        const x = 36 + i * 72;
        ctx.beginPath();
        ctx.moveTo(x, 62);
        ctx.bezierCurveTo(x - 46, 32, x - 26, 2, x, 22);
        ctx.bezierCurveTo(x + 26, 2, x + 46, 32, x, 62);
        ctx.lineWidth = 10;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#2f0f38';
        ctx.stroke();
        ctx.fillStyle = i < count ? '#ff2d50' : '#6f5a78';
        ctx.fill();
      }
    });
    heartCache.set(count, texture);
  }
  sprite.material.map = texture;
  sprite.scale.set(0.84, 0.42, 1);
  // Pendurado por baixo do nome.
  sprite.center.set(0.5, 1);
  return sprite;
}
