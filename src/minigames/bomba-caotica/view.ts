import {
  CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ArenaView, disposeTree, type ArenaKit, type ViewFrame } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import { setMaterial, toyMaterial } from '../../client/render/materials.ts';
import { Sculpture, mix, warp } from '../../client/render/sculpt.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import { paintTexture } from '../../client/render/textures.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import type { BombaLayout, BombaMode, BombaState } from './logic.ts';

const WIDTH = 21;
const HEIGHT = 12.5;

const MOOD: Record<BombaMode, readonly [string, number] | null> = {
  normal: null,
  turbo: ['#ff6a2a', 0.6],
  lento: ['#5f97ff', 0.7],
  sabao: ['#b8f1ff', 0.45],
};

interface BombMesh {
  group: Group;
  shell: MeshStandardMaterial;
  nextPulse: number;
}

const lathe = (points: readonly (readonly [number, number])[], segments = 30): BufferGeometry =>
  new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), segments);

/** Toalha xadrez de cantina. */
const gingham = () =>
  paintTexture(64, 64, (ctx, w) => {
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, w, w);
    ctx.fillStyle = 'rgba(242, 56, 90, .52)';
    ctx.fillRect(0, 0, w / 2, w);
    ctx.fillRect(0, 0, w, w / 2);
  }, [WIDTH / 2, HEIGHT / 2]);

const wood = () =>
  paintTexture(512, 256, (ctx, w, h) => {
    const planks = 4;
    for (let i = 0; i < planks; i++) {
      ctx.fillStyle = ['#b9743d', '#c37f46', '#b06c37', '#bd7840'][i] as string;
      ctx.fillRect(0, (i * h) / planks, w, h / planks);
      ctx.strokeStyle = 'rgba(90, 45, 15, .2)';
      for (let k = 0; k < 6; k++) {
        const y = ((i + (k + 0.5) / 6) * h) / planks;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin((x / w) * Math.PI * 2 + k + i) * 4);
        ctx.lineWidth = 1 + (k % 3);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(60, 25, 10, .5)';
      ctx.fillRect(0, (i * h) / planks, w, 3);
    }
  }, [5, 6]);

/** Em cima da mesa da cozinha: toalha xadrez, pão de parede e panela de pressão. */
export class BombaView extends ArenaView<BombaState, BombaLayout> {
  readonly look: SkyLook = {
    sky: ['#f7a94a', '#ffd694', '#c97f3c'],
    sun: { color: '#fff0d2', power: 3, from: [-8, 19, 9] },
    ambient: { sky: '#fff1d8', ground: '#c98a55', power: 0.9 },
  };
  private readonly bombs = new Map<number, BombMesh>();
  private readonly pots: { mesh: Mesh; x: number; y: number; jolt: number }[] = [];
  private readonly soap: Mesh;
  private mode: BombaMode = 'normal';
  private moodLevel = 0;
  private lastMood: readonly [string, number] = ['#ffffff', 0];
  private steamIn = 0;

  constructor(kit: ArenaKit, layout: BombaLayout) {
    super(kit, layout);
    const table = this.mesh(new RoundedBoxGeometry(78, 2, 56, 3, 0.6), new MeshStandardMaterial({ map: wood(), roughness: 0.55 }), { cast: false });
    table.position.set(WIDTH / 2, -1.06, HEIGHT / 2 - 6);
    const cloth = this.mesh(new PlaneGeometry(WIDTH + 1.6, HEIGHT + 1.6).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: gingham(), roughness: 0.92 }), { cast: false });
    cloth.position.set(WIDTH / 2, 0, HEIGHT / 2);
    this.soap = this.mesh(
      new PlaneGeometry(WIDTH, HEIGHT).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ color: '#c8f3ff', transparent: true, opacity: 0, roughness: 0.03, depthWrite: false }),
      { cast: false },
    );
    this.soap.position.set(WIDTH / 2, 0.015, HEIGHT / 2);
    this.buildBread();
    this.buildPots();
    this.buildProps();
  }

  shot(): CameraShot {
    return { x: WIDTH / 2, y: HEIGHT / 2, width: WIDTH + 2, depth: HEIGHT + 1.6, headroom: 2, yaw: 0, pitch: 52 };
  }

  override mood(): readonly [string, number] {
    return [this.lastMood[0], this.lastMood[1] * this.moodLevel];
  }

  update(state: BombaState, frame: ViewFrame): void {
    this.mode = state.mode;
    const target = MOOD[state.mode];
    if (target) this.lastMood = target;
    this.moodLevel += ((target ? 1 : 0) - this.moodLevel) * Math.min(1, frame.dt * 4);

    const film = this.soap.material as MeshStandardMaterial;
    film.opacity += ((this.mode === 'sabao' ? 0.6 : 0) - film.opacity) * Math.min(1, frame.dt * 4);
    if (this.mode === 'sabao' && Math.random() < frame.dt * 14) {
      this.fx.trail('bolhas', Math.random() * WIDTH, Math.random() * HEIGHT, 0, frame.clock);
    }

    for (const [id, bomb] of this.bombs) {
      if (state.bombs.some((b) => b.id === id)) continue;
      bomb.group.removeFromParent();
      disposeTree(bomb.group);
      this.bombs.delete(id);
    }
    for (const b of state.bombs) this.moveBomb(b, frame);

    for (const pot of this.pots) {
      pot.jolt = Math.max(0, pot.jolt - frame.dt * 3);
      const wobble = Math.sin(frame.clock * 40) * pot.jolt * 0.08;
      pot.mesh.scale.set(1 + wobble, 1 - pot.jolt * 0.16, 1 - wobble);
    }
    this.steamIn -= frame.dt;
    if (this.steamIn <= 0) {
      this.steamIn = 0.35;
      this.fx.steam(WIDTH / 2 - 7.5, -5.5, 3.2); // xícara de café
    }
  }

  private moveBomb(b: BombaState['bombs'][number], frame: ViewFrame): void {
    const holder = frame.players.find((p) => p.id === b.holder);
    if (!holder) return;
    let bomb = this.bombs.get(b.id);
    if (!bomb) {
      bomb = this.makeBomb();
      this.bombs.set(b.id, bomb);
      this.root.add(bomb.group);
    }
    // Quanto mais perto do fim, mais rápido pisca e mais incha.
    const pace = 3 + b.heat ** 2 * 22;
    const beat = 0.5 + 0.5 * Math.sin(frame.clock * pace);
    const size = 1 + b.heat * 0.35 + beat * 0.12 * (0.4 + b.heat);
    bomb.group.position.set(holder.x, holder.z + 1.92 + Math.sin(frame.clock * 9) * 0.05, holder.y);
    bomb.group.scale.setScalar(size);
    bomb.group.rotation.y = frame.clock * 1.5;
    bomb.shell.emissive.set('#ff2a1a');
    bomb.shell.emissiveIntensity = beat * (0.15 + b.heat * 1.5);
    if (Math.random() < frame.dt * 50) this.fx.spark(holder.x + 0.16, holder.y, holder.z + 1.92 + 0.72 * size);
    bomb.nextPulse -= frame.dt * pace;
    if (bomb.nextPulse <= 0) {
      bomb.nextPulse = Math.PI * 2;
      this.fx.ring(holder.x, holder.y, 1.7, '#ff2a1a', 0.32);
      this.sound('fuse', 0.5 + b.heat * 0.5);
    }
  }

  private makeBomb(): BombMesh {
    const shell = new MeshStandardMaterial({ color: '#2c2338', roughness: 0.22, metalness: 0.1 });
    const group = new Group();
    const ball = new Mesh(new SphereGeometry(0.46, 22, 16), shell);
    ball.castShadow = true;
    const s = new Sculpture();
    s.add(new CylinderGeometry(0.15, 0.17, 0.14, 14), '#5a4a5e', { at: [0, 0.48, 0] });
    s.add(new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 0.5, 0), new Vector3(0.03, 0.66, 0), new Vector3(0.18, 0.72, 0)]), 8, 0.035, 6), '#e8d3a8');
    group.add(ball, new Mesh(s.build(), toyMaterial));
    return { group, shell, nextPulse: 0 };
  }

  override onEvent(event: GameEvent): void {
    if (event.k === 'bounce') {
      const pot = this.pots.find((p) => Math.hypot(p.x - event.x, p.y - event.y) < 1.4);
      if (pot) {
        pot.jolt = 1;
        for (let i = 0; i < 4; i++) this.fx.steam(pot.x, pot.y, 1.7);
      }
    }
    if (event.k === 'fx' && event.name === 'pass') {
      this.fx.ring(event.x, event.y, 2, '#ffffff', 0.3);
      this.sound('pass');
    }
  }

  // ----------------------------------------------------------------- cenário

  /** Pães franceses enfileirados fazem as paredes. */
  private buildBread(): void {
    const loaf = warp(new CapsuleGeometry(0.62, 2.5, 6, 16), (p) => {
      p.x *= 0.86;
      p.z *= 1.08;
    }).rotateZ(Math.PI / 2);
    const slash = new RoundedBoxGeometry(0.16, 0.12, 0.9, 2, 0.05);
    const s = new Sculpture();
    const put = (x: number, z: number, turn: number): void => {
      s.add(loaf, (p) => mix('#b9651b', '#e9a546', p.y * 0.9 + 0.55), { at: [x, 0.46, z], turn: [0, turn, 0] });
      for (const k of [-0.85, 0, 0.85]) {
        s.add(slash, '#ffdf9e', { at: [x + Math.cos(turn) * k, 0.98, z - Math.sin(turn) * k], turn: [0, turn + 0.55, 0] });
      }
    };
    for (let i = 0; i < 6; i++) {
      const x = -0.15 + (i + 0.5) * 3.55;
      put(x, -0.62, 0);
      put(x, HEIGHT + 0.62, 0);
    }
    for (let i = 0; i < 3; i++) {
      const z = 1.9 + i * 4.35;
      put(-0.66, z, Math.PI / 2);
      put(WIDTH + 0.66, z, Math.PI / 2);
    }
    this.mesh(s.build(), setMaterial);
  }

  private buildPots(): void {
    const s = new Sculpture();
    s.add(lathe([[0, 0], [0.72, 0], [0.8, 0.08], [0.8, 0.95], [0.86, 1.0], [0.86, 1.06], [0.74, 1.2], [0.3, 1.34], [0, 1.36]]), (p) => (p.y > 0.94 && p.y < 1.08 ? '#7d8794' : mix('#9aa6b4', '#e3eaf1', p.y)));
    s.add(new CylinderGeometry(0.1, 0.13, 0.22, 12), '#2f2a33', { at: [0, 1.44, 0] });
    s.add(new SphereGeometry(0.12, 10, 8), '#f2385a', { at: [0.32, 1.38, 0.1] });
    s.add(new RoundedBoxGeometry(0.95, 0.17, 0.22, 3, 0.07), '#2f2a33', { at: [1.05, 1.02, 0] });
    const pot = s.build();
    for (const { x, y } of this.layout.pillars) {
      const mesh = this.mesh(pot, toyMaterial);
      mesh.position.set(x, 0, y);
      mesh.rotation.y = x + y;
      this.pots.push({ mesh, x, y, jolt: 0 });
    }
  }

  /** Louça gigante em volta: é ela que conta que o elenco é de lanchonete. */
  private buildProps(): void {
    const s = new Sculpture();
    const back = -7;
    // Xícara de café com pires.
    s.add(lathe([[0, 0], [2.7, 0.08], [3.3, 0.36], [3.2, 0.42], [0, 0.2]]), '#fffaf0', { at: [WIDTH / 2 - 7.5, 0, back + 1.5] });
    s.add(lathe([[0, 0.3], [1.1, 0.34], [1.75, 1.0], [1.95, 2.5], [1.82, 2.5], [1.7, 2.2], [0, 2.2]]), (p) => (p.y > 1.1 && p.y < 1.5 ? '#f2385a' : '#fffaf0'), { at: [WIDTH / 2 - 7.5, 0, back + 1.5] });
    s.add(new CylinderGeometry(1.7, 1.7, 0.04, 28), '#4a2413', { at: [WIDTH / 2 - 7.5, 2.26, back + 1.5] });
    s.add(new TorusGeometry(0.72, 0.19, 10, 22), '#fffaf0', { at: [WIDTH / 2 - 9.9, 1.5, back + 1.5] });
    // Bule esmaltado.
    s.add(lathe([[0, 0], [2.2, 0], [2.35, 0.3], [1.9, 2.6], [1.3, 4.2], [1.4, 4.4], [0.9, 4.9], [0.2, 5.1], [0, 5.12]]), (p) => (p.y > 4.2 && p.y < 4.5 ? '#0f4f96' : mix('#1c62b8', '#3f8ce6', p.y / 5)), { at: [WIDTH / 2 + 7.6, 0, back] });
    s.add(new SphereGeometry(0.3, 12, 9), '#2f2a33', { at: [WIDTH / 2 + 7.6, 5.3, back] });
    s.add(new TorusGeometry(1.35, 0.2, 10, 22, Math.PI * 1.15), '#0f4f96', { at: [WIDTH / 2 + 9.6, 2.6, back], turn: [0, 0, -Math.PI * 0.58] });
    s.add(new CylinderGeometry(0.24, 0.55, 3, 12), '#2f77d0', { at: [WIDTH / 2 + 5.0, 2.9, back], turn: [0, 0, 0.72] });
    // Prato com pães de queijo.
    s.add(lathe([[0, 0], [2.6, 0.1], [3.6, 0.55], [3.5, 0.62], [0, 0.3]]), '#e8f4f8', { at: [WIDTH / 2, 0, back + 0.8] });
    for (const [x, y, z] of [[-1, 0.9, 0], [0.8, 0.9, 0.6], [0.5, 0.9, -1], [-0.7, 0.9, 1.2], [0, 2.0, 0.1]] as const) {
      s.add(new SphereGeometry(0.92, 14, 10), (p) => mix('#e0962a', '#ffd873', p.y + 0.5), { at: [WIDTH / 2 + x, y, back + 0.8 + z], scale: [1, 0.86, 1] });
    }
    // Garrafa de guaraná e saleiro nas laterais.
    s.add(lathe([[0, 0], [0.95, 0], [1, 0.3], [1, 3.2], [0.42, 4.6], [0.4, 5.6], [0.48, 5.7], [0.48, 6], [0, 6]]), (p) => (p.y > 1.1 && p.y < 2.7 ? '#f2385a' : p.y > 5.6 ? '#ffc71f' : '#1f8f4a'), { at: [-4.6, 0, 2.2] });
    s.add(lathe([[0, 0], [0.9, 0], [0.95, 0.4], [0.75, 2.2], [0.8, 2.3], [0.7, 2.9], [0, 3.1]]), (p) => (p.y > 2.2 ? '#c3ccd6' : '#f2f7fa'), { at: [WIDTH + 4.4, 0, 3] });
    this.mesh(s.build(), toyMaterial);
  }
}
