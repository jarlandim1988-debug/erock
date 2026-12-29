import {
  CircleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Scene, SphereGeometry,
  type Sprite,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Loadout } from '../../core/room/protocol.ts';
import { disposeTree } from './arena-view.ts';
import { Effects } from './effects.ts';
import type { CameraShot, Viewport } from './framing.ts';
import { textSprite } from './labels.ts';
import { setMaterial } from './materials.ts';
import { CharacterRig, standing, type RigPose } from './rig.ts';
import { Sculpture } from './sculpt.ts';
import { Sky, type SkyLook } from './sky.ts';
import type { QualityLevel, StageScene } from './stage.ts';
import { DISPLAY_FONT, paintTexture } from './textures.ts';

export interface Figure {
  id: string;
  loadout: Loadout;
  color: string;
  name?: string;
  action?: RigPose['action'];
}

/** Como o elenco se arruma no palco. */
export type Arrangement = 'solo' | 'fila' | 'podio';

interface Actor {
  figure: Figure;
  key: string;
  rig: CharacterRig;
  label: Sprite | null;
  x: number;
  y: number;
  z: number;
  trailIn: number;
}

const LOOK: SkyLook = {
  sky: ['#ff9d1f', '#ffb93a', '#c8327a'],
  sun: { color: '#fff1d6', power: 3, from: [-5, 12, 11] },
  ambient: { sky: '#fff3dc', ground: '#ff9a5a', power: 1.1 },
};
const BULBS = 44;
/** Altura do degrau da fila de trás, para os nomes não se atropelarem. */
const BACK_STEP = 1.75;
const PODIUM = [
  { x: 0, height: 1.7, color: '#ffc71f' },
  { x: -2.3, height: 1.15, color: '#cfd8e3' },
  { x: 2.3, height: 0.75, color: '#e0905a' },
] as const;
/** Do 4º lugar em diante: aplaudem dos lados, sem tapar os degraus. */
const BESIDE_PODIUM = [[-4.2, 0.4], [4.2, 0.4], [-5.4, 1.3], [5.4, 1.3], [-4.2, 2.1]] as const;

/**
 * Palco de auditório, com raios no fundo e lâmpadas piscando na beirada.
 * É a mesma cena para skins, loja, lobby e pódio; só muda a arrumação.
 */
export class ShowScene implements StageScene {
  readonly scene = new Scene();
  private readonly fx: Effects;
  private readonly sky: Sky;
  private readonly set = new Group();
  private readonly bulbs: InstancedMesh;
  private readonly arrangement: Arrangement;
  private readonly actors = new Map<string, Actor>();
  private clock = 0;
  private cheering = 0;
  private spin = 0;

  constructor(arrangement: Arrangement, quality: QualityLevel) {
    this.arrangement = arrangement;
    this.fx = new Effects(quality.particles);
    this.sky = new Sky(this.scene, LOOK, quality.shadow);
    this.sky.follow(0, 0, 9);
    this.bulbs = new InstancedMesh(new SphereGeometry(0.17, 12, 9), new MeshStandardMaterial({ roughness: 0.3, emissive: '#ffb84a', emissiveIntensity: 0.55 }), BULBS);
    this.build();
    this.scene.add(this.set, this.fx.root);
  }

  /** Atualiza o elenco. Só reconstrói quem mudou de roupa ou de nome. */
  setFigures(figures: readonly Figure[]): void {
    const keep = new Set(figures.map((f) => f.id));
    for (const [id, actor] of this.actors) if (!keep.has(id)) this.dismiss(id, actor);
    figures.forEach((figure, index) => {
      const key = JSON.stringify([figure.loadout, figure.color, figure.name]);
      let actor = this.actors.get(figure.id);
      if (actor && actor.key !== key) {
        this.dismiss(figure.id, actor);
        actor = undefined;
      }
      const spot = this.spotFor(index, figures.length);
      if (!actor) {
        const rig = new CharacterRig(figure.loadout, figure.color);
        const label = figure.name ? textSprite(figure.name, '#ffffff', 0.4) : null;
        this.scene.add(rig.root);
        if (label) this.scene.add(label);
        actor = { figure, key, rig, label, ...spot, trailIn: 0 };
        this.actors.set(figure.id, actor);
        this.fx.dust(spot.x, spot.y, 8, '#fff4dc', 3);
      }
      Object.assign(actor, { figure }, spot);
    });
  }

  /** Comemoração: todos pulam por um instante, com confete. */
  celebrate(seconds = 1.6): void {
    this.cheering = seconds;
    this.fx.confetti(-1.6, 0.4, 2.2, 30, 4);
    this.fx.confetti(1.6, 0.4, 2.2, 30, 4);
  }

  /** Gira o personagem (arrastar na tela de skins). */
  turn(radians: number): void {
    this.spin += radians;
  }

  shot(view: Viewport): CameraShot {
    const free = (view.width - view.left - view.right) / Math.max(1, view.height - view.top - view.bottom);
    if (this.arrangement === 'solo') return { x: 0, y: 0, width: 2.9, depth: 1.4, headroom: 2.5, yaw: 0, pitch: 14 };
    if (this.arrangement === 'podio') {
      const extra = this.actors.size - PODIUM.length;
      return { x: 0, y: 0, width: extra <= 0 ? 7.4 : extra <= 2 ? 10.4 : 12.4, depth: 2.2, headroom: 4.2, yaw: 0, pitch: 12 };
    }
    const columns = Math.min(4, Math.max(2, this.actors.size));
    return { x: 0, y: -0.8, width: Math.max(columns * 2 + 0.6, free > 1.6 ? 7 : 0), depth: 3.2, headroom: this.actors.size > 4 ? 4.6 : 2.7, yaw: 0, pitch: 14 };
  }

  update(dt: number): void {
    this.clock += dt;
    this.cheering = Math.max(0, this.cheering - dt);
    // Lâmpadas de letreiro: metade acende, metade apaga.
    const phase = Math.floor(this.clock * 2.4) % 2;
    for (let i = 0; i < BULBS; i++) this.bulbs.setColorAt(i, i % 2 === phase ? BULB_ON : BULB_OFF);
    if (this.bulbs.instanceColor) this.bulbs.instanceColor.needsUpdate = true;

    for (const actor of this.actors.values()) this.animate(actor, dt);
    this.fx.update(dt);
  }

  private animate(actor: Actor, dt: number): void {
    const { figure, rig, label, x, y, z } = actor;
    const action = this.cheering > 0 ? 'cheer' : (figure.action ?? 'idle');
    const running = action === 'run';
    // Correndo parado, de lado, para o rastro aparecer inteiro.
    const face = (running ? 0.5 : Math.PI / 2 + Math.sin(this.clock * 0.7 + x) * 0.16) + this.spin;
    rig.update({ ...standing(x, y, face), z, action, speed: running ? 6.5 : 0, mood: action === 'cheer' ? 'joy' : 'ok' }, dt);
    label?.position.set(x, z + 1.95, y);
    if (!running) return;
    actor.trailIn -= dt;
    if (actor.trailIn > 0) return;
    actor.trailIn = 0.045;
    this.fx.trail(figure.loadout.trail, x - 0.55 - Math.random() * 1.1, y - 0.3 - Math.random() * 0.3, z, this.clock);
  }

  private spotFor(index: number, total: number): { x: number; y: number; z: number } {
    if (this.arrangement === 'solo') return { x: 0, y: 0, z: 0.35 };
    if (this.arrangement === 'podio') {
      const step = PODIUM[index];
      if (step) return { x: step.x, y: 0, z: step.height };
      const [x, y] = BESIDE_PODIUM[(index - PODIUM.length) % BESIDE_PODIUM.length] as readonly [number, number];
      return { x, y, z: 0 };
    }
    // Até quatro numa fila; o resto sobe no degrau de trás.
    const front = Math.min(4, total);
    const back = index >= front;
    const inRow = back ? total - front : front;
    const column = back ? index - front : index;
    return { x: (column - (inRow - 1) / 2) * 1.95, y: back ? -2.2 : 0, z: back ? BACK_STEP : 0 };
  }

  private dismiss(id: string, actor: Actor): void {
    actor.rig.root.removeFromParent();
    actor.label?.removeFromParent();
    actor.label?.material.dispose();
    this.actors.delete(id);
  }

  private build(): void {
    const s = new Sculpture();
    s.add(new CylinderGeometry(7.2, 7.4, 0.6, 64), '#e2264a', { at: [0, -0.31, -0.6] });
    s.add(new CylinderGeometry(6.4, 6.4, 0.04, 64), '#ff4d6d', { at: [0, 0.0, -0.6] });
    if (this.arrangement === 'solo') {
      s.add(new CylinderGeometry(1.35, 1.5, 0.35, 48), '#fffaf0', { at: [0, 0.175, 0] });
      s.add(new CylinderGeometry(1.2, 1.2, 0.02, 48), '#ffc71f', { at: [0, 0.35, 0] });
    }
    if (this.arrangement === 'fila') s.add(new RoundedBoxGeometry(9.4, BACK_STEP, 2.2, 3, 0.12), '#fffaf0', { at: [0, BACK_STEP / 2, -2.35] });
    if (this.arrangement === 'podio') {
      for (const step of PODIUM) s.add(new RoundedBoxGeometry(2.1, step.height, 1.9, 3, 0.12), step.color, { at: [step.x, step.height / 2, 0] });
    }
    const floor = new Mesh(s.build(), setMaterial);
    floor.receiveShadow = floor.castShadow = true;
    this.set.add(floor);

    if (this.arrangement === 'podio') {
      PODIUM.forEach((step, i) => {
        const number = paintTexture(128, 128, (ctx, w) => {
          ctx.font = `112px ${DISPLAY_FONT}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#2f0f38';
          ctx.fillText(String(i + 1), w / 2, w / 2 + 6);
        });
        const plate = new Mesh(new PlaneGeometry(0.62, 0.62), new MeshStandardMaterial({ map: number, transparent: true, roughness: 0.6 }));
        plate.position.set(step.x, step.height / 2, 0.96);
        this.set.add(plate);
      });
    }

    const rays = paintTexture(1024, 1024, (ctx, w) => {
      ctx.fillStyle = '#ffb322';
      ctx.fillRect(0, 0, w, w);
      ctx.fillStyle = '#ffc653';
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(w / 2, w / 2);
        ctx.arc(w / 2, w / 2, w, a, a + Math.PI / 18);
        ctx.fill();
      }
    });
    // Larga o bastante para nunca aparecer a borda, nem em tela ultralarga.
    const wall = new Mesh(new CircleGeometry(46, 48), new MeshStandardMaterial({ map: rays, roughness: 1 }));
    wall.position.set(0, 1.4, -9);
    this.set.add(wall);

    const matrix = new Matrix4();
    for (let i = 0; i < BULBS; i++) {
      const angle = (i / BULBS) * Math.PI * 2;
      this.bulbs.setMatrixAt(i, matrix.makeTranslation(Math.cos(angle) * 6.85, 0.03, Math.sin(angle) * 6.85 - 0.6));
      this.bulbs.setColorAt(i, BULB_ON);
    }
    this.set.add(this.bulbs);
  }

  dispose(): void {
    for (const [id, actor] of [...this.actors]) this.dismiss(id, actor);
    disposeTree(this.set);
    this.fx.dispose();
    this.sky.dispose();
  }
}

const BULB_ON = new Color('#fff2b0');
const BULB_OFF = new Color('#a85a1a');
