import {
  BoxGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, LatheGeometry, MeshStandardMaterial, SphereGeometry, Vector2,
  type BufferGeometry, type CanvasTexture,
} from 'three';
import { Sculpture, mix, warp, wobbleNoise } from './sculpt.ts';
import { paintTexture } from './textures.ts';

/** Peças de cenário usadas em mais de um minigame. */

const PUFF = new IcosahedronGeometry(1, 2);

/** Nuvem fofa: um punhado de bolas achatadas embaixo. */
export function addCloud(s: Sculpture, x: number, y: number, z: number, size: number, light = '#ffffff', shade = '#d9ecf7'): void {
  const lumps = [[0, 0, 0, 1], [0.95, -0.12, 0.15, 0.72], [-0.95, -0.1, -0.1, 0.78], [0.4, 0.42, -0.2, 0.68], [-0.45, 0.3, 0.25, 0.6], [1.65, -0.24, 0, 0.42]] as const;
  for (const [lx, ly, lz, r] of lumps) {
    s.add(PUFF, (p) => mix(shade, light, p.y * 0.7 + 0.6), { at: [x + lx * size, y + ly * size, z + lz * size], scale: [r * size, r * size * 0.78, r * size] });
  }
}

/** Morro arredondado à moda do Pão de Açúcar. */
export function addHill(s: Sculpture, x: number, y: number, z: number, radius: number, height: number, color: string, haze: string): void {
  const profile = [[radius, 0], [radius * 0.92, height * 0.3], [radius * 0.7, height * 0.66], [radius * 0.42, height * 0.9], [radius * 0.16, height * 0.99], [0, height]];
  const hill = warp(new LatheGeometry(profile.map(([r, h]) => new Vector2(r, h)), 22), (p) => {
    const lump = 1 + wobbleNoise(p.x / radius, p.y / height, p.z / radius) * 0.22;
    p.x *= lump;
    p.z *= lump;
  });
  s.add(hill, (p) => mix(haze, color, p.y / height), { at: [x, y, z] });
}

export function addPalm(s: Sculpture, x: number, y: number, z: number, height: number, lean: number, turn = 0): void {
  const segments = 7;
  const dx = Math.cos(turn) * lean;
  const dz = Math.sin(turn) * lean;
  for (let i = 0; i < segments; i++) {
    const t = i / segments;
    s.add(new CylinderGeometry(0.17 - t * 0.05, 0.23 - t * 0.05, height / segments + 0.05, 8), i % 2 ? '#a8794a' : '#8f623a', {
      at: [x + dx * t * t, y + (t + 0.5 / segments) * height, z + dz * t * t],
      turn: [dz * 0.16 * t, 0, -dx * 0.16 * t],
    });
  }
  const leaf = warp(new BoxGeometry(2.3, 0.05, 0.5, 8, 1, 2), (p) => {
    const t = (p.x + 1.15) / 2.3;
    p.y += Math.sin(t * Math.PI * 0.62) * 0.5 - t * t * 0.95 - Math.abs(p.z) * 0.35;
    p.z *= 1 - t * 0.75;
    p.x += 1.15;
  });
  for (let i = 0; i < 8; i++) {
    s.add(leaf, (p) => mix('#2f8f3a', '#7cc744', p.x / 2.4), { at: [x + dx, y + height, z + dz], turn: [0, (i / 8) * Math.PI * 2 + turn, 0] });
  }
  for (let i = 0; i < 3; i++) {
    s.add(new SphereGeometry(0.16, 8, 6), '#7a4a26', { at: [x + dx + Math.cos(i * 2.1) * 0.2, y + height - 0.16, z + dz + Math.sin(i * 2.1) * 0.2] });
  }
}

export function addUmbrella(s: Sculpture, x: number, y: number, z: number, color: string, lean = 0.12): void {
  s.add(new CylinderGeometry(0.05, 0.05, 2.6, 6), '#fffaf0', { at: [x, y + 1.3, z], turn: [0, 0, lean] });
  const canopy = new ConeGeometry(1.6, 0.75, 12, 1);
  s.add(canopy, (p) => (Math.floor(((Math.atan2(p.x, p.z) + Math.PI) / (Math.PI * 2)) * 12) % 2 ? color : '#fffaf0'), { at: [x - lean * 2.4, y + 2.7, z], turn: [0, 0, lean] });
}

/**
 * Textura de água: a teia de luz do fundo de piscina. Cada pixel compara a
 * distância às duas células mais próximas; onde empatam, a luz se concentra.
 * As distâncias dão a volta na borda, então a textura emenda sem costura.
 */
export function causticsTexture(base: string, light: string, repeat: readonly [number, number]): CanvasTexture {
  return paintTexture(160, 160, (ctx, w, h) => {
    const cells = Array.from({ length: 16 }, (_, i) => {
      const [col, row] = [i % 4, Math.floor(i / 4)];
      return [((col + 0.5 + Math.sin(i * 12.9) * 0.38) * w) / 4, ((row + 0.5 + Math.cos(i * 78.2) * 0.38) * h) / 4] as const;
    });
    const image = ctx.createImageData(w, h);
    const [from, to] = [new Color(base).convertLinearToSRGB(), new Color(light).convertLinearToSRGB()];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let first = Infinity;
        let second = Infinity;
        for (const [cx, cy] of cells) {
          const dx = Math.abs(x - cx);
          const dy = Math.abs(y - cy);
          const d = Math.hypot(Math.min(dx, w - dx), Math.min(dy, h - dy));
          if (d < first) [first, second] = [d, first];
          else if (d < second) second = d;
        }
        const glow = Math.max(0, 1 - (second - first) / 9) ** 2.4 * 0.75;
        const i = (y * w + x) * 4;
        image.data[i] = (from.r + (to.r - from.r) * glow) * 255;
        image.data[i + 1] = (from.g + (to.g - from.g) * glow) * 255;
        image.data[i + 2] = (from.b + (to.b - from.b) * glow) * 255;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }, repeat);
}

export const waterMaterial = (map: CanvasTexture): MeshStandardMaterial => new MeshStandardMaterial({ map, roughness: 0.16, metalness: 0 });

/** Setas em sequência, para esteiras e impulsos. Apontam para +X da peça. */
export function chevronTexture(background: string, arrow: string, repeat: readonly [number, number]): CanvasTexture {
  return paintTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = arrow;
    ctx.beginPath();
    ctx.moveTo(w * 0.2, h * 0.14);
    ctx.lineTo(w * 0.5, h * 0.14);
    ctx.lineTo(w * 0.84, h * 0.5);
    ctx.lineTo(w * 0.5, h * 0.86);
    ctx.lineTo(w * 0.2, h * 0.86);
    ctx.lineTo(w * 0.54, h * 0.5);
    ctx.closePath();
    ctx.fill();
  }, repeat);
}

/** Pedra que segura uma ilha flutuante: raio 1 em cima, afunilando até y = -1. */
export function islandRock(): BufferGeometry {
  return warp(new LatheGeometry([[0, -1], [0.26, -0.86], [0.55, -0.55], [0.84, -0.22], [1, 0]].map(([r, y]) => new Vector2(r, y)), 24), (p) => {
    const lump = 1 + wobbleNoise(p.x * 2, p.y * 3, p.z * 2) * 0.16 * -Math.min(0, p.y * 2);
    p.x *= lump;
    p.z *= lump;
  });
}
