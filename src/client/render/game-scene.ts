import { CircleGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, RingGeometry, Scene, type Sprite } from 'three';
import type { Vec } from '../../core/lib/math.ts';
import type { PlayerSnap, RoundSnapshot } from '../../core/minigame/round.ts';
import type { Loadout } from '../../core/room/protocol.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import { viewFor } from '../../minigames/views.ts';
import type { SfxName } from '../audio/sfx.ts';
import { LABEL_HEIGHT, disposeTree, type ArenaView } from './arena-view.ts';
import { Effects } from './effects.ts';
import type { CameraShot, Viewport } from './framing.ts';
import { textSprite } from './labels.ts';
import { seatColor } from './palette.ts';
import { CharacterRig, type RigPose } from './rig.ts';
import { Sky } from './sky.ts';
import type { QualityLevel, StageScene } from './stage.ts';

/** Aparência de um jogador na arena. */
export interface CastMember {
  id: string;
  name: string;
  loadout: Loadout;
  color: number;
}

interface Actor {
  member: CastMember;
  rig: CharacterRig;
  /** Fica no chão, mesmo quando o personagem está no ar. */
  ground: Group;
  label: Sprite;
  arrow: Mesh | null;
  trailIn: number;
}

export interface GameSceneOptions {
  minigame: string;
  layout: unknown;
  cast: readonly CastMember[];
  /** Quem é controlado nesta tela: ganha seta e a câmera o acompanha. */
  mine: readonly string[];
  quality: QualityLevel;
  /** Menos informação na tela (vitrine da tela inicial, prévias). */
  bare?: boolean;
  /** Parte da arena que precisa caber: abaixo de 1 a câmera chega mais perto e corta as beiradas. */
  crop?: number;
  onShake?: (strength: number) => void;
  onSound?: (name: SfxName, volume?: number) => void;
}

/** Abaixo disto um personagem fica pequeno demais: a câmera passa a seguir o jogador. */
const MIN_PIXELS_PER_UNIT = 25;

/**
 * Cena de uma rodada. Junta o cenário do minigame com o que é comum a todos:
 * personagens, etiquetas, sombras, rastros e impactos.
 */
export class GameScene implements StageScene {
  readonly scene = new Scene();
  readonly fx: Effects;
  readonly view: ArenaView;
  private readonly sky: Sky;
  private readonly actors = new Map<string, Actor>();
  private readonly options: GameSceneOptions;
  private readonly sound: (name: SfxName, volume?: number) => void;
  private snap: RoundSnapshot | null = null;
  private winners: ReadonlySet<string> = new Set();
  private clock = 0;

  constructor(options: GameSceneOptions) {
    this.options = options;
    this.fx = new Effects(options.quality.particles);
    this.sound = options.onSound ?? (() => {});
    this.view = viewFor(options.minigame)({ fx: this.fx, sound: this.sound }, options.layout);
    this.sky = new Sky(this.scene, this.view.look, options.quality.shadow);
    this.scene.add(this.view.root, this.fx.root);
    for (const member of options.cast) this.addActor(member);
  }

  /** Estado (já interpolado) a exibir neste quadro. */
  present(snap: RoundSnapshot): void {
    this.snap = snap;
  }

  /** Quem deve comemorar. */
  celebrate(ids: readonly string[]): void {
    this.winners = new Set(ids);
  }

  /** Traduz um acontecimento da simulação em efeito e som. */
  play(event: GameEvent): void {
    const { fx, sound } = this;
    const mine = 'id' in event && event.id !== undefined && this.options.mine.includes(event.id);
    switch (event.k) {
      case 'dash':
        fx.dust(event.x, event.y, 7);
        sound('dash', mine ? 0.9 : 0.2);
        break;
      case 'hit': {
        const involved = mine || (event.by !== null && this.options.mine.includes(event.by));
        fx.impact(event.x, event.y, involved);
        this.shake(involved ? 0.5 : 0.12);
        sound('hit', involved ? 1 : 0.35);
        break;
      }
      case 'bounce':
        fx.dust(event.x, event.y, 5, '#ffffff', 4);
        sound('bounce', mine ? 0.9 : 0.25);
        if (mine) this.shake(0.3);
        break;
      case 'land':
        fx.dust(event.x, event.y, 5);
        if (mine) sound('land', 0.7);
        break;
      case 'fall':
        sound('fall', mine ? 0.9 : 0.35);
        break;
      case 'finish':
        sound('finish', mine ? 1 : 0.5);
        break;
      case 'say':
        sound('alert', 0.8);
        break;
      case 'boom':
        fx.boom(event.x, event.y, event.r);
        this.shake(0.9);
        sound('boom');
        break;
      case 'respawn':
        fx.ring(event.x, event.y, 1.6, '#ffffff', 0.5);
        break;
      case 'out':
        if (event.how !== 'fall') fx.dust(event.x, event.y, 14, '#ffffff', 5);
        if (mine) this.shake(0.7);
        break;
      default:
        break;
    }
    this.view.onEvent(event);
  }

  shot(viewport: Viewport): CameraShot {
    const focus = this.focus();
    const { crop = 1 } = this.options;
    const ideal = this.view.shot(focus);
    const wide = { ...ideal, width: ideal.width * crop, depth: ideal.depth * crop };
    // Tela estreita (celular em pé): em vez de encolher tudo, segue o jogador.
    const freeWidth = viewport.width - viewport.left - viewport.right;
    const minWidth = freeWidth / MIN_PIXELS_PER_UNIT;
    if (wide.width <= minWidth || !focus || this.options.bare) return wide;
    const slack = (wide.width - minWidth) / 2;
    // Com a câmera girada (corrida), a largura da tela corresponde ao eixo y do mundo.
    const axis = Math.abs(Math.sin(wide.yaw)) > 0.7 ? 'y' : 'x';
    return { ...wide, width: minWidth, [axis]: Math.min(wide[axis] + slack, Math.max(wide[axis] - slack, focus[axis])) };
  }

  update(dt: number): void {
    this.clock += dt;
    const { snap } = this;
    if (snap) {
      this.view.update(snap.state, { dt, clock: this.clock, time: snap.time, players: snap.players });
      for (const p of snap.players) this.pose(p, dt);
      const mood = this.view.mood();
      if (mood) this.sky.tint(mood[0], mood[1], this.view.look);
    }
    this.fx.update(dt);
    const shot = this.view.shot(this.focus());
    this.sky.follow(shot.x, shot.y, Math.min(24, Math.max(shot.width, shot.depth) * 0.62 + 2));
  }

  dispose(): void {
    this.view.dispose();
    this.fx.dispose();
    this.sky.dispose();
    for (const actor of this.actors.values()) {
      disposeTree(actor.ground);
      if (actor.arrow) disposeTree(actor.arrow);
      actor.label.material.dispose();
    }
  }

  // ------------------------------------------------------------- personagens

  private addActor(member: CastMember): void {
    const color = seatColor(member.color);
    const isMine = this.options.mine.includes(member.id);
    const rig = new CharacterRig(member.loadout, color);

    const ground = new Group();
    const ring = new Mesh(
      new RingGeometry(isMine ? 0.66 : 0.68, isMine ? 0.86 : 0.78, 32),
      new MeshBasicMaterial({ color, transparent: true, opacity: isMine ? 0.95 : 0.7, depthWrite: false, toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ground.add(ring);
    if (this.options.quality.shadow === 0) {
      const blob = new Mesh(new CircleGeometry(0.6, 20), new MeshBasicMaterial({ color: '#2f0f38', transparent: true, opacity: 0.3, depthWrite: false }));
      blob.rotation.x = -Math.PI / 2;
      ground.add(blob);
    }

    // Com dois jogadores no mesmo aparelho, "VOCÊ" não diria qual é qual.
    const alone = isMine && this.options.mine.length === 1;
    const label = textSprite(alone ? 'VOCÊ' : member.name, isMine ? '#ffffff' : color, isMine ? 0.62 : 0.5);
    label.visible = !this.options.bare;
    let arrow: Mesh | null = null;
    if (isMine && !this.options.bare) {
      arrow = new Mesh(new ConeGeometry(0.26, 0.42, 4), new MeshBasicMaterial({ color, toneMapped: false }));
      arrow.rotation.x = Math.PI;
    }
    this.scene.add(rig.root, ground, label);
    if (arrow) this.scene.add(arrow);
    this.actors.set(member.id, { member, rig, ground, label, arrow, trailIn: 0 });
  }

  private pose(p: PlayerSnap, dt: number): void {
    const actor = this.actors.get(p.id);
    if (!actor) return;
    const { rig, ground, label, arrow } = actor;
    const shown = p.status !== 'out';
    rig.root.visible = shown;
    label.visible = shown && !this.options.bare;
    ground.visible = shown && p.status !== 'falling' && p.z > -0.05;
    if (arrow) arrow.visible = shown;
    if (!shown) return;

    const pose = this.readPose(p);
    rig.update(pose, dt);
    ground.position.set(p.x, this.view.floorAt(p.x, p.y) + 0.03, p.y);
    ground.scale.setScalar(Math.max(0.55, 1 - Math.max(0, p.z) * 0.22));
    label.position.set(p.x, p.z + LABEL_HEIGHT, p.y);
    if (arrow) {
      arrow.position.set(p.x, p.z + LABEL_HEIGHT + 1.15 + Math.sin(this.clock * 6) * 0.12, p.y);
      arrow.rotation.y = this.clock * 2.4;
    }

    if (pose.speed > 3 && p.status === 'active') {
      actor.trailIn -= dt;
      if (actor.trailIn <= 0) {
        actor.trailIn = actor.member.loadout.trail === 'poeira' ? 0.16 : 0.05;
        this.fx.trail(actor.member.loadout.trail, p.x, p.y, Math.max(0, p.z), this.clock);
      }
    }
  }

  private readPose(p: PlayerSnap): RigPose {
    const speed = Math.hypot(p.vx, p.vy);
    const base = { x: p.x, y: p.y, z: p.z, face: p.face, speed };
    if (this.winners.has(p.id) || p.status === 'done') return { ...base, face: this.towardCamera(), action: 'cheer', mood: 'joy' };
    if (p.status === 'falling') return { ...base, action: 'fall', mood: 'scared' };
    if (p.stun > 0) return { ...base, action: p.z > 0.05 ? 'tumble' : 'idle', mood: 'ouch' };
    if (p.dash > 0 || p.lunging) return { ...base, action: 'dash', mood: 'ok' };
    return { ...base, action: speed > 0.7 ? 'run' : 'idle', mood: 'ok' };
  }

  /** Ângulo (da simulação) que vira o rosto para quem está assistindo. */
  private towardCamera(): number {
    return this.view.shot(this.focus()).yaw + Math.PI / 2;
  }

  /** Quem a câmera acompanha: o jogador desta tela; se saiu, quem está na frente. */
  private focus(): Vec | null {
    const players = this.snap?.players;
    if (!players || players.length === 0) return null;
    const mine = players.find((p) => this.options.mine.includes(p.id) && p.status !== 'out' && p.status !== 'done');
    if (mine) return mine;
    const alive = players.filter((p) => p.status === 'active');
    if (alive.length === 0) return players[0] ?? null;
    return alive.reduce((best, p) => (p.x > best.x ? p : best));
  }

  private shake(strength: number): void {
    this.options.onShake?.(strength);
  }
}
