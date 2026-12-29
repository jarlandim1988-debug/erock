import { NeutralToneMapping, PMREMGenerator, PerspectiveCamera, Vector3, WebGLRenderer, type Scene, type Texture } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Quality } from '../../meta/settings.ts';
import { frameShot, type CameraShot, type Viewport } from './framing.ts';

/** Uma cena que o palco sabe exibir: partida, vitrine de skins, pódio... */
export interface StageScene {
  readonly scene: Scene;
  /** O que a câmera deve mostrar agora. */
  shot(view: Viewport): CameraShot;
  update(dt: number): void;
  dispose(): void;
}

/** Quanto cada nível gasta. `auto` começa na alta e desce se o aparelho não acompanhar. */
export interface QualityLevel {
  name: Exclude<Quality, 'auto'>;
  pixelRatio: number;
  shadow: number;
  particles: number;
}

const LEVELS: readonly QualityLevel[] = [
  { name: 'baixa', pixelRatio: 1, shadow: 0, particles: 0.35 },
  { name: 'media', pixelRatio: 1.5, shadow: 1024, particles: 0.7 },
  { name: 'alta', pixelRatio: 2, shadow: 2048, particles: 1 },
];

const FOV = 34;

/**
 * O palco: um único canvas 3D em tela cheia, atrás da interface.
 * Cuida de tamanho, câmera, tremor e qualidade; o conteúdo vem de StageScene.
 */
export class Stage {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 420);
  /** Faixas em pixels cobertas pela interface: a câmera centraliza no que sobra. */
  readonly insets = { left: 0, right: 0, top: 0, bottom: 0 };
  /** Quadros por segundo, suavizado. */
  fps = 60;
  /** Rotação atual da câmera: os controles usam para saber para onde é "para cima". */
  yaw = 0;

  private readonly renderer: WebGLRenderer;
  private readonly environment: Texture;
  private readonly canvas: HTMLCanvasElement;
  private current: StageScene | null = null;
  private level: QualityLevel = LEVELS[2] as QualityLevel;
  private auto = true;
  private slowFor = 0;
  private shaking = 0;
  private allowShake = true;
  private cut = true;
  private readonly at = new Vector3();
  private readonly look = new Vector3();
  private readonly nextAt = new Vector3();
  private readonly nextLook = new Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    const pmrem = new PMREMGenerator(this.renderer);
    this.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }

  get quality(): QualityLevel {
    return this.level;
  }

  configure(quality: Quality, allowShake: boolean): void {
    this.allowShake = allowShake;
    this.auto = quality === 'auto';
    if (!this.auto) this.level = LEVELS.find((l) => l.name === quality) ?? this.level;
    this.resize();
  }

  /** Troca a cena em exibição e descarta a anterior. */
  show(scene: StageScene | null): void {
    if (scene === this.current) return;
    this.current?.dispose();
    this.current = scene;
    this.cut = true;
    if (scene) {
      scene.scene.environment = this.environment;
      scene.scene.environmentIntensity = 0.32;
    }
  }

  /** Tremor de impacto; `strength` ~0.2 (esbarrão) a ~1 (explosão). */
  kick(strength: number): void {
    if (this.allowShake) this.shaking = Math.min(1.2, Math.max(this.shaking, strength));
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.level.pixelRatio));
    this.renderer.setSize(w, h, false);
  }

  frame(dt: number): void {
    this.watchPerformance(dt);
    if (!this.current) return;
    this.current.update(dt);
    this.moveCamera(this.current, dt);
    this.renderer.render(this.current.scene, this.camera);
  }

  private moveCamera(scene: StageScene, dt: number): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === 0 || height === 0) return;
    const view: Viewport = { width, height, ...this.insets };
    const shot = scene.shot(view);
    const framed = frameShot(shot, view, FOV);
    this.yaw = shot.yaw;

    this.nextAt.set(...framed.position);
    this.nextLook.set(...framed.position).add(new Vector3(...framed.forward).multiplyScalar(20));
    const follow = this.cut ? 1 : 1 - Math.exp(-6 * dt);
    this.cut = false;
    this.at.lerp(this.nextAt, follow);
    this.look.lerp(this.nextLook, follow);

    this.camera.position.copy(this.at);
    this.shaking = Math.max(0, this.shaking - dt * 2.6);
    if (this.shaking > 0) {
      const force = this.shaking ** 2 * 0.7;
      const t = performance.now() / 1000;
      this.camera.position.x += Math.sin(t * 71) * force;
      this.camera.position.y += Math.sin(t * 83 + 1) * force;
    }
    this.camera.lookAt(this.look);
    this.camera.aspect = width / height;
    this.camera.setViewOffset(width, height, -framed.shiftX, -framed.shiftY, width, height);
  }

  /** No automático, desce um nível se passar 2 s abaixo de 40 quadros por segundo. */
  private watchPerformance(dt: number): void {
    if (dt <= 0) return;
    this.fps += (1 / dt - this.fps) * 0.05;
    if (!this.auto || document.hidden) return;
    this.slowFor = this.fps < 40 ? this.slowFor + dt : 0;
    const index = LEVELS.indexOf(this.level);
    if (this.slowFor < 2 || index === 0) return;
    this.slowFor = 0;
    this.level = LEVELS[index - 1] as QualityLevel;
    this.resize();
  }
}
