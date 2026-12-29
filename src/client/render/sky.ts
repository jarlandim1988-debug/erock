import {
  BackSide, BufferAttribute, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, Object3D, SphereGeometry,
  type Scene,
} from 'three';
import type { Vec3 } from './framing.ts';

/** Clima de um cenário: céu em degradê, sol e luz ambiente. */
export interface SkyLook {
  /** Do alto do céu até abaixo do horizonte. */
  sky: readonly [string, string, string];
  sun: { color: string; power: number; from: Vec3 };
  ambient: { sky: string; ground: string; power: number };
}

export class Sky {
  private readonly dome: Mesh;
  private readonly sun: DirectionalLight;
  private readonly ambient: HemisphereLight;
  private readonly aim = new Object3D();
  private readonly from: Vec3;

  constructor(scene: Scene, look: SkyLook, shadowSize: number) {
    this.dome = new Mesh(gradientDome(look.sky), new MeshBasicMaterial({ vertexColors: true, side: BackSide, depthWrite: false, toneMapped: false }));
    this.dome.renderOrder = -10;
    this.from = look.sun.from;
    this.sun = new DirectionalLight(look.sun.color, look.sun.power);
    this.ambient = new HemisphereLight(look.ambient.sky, look.ambient.ground, look.ambient.power);
    if (shadowSize > 0) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(shadowSize, shadowSize);
      this.sun.shadow.radius = 3;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.03;
    }
    this.sun.target = this.aim;
    scene.add(this.dome, this.sun, this.aim, this.ambient);
  }

  /** Leva o céu e a área de sombra para onde a câmera está olhando. */
  follow(x: number, y: number, reach: number): void {
    this.dome.position.set(x, 0, y);
    this.aim.position.set(x, 0, y);
    this.sun.position.set(x + this.from[0], this.from[1], y + this.from[2]);
    const cam = this.sun.shadow.camera;
    if (Math.abs(cam.right - reach) > 0.5) {
      Object.assign(cam, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 90 });
      cam.updateProjectionMatrix();
    }
  }

  /** Tinge a luz do momento (tempestade, câmera lenta). `t` de 0 a 1. */
  tint(color: string, t: number, look: SkyLook): void {
    this.sun.color.set(look.sun.color).lerp(tintColor.set(color), t);
    this.ambient.color.set(look.ambient.sky).lerp(tintColor, t * 0.8);
  }

  dispose(): void {
    this.dome.geometry.dispose();
    (this.dome.material as MeshBasicMaterial).dispose();
    this.sun.shadow.dispose();
    this.sun.dispose();
  }
}

const tintColor = new Color();

function gradientDome([top, horizon, below]: SkyLook['sky']): SphereGeometry {
  const dome = new SphereGeometry(190, 24, 32);
  const position = dome.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const [a, b, c] = [new Color(top), new Color(horizon), new Color(below)];
  const mixed = new Color();
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) / 190;
    if (h >= 0) mixed.copy(b).lerp(a, Math.min(1, h * 1.7));
    else mixed.copy(b).lerp(c, Math.min(1, -h * 1.5));
    mixed.toArray(colors, i * 3);
  }
  dome.setAttribute('color', new BufferAttribute(colors, 3));
  return dome;
}
