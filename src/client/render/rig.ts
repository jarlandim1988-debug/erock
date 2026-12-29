import { Group, Mesh, SphereGeometry, type BufferGeometry } from 'three';
import type { Loadout } from '../../core/room/protocol.ts';
import { bodyModel } from './characters.ts';
import { MOODS, type Mood } from './faces.ts';
import { hatGeometry } from './hats.ts';
import { faceMaterial, solidMaterial, toyMaterial } from './materials.ts';

/** O que o boneco está fazendo neste quadro. Coordenadas da simulação (z = altura). */
export interface RigPose {
  x: number;
  y: number;
  z: number;
  /** Ângulo da simulação, em radianos. */
  face: number;
  speed: number;
  action: 'idle' | 'run' | 'dash' | 'tumble' | 'fall' | 'cheer';
  mood: Mood;
}

export const standing = (x = 0, y = 0, face = Math.PI / 2): RigPose => ({
  x, y, z: 0, face, speed: 0, action: 'idle', mood: 'ok',
});

const HAND = new SphereGeometry(0.17, 14, 10);
const FOOT = new SphereGeometry(0.2, 14, 9);
/** Altura do centro do corpo: é em torno dele que a cambalhota gira. */
const CENTER = 0.72;

const faceVariants = new Map<string, BufferGeometry[]>();

/** Uma cópia do recorte do rosto por expressão, cada uma olhando sua coluna da textura. */
function facesFor(body: string): BufferGeometry[] {
  let list = faceVariants.get(body);
  if (!list) {
    const { face } = bodyModel(body);
    list = MOODS.map((_, column) => {
      const variant = face.clone();
      const uv = variant.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + column) / MOODS.length);
      return variant;
    });
    faceVariants.set(body, list);
  }
  return list;
}

const ease = (current: number, target: number, rate: number, dt: number): number =>
  target + (current - target) * Math.exp(-rate * dt);

/**
 * Personagem montado e animado. Não há animação gravada: passo, investida,
 * cambalhota e comemoração saem da velocidade e do estado da simulação.
 */
export class CharacterRig {
  /** Posicionado no mundo; quem usa só adiciona isto à cena. */
  readonly root = new Group();
  private readonly pivot = new Group();
  private readonly faceMesh: Mesh;
  private readonly faces: BufferGeometry[];
  private readonly hands: Mesh[];
  private readonly feet: Mesh[];
  private walk = Math.random() * 6;
  private pitch = 0;
  private squash = 0;
  private squashSpeed = 0;
  private wasAirborne = false;
  private clock = Math.random() * 3;

  constructor(loadout: Loadout, gloveColor: string) {
    const model = bodyModel(loadout.body);
    this.faces = facesFor(loadout.body);
    this.faceMesh = new Mesh(this.faces[0], faceMaterial(model.faceStyle));
    this.faceMesh.renderOrder = 1;
    const body = new Mesh(model.geometry, toyMaterial);
    this.hands = [new Mesh(HAND, solidMaterial(gloveColor)), new Mesh(HAND, solidMaterial(gloveColor))];
    this.feet = [new Mesh(FOOT, solidMaterial(model.feet)), new Mesh(FOOT, solidMaterial(model.feet))];
    for (const foot of this.feet) foot.scale.set(0.82, 0.62, 1.15);

    this.pivot.add(body, this.faceMesh, ...this.hands, ...this.feet);
    const hat = hatGeometry(loadout.hat);
    if (hat) {
      const mesh = new Mesh(hat, toyMaterial);
      mesh.position.y = model.crown.y;
      // Chapéus servem numa cabeça de 0.56: ajusta, sem deixar ridículo nas estreitas.
      mesh.scale.setScalar(0.45 + (model.crown.r / 0.56) * 0.55);
      this.pivot.add(mesh);
    }
    for (const child of this.pivot.children) {
      child.castShadow = child !== this.faceMesh;
      child.receiveShadow = child === body;
      child.position.y -= CENTER;
    }
    this.pivot.position.y = CENTER;
    this.root.add(this.pivot);
  }

  update(pose: RigPose, dt: number): void {
    this.clock += dt;
    const t = this.clock;
    this.root.position.set(pose.x, pose.z, pose.y);
    this.root.rotation.y = Math.PI / 2 - pose.face;

    const pace = Math.min(1.4, pose.speed / 6.8);
    const running = pose.action === 'run' ? pace : 0;
    this.walk += dt * (5 + pose.speed * 1.9);
    this.landing(pose, dt);
    this.lean(pose, running, dt);
    this.limbs(pose, running, t, dt);

    const hop = pose.action === 'cheer' ? Math.abs(Math.sin(t * 6.5)) * 0.42 : running * Math.abs(Math.sin(this.walk)) * 0.07;
    this.pivot.position.y = CENTER + hop;
    const breathe = pose.action === 'idle' ? Math.sin(t * 2.6) * 0.018 : 0;
    const tall = 1 + this.squash + breathe;
    this.pivot.scale.set(1 - (this.squash + breathe) * 0.55, tall, 1 - (this.squash + breathe) * 0.55);

    const blinking = pose.mood === 'ok' && t % 3.2 < 0.13;
    this.faceMesh.geometry = this.faces[MOODS.indexOf(blinking ? 'blink' : pose.mood)] as BufferGeometry;
  }

  /** Amassa ao pousar e volta como mola. */
  private landing(pose: RigPose, dt: number): void {
    const airborne = pose.z > 0.03;
    if (this.wasAirborne && !airborne) this.squashSpeed = -3.4;
    this.wasAirborne = airborne;
    this.squashSpeed += (-this.squash * 260 - this.squashSpeed * 15) * dt;
    this.squash = Math.max(-0.4, Math.min(0.4, this.squash + this.squashSpeed * dt));
  }

  /** Inclina para a frente ao correr, deita na investida e dá cambalhota quando apanha. */
  private lean(pose: RigPose, running: number, dt: number): void {
    if (pose.action === 'tumble') {
      this.pitch -= dt * 12;
    } else {
      // Desfaz as voltas completas para levantar pelo caminho mais curto.
      this.pitch -= Math.round(this.pitch / (Math.PI * 2)) * Math.PI * 2;
      const target = pose.action === 'dash' ? 1.05 : pose.action === 'fall' ? -0.5 : running * 0.2;
      this.pitch = ease(this.pitch, target, pose.action === 'dash' ? 26 : 13, dt);
    }
    this.pivot.rotation.x = this.pitch;
    this.pivot.rotation.z = running * Math.sin(this.walk) * 0.07;
  }

  private limbs(pose: RigPose, running: number, t: number, dt: number): void {
    [-1, 1].forEach((side, i) => {
      const foot = this.feet[i] as Mesh;
      const hand = this.hands[i] as Mesh;
      const swing = Math.sin(this.walk + (side > 0 ? Math.PI : 0));
      const lift = Math.max(0, Math.cos(this.walk + (side > 0 ? Math.PI : 0)));

      let footY = 0.12 + lift * running * 0.2;
      let footZ = 0.06 + swing * running * 0.34;
      let handX = 0.74;
      let handY = 0.66 + (pose.action === 'idle' ? Math.sin(t * 2.6 + side) * 0.03 : 0);
      let handZ = 0.08 - swing * running * 0.4;

      if (pose.action === 'dash') {
        // Os dois punhos à frente: dá para ver de longe quem está atacando.
        [handX, handY, handZ] = [0.3, 1.0, 0.86];
        [footY, footZ] = [0.16, -0.3];
      } else if (pose.action === 'fall' || pose.action === 'tumble') {
        handX = 0.84;
        handY = 1.18 + Math.sin(t * 26 + side) * 0.2;
        footZ = Math.sin(t * 22 + side * 1.5) * 0.3;
      } else if (pose.action === 'cheer') {
        [handX, handY, handZ] = [0.66, 1.46 + Math.sin(t * 13) * 0.09, 0.1];
      }
      const rate = 24;
      hand.position.x = ease(hand.position.x, side * handX, rate, dt);
      hand.position.y = ease(hand.position.y, handY - CENTER, rate, dt);
      hand.position.z = ease(hand.position.z, handZ, rate, dt);
      foot.position.x = side * 0.25;
      foot.position.y = ease(foot.position.y, footY - CENTER, rate, dt);
      foot.position.z = ease(foot.position.z, footZ, rate, dt);
    });
  }
}
