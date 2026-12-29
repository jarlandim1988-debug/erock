import {
  BoxGeometry, Color, DynamicDrawUsage, Euler, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Quaternion, RingGeometry, SphereGeometry, Vector3,
  type BufferGeometry, type Material, type Sprite, type SpriteMaterial,
} from 'three';
import type { TrailId } from '../../meta/catalog.ts';
import { textSprite } from './labels.ts';
import { SEAT_COLORS } from './palette.ts';

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number;
  life: number;
  size: number;
  /** Multiplica o tamanho ao longo da vida: 0 = some encolhendo, 2 = cresce. */
  end: number;
  gravity: number;
  drag: number;
  spin: number;
  color: Color;
}

type Spawn = Partial<Omit<Particle, 'age' | 'color'>> & { x: number; y: number; z: number; color: string };

const matrix = new Matrix4();
const place = new Vector3();
const scale = new Vector3();
const turn = new Quaternion();
const euler = new Euler();

/** Muitas partículas numa única chamada de desenho. */
class Pool {
  readonly mesh: InstancedMesh;
  private readonly alive: Particle[] = [];
  private readonly max: number;
  private readonly flat: number;

  constructor(geometry: BufferGeometry, material: Material, max: number, flat = 1) {
    this.max = max;
    this.flat = flat;
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, new Color('#fff')); // cria o atributo de cor antes da primeira compilação
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  spawn(s: Spawn): void {
    if (this.alive.length >= this.max) this.alive.shift();
    this.alive.push({
      vx: 0, vy: 0, vz: 0, life: 0.6, size: 0.2, end: 0, gravity: 0, drag: 1.5, spin: 0,
      ...s, age: 0, color: new Color(s.color),
    });
  }

  update(dt: number): void {
    for (let i = this.alive.length - 1; i >= 0; i--) {
      const p = this.alive[i] as Particle;
      p.age += dt;
      if (p.age >= p.life) {
        this.alive.splice(i, 1);
        continue;
      }
      const slow = Math.exp(-p.drag * dt);
      p.vx *= slow;
      p.vy *= slow;
      p.vz = p.vz * slow - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    this.alive.forEach((p, i) => {
      const t = p.age / p.life;
      const size = p.size * (1 + (p.end - 1) * t) * Math.min(1, (1 - t) * 4);
      euler.set(p.spin * p.age, p.spin * p.age * 1.3, 0);
      matrix.compose(place.set(p.x, p.z, p.y), turn.setFromEuler(euler), scale.set(size, size, size * this.flat));
      this.mesh.setMatrixAt(i, matrix);
      this.mesh.setColorAt(i, p.color);
    });
    this.mesh.count = this.alive.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as Material).dispose();
    this.mesh.dispose();
  }
}

const rand = (min: number, max: number): number => min + Math.random() * (max - min);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

const HIT_WORDS = ['PÁ!', 'TOMA!', 'EITA!', 'OPA!', 'VRÁ!', 'UI!'] as const;

/**
 * Efeitos passageiros: poeira, confete, estilhaço, respingo, anel de impacto e
 * palavras de gibi. Só enfeite: nada aqui influencia a simulação, por isso
 * Math.random() é permitido.
 */
export class Effects {
  readonly root = new Group();
  private readonly puffs: Pool;
  private readonly bits: Pool;
  private readonly bubbles: Pool;
  private readonly rings: { mesh: Mesh; age: number; life: number; reach: number }[] = [];
  private readonly words: { sprite: Sprite; age: number; z: number; size: [number, number] }[] = [];
  /** 0.35 a 1, conforme a qualidade gráfica. */
  private readonly density: number;

  constructor(density: number) {
    this.density = density;
    this.puffs = new Pool(new IcosahedronGeometry(1, 1), new MeshStandardMaterial({ roughness: 0.9 }), 260);
    this.bits = new Pool(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ roughness: 0.6 }), 220, 0.18);
    this.bubbles = new Pool(
      new SphereGeometry(1, 12, 9),
      new MeshStandardMaterial({ roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false }),
      90,
    );
    this.root.add(this.puffs.mesh, this.bits.mesh, this.bubbles.mesh);
  }

  private times(n: number, make: (i: number) => void): void {
    const count = Math.max(1, Math.round(n * this.density));
    for (let i = 0; i < count; i++) make(i);
  }

  dust(x: number, y: number, count = 6, color = '#fff4dc', force = 2.4): void {
    this.times(count, () => {
      const a = Math.random() * Math.PI * 2;
      const v = rand(0.4, 1) * force;
      this.puffs.spawn({ x, y, z: 0.12, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(0.3, 1.2), size: rand(0.1, 0.24), end: 1.5, life: rand(0.3, 0.55), drag: 3, color });
    });
  }

  /** `loud`: envolve o jogador desta tela, então ganha palavra de gibi sempre. */
  impact(x: number, y: number, loud: boolean, z = 0.9): void {
    this.times(9, () => {
      const a = Math.random() * Math.PI * 2;
      const v = rand(4, 9);
      this.puffs.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(-1, 5), size: rand(0.07, 0.17), life: rand(0.2, 0.42), drag: 3.5, color: pick(['#ffffff', '#ffc71f', '#ff8a3a']) });
    });
    // Numa briga de oito, uma palavra por golpe taparia os personagens.
    if (loud) this.word(pick(HIT_WORDS), x, y, z + 1.2);
    else if (this.words.length === 0) this.word(pick(HIT_WORDS), x, y, z + 1.2, '#fff4dc', 0.62);
  }

  boom(x: number, y: number, r: number): void {
    this.times(46, () => {
      const a = Math.random() * Math.PI * 2;
      const v = rand(2, 5) * r * 0.75;
      this.puffs.spawn({ x, y, z: rand(0.2, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(1, 9), size: rand(0.25, 0.75), end: 0.4, life: rand(0.4, 0.95), drag: 3.2, color: pick(['#ff7a1a', '#ffc71f', '#fff4dc', '#f2385a', '#5a4a5e']) });
    });
    this.ring(x, y, r, '#fff4dc', 0.4);
    this.word('BUM!', x, y, 2.6, '#ffc71f', 1.5);
  }

  splash(x: number, y: number, z: number, color = '#c9f4ff'): void {
    this.times(20, () => {
      const a = Math.random() * Math.PI * 2;
      const v = rand(1, 3.6);
      this.puffs.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(4, 9), gravity: 18, size: rand(0.08, 0.24), life: rand(0.5, 0.9), drag: 0.6, color });
    });
    this.ring(x, y, 2.2, '#e8fbff', 0.7, z + 0.05);
  }

  shards(x: number, y: number, z: number, colors: readonly string[], count = 7): void {
    this.times(count, () => {
      this.bits.spawn({ x: x + rand(-0.6, 0.6), y: y + rand(-0.6, 0.6), z, vx: rand(-2, 2), vy: rand(-2, 2), vz: rand(-1, 3), gravity: 16, size: rand(0.12, 0.32), life: rand(0.5, 0.9), drag: 0.4, spin: rand(3, 10), color: pick(colors) });
    });
  }

  confetti(x: number, y: number, z: number, count = 40, spread = 5): void {
    this.times(count, () => {
      const a = Math.random() * Math.PI * 2;
      const v = Math.random() * spread;
      this.bits.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(3, 9), gravity: 7, drag: 1.4, size: rand(0.13, 0.24), end: 1, life: rand(1.2, 2.4), spin: rand(3, 9), color: pick(SEAT_COLORS) });
    });
  }

  ring(x: number, y: number, reach: number, color: string, life = 0.35, z = 0.06): void {
    const mesh = new Mesh(new RingGeometry(0.78, 1, 40), new MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, z, y);
    this.rings.push({ mesh, age: 0, life, reach });
    this.root.add(mesh);
  }

  word(text: string, x: number, y: number, z: number, color = '#ffffff', size = 1): void {
    if (this.words.length > 4) this.dropWord(0);
    const sprite = textSprite(text, color, 0.95 * size);
    sprite.center.set(0.5, 0.5);
    sprite.position.set(x + rand(-0.3, 0.3), z, y);
    sprite.material.rotation = rand(-0.2, 0.2);
    this.words.push({ sprite, age: 0, z, size: [sprite.scale.x, sprite.scale.y] });
    this.root.add(sprite);
  }

  /** Rastro cosmético de quem está em movimento. Chamado algumas vezes por segundo. */
  trail(kind: string, x: number, y: number, z: number, clock: number): void {
    const near = (n: number): number => n + rand(-0.18, 0.18);
    switch (kind as TrailId) {
      case 'confete':
        this.bits.spawn({ x: near(x), y: near(y), z: z + rand(0.3, 1), vz: rand(0.5, 2), vx: rand(-1, 1), vy: rand(-1, 1), gravity: 5, size: rand(0.12, 0.2), end: 1, life: 0.9, spin: rand(3, 9), color: pick(SEAT_COLORS) });
        break;
      case 'bolhas':
        this.bubbles.spawn({ x: near(x), y: near(y), z: z + rand(0.2, 0.8), vz: rand(0.6, 1.5), size: rand(0.1, 0.26), end: 1.2, life: rand(0.7, 1.2), color: pick(['#ffffff', '#c9f4ff', '#ffd9ee']) });
        break;
      case 'fogo':
        this.puffs.spawn({ x: near(x), y: near(y), z: z + rand(0.1, 0.5), vz: rand(1, 2.6), size: rand(0.16, 0.32), life: rand(0.3, 0.5), color: pick(['#ff5a1f', '#ff9a1f', '#ffd23a']) });
        break;
      case 'arco-iris':
        this.puffs.spawn({ x, y, z: z + 0.35 + Math.sin(clock * 14) * 0.12, size: 0.24, life: 0.75, drag: 0, color: `hsl(${(clock * 260) % 360}, 95%, 60%)` });
        break;
      default:
        this.puffs.spawn({ x: near(x), y: near(y), z: z + 0.08, vz: rand(0.2, 0.7), size: rand(0.08, 0.16), end: 1.6, life: 0.38, color: '#fff4dc' });
    }
  }

  steam(x: number, y: number, z: number): void {
    this.bubbles.spawn({ x, y, z, vx: rand(-0.2, 0.2), vy: rand(-0.2, 0.2), vz: rand(0.8, 1.5), size: rand(0.2, 0.4), end: 2.4, life: rand(1.2, 2), drag: 0.4, color: '#ffffff' });
  }

  spark(x: number, y: number, z: number): void {
    this.puffs.spawn({ x, y, z, vx: rand(-2, 2), vy: rand(-2, 2), vz: rand(1, 3.5), gravity: 9, size: rand(0.04, 0.1), life: rand(0.15, 0.35), color: pick(['#ffd23a', '#ffffff', '#ff9a1f']) });
  }

  update(dt: number): void {
    this.puffs.update(dt);
    this.bits.update(dt);
    this.bubbles.update(dt);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i] as (typeof this.rings)[number];
      ring.age += dt;
      const t = Math.min(1, ring.age / ring.life);
      ring.mesh.scale.setScalar(Math.max(0.01, ring.reach * (1 - (1 - t) ** 3)));
      (ring.mesh.material as MeshBasicMaterial).opacity = 1 - t;
      if (t < 1) continue;
      ring.mesh.removeFromParent();
      ring.mesh.geometry.dispose();
      (ring.mesh.material as MeshBasicMaterial).dispose();
      this.rings.splice(i, 1);
    }
    for (let i = this.words.length - 1; i >= 0; i--) {
      const word = this.words[i] as (typeof this.words)[number];
      word.age += dt;
      const pop = word.age < 0.12 ? 0.4 + (word.age / 0.12) * 0.8 : 1.2 - Math.min(0.2, (word.age - 0.12) * 2);
      word.sprite.scale.set(word.size[0] * pop, word.size[1] * pop, 1);
      word.sprite.position.y = word.z + word.age * 0.9;
      (word.sprite.material as SpriteMaterial).opacity = Math.min(1, (0.75 - word.age) * 5);
      if (word.age > 0.75) this.dropWord(i);
    }
  }

  private dropWord(index: number): void {
    const [word] = this.words.splice(index, 1);
    word?.sprite.removeFromParent();
    word?.sprite.material.dispose();
  }

  dispose(): void {
    for (const pool of [this.puffs, this.bits, this.bubbles]) pool.dispose();
    while (this.words.length) this.dropWord(0);
  }
}
