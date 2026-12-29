import { Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ArenaView, type ArenaKit, type ViewFrame } from '../../client/render/arena-view.ts';
import type { CameraShot } from '../../client/render/framing.ts';
import { setMaterial } from '../../client/render/materials.ts';
import { addCloud } from '../../client/render/scenery.ts';
import { Sculpture } from '../../client/render/sculpt.ts';
import type { SkyLook } from '../../client/render/sky.ts';
import type { GameEvent } from '../../core/sim/types.ts';
import type { TreinoLayout } from './logic.ts';

export class TreinoView extends ArenaView<null, TreinoLayout> {
  readonly look: SkyLook = {
    sky: ['#ff9d2e', '#ffd27a', '#ffb547'],
    sun: { color: '#fff0d2', power: 3, from: [-7, 18, 8] },
    ambient: { sky: '#fff0d6', ground: '#ffb35a', power: 0.95 },
  };
  /** Marca no chão que o tutorial manda alcançar; null quando não há. */
  target: { x: number; y: number } | null = null;
  private readonly marker: Mesh;

  constructor(kit: ArenaKit, layout: TreinoLayout) {
    super(kit, layout);
    const { width, height } = layout;
    const s = new Sculpture();
    s.add(new RoundedBoxGeometry(width, 0.9, height, 4, 0.2), '#fff3d9', { at: [width / 2, -0.45, height / 2] });
    s.add(new RoundedBoxGeometry(width - 0.5, 0.9, height - 0.5, 3, 0.1), '#e2264a', { at: [width / 2, -1.2, height / 2] });
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      const edge = t * 2 * (width + height);
      const [x, z] = edge < width ? [edge, 0.28] : edge < width + height ? [width - 0.28, edge - width] : edge < 2 * width + height ? [2 * width + height - edge, height - 0.28] : [0.28, 2 * (width + height) - edge];
      s.add(new SphereGeometry(0.15, 10, 8), i % 2 ? '#ffc71f' : '#e2264a', { at: [x, 0.02, z], scale: [1, 0.6, 1] });
    }
    this.mesh(s.build(), setMaterial);
    const clouds = new Sculpture();
    for (let i = 0; i < 12; i++) {
      const angle = i * 2.4;
      addCloud(clouds, width / 2 + Math.cos(angle) * (12 + i), -9 - (i % 4) * 2, height / 2 - 6 + Math.sin(angle) * (10 + i), 1.8 + (i % 3) * 0.6, '#fff8ea', '#ffd894');
    }
    this.mesh(clouds.build(), setMaterial, { cast: false, receive: false });
    this.marker = this.mesh(new RingGeometry(0.7, 1.05, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#2f9e44', transparent: true, depthWrite: false, toneMapped: false }), { cast: false, receive: false });
  }

  shot(): CameraShot {
    const { width, height } = this.layout;
    return { x: width / 2, y: height / 2, width: width + 1, depth: height + 0.6, headroom: 2, yaw: 0, pitch: 48 };
  }

  update(_state: null, frame: ViewFrame): void {
    this.marker.visible = this.target !== null;
    if (!this.target) return;
    this.marker.position.set(this.target.x, 0.04, this.target.y);
    this.marker.scale.setScalar(1 + Math.sin(frame.clock * 6) * 0.12);
  }

  override onEvent(event: GameEvent): void {
    if (event.k === 'fall') this.fx.dust(event.x, event.y, 8, '#fff8ea', 3);
  }
}
