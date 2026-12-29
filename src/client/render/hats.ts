import {
  CatmullRomCurve3, ConeGeometry, CylinderGeometry, ExtrudeGeometry, LatheGeometry, Shape, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { HatId } from '../../meta/catalog.ts';
import { Sculpture, mix, warp } from './sculpt.ts';

/** Chapéus em 3D: origem no alto da cabeça, desenhados para uma cabeça de raio 0.56, frente em +Z. */
type HatRecipe = (s: Sculpture) => void;

const RECIPES: Record<Exclude<HatId, 'sem-chapeu'>, HatRecipe> = {
  bone: (s) => {
    s.add(new SphereGeometry(0.56, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#f2385a', { at: [0, -0.16, 0], scale: [1, 0.86, 1] });
    s.add(new TorusGeometry(0.55, 0.035, 6, 28), '#c81f45', { at: [0, -0.15, 0], turn: [Math.PI / 2, 0, 0] });
    // Aba de lado: virada para trás, sumiria para quem olha de frente.
    const brim = warp(new CylinderGeometry(0.42, 0.42, 0.06, 24), (p) => {
      p.y -= p.x * p.x * 0.3;
    });
    s.add(brim, '#c81f45', { at: [0.5, -0.1, 0.18], turn: [0, 1.22, 0], scale: [1, 1, 1] });
    s.add(new SphereGeometry(0.06, 10, 8), '#fffaf0', { at: [0, 0.33, 0] });
  },

  festa: (s) => {
    s.add(new ConeGeometry(0.34, 0.86, 22, 8), (p) => (Math.sin(p.y * 17 + Math.atan2(p.x, p.z)) > 0 ? '#17c3cf' : '#ffc71f'), {
      at: [0.06, 0.34, 0], turn: [0, 0, -0.14],
    });
    s.add(new SphereGeometry(0.12, 12, 9), '#ff8ccb', { at: [0.13, 0.79, 0] });
  },

  chinelo: (s) => {
    const sole = warp(new CylinderGeometry(0.3, 0.3, 0.1, 26), (p) => {
      p.z *= 2.1;
      p.x *= 1 - Math.max(0, -p.z) * 0.24;
    });
    s.add(sole, '#2b7de9', { at: [0, 0.0, 0.02], turn: [0.1, 0.5, 0.06] });
    s.add(sole, '#fffaf0', { at: [0, 0.075, 0.02], turn: [0.1, 0.5, 0.06], scale: [0.94, 0.6, 0.96] });
    const strap = (x: number): BufferGeometry =>
      new TubeGeometry(new CatmullRomCurve3([new Vector3(0, 0.1, 0.36), new Vector3(x * 0.6, 0.26, 0.14), new Vector3(x, 0.08, -0.14)]), 10, 0.045, 7);
    for (const x of [0.26, -0.26]) s.add(strap(x), '#ffc71f', { turn: [0.1, 0.5, 0.06] });
  },

  panela: (s) => {
    const pot = new LatheGeometry([[0.62, -0.22], [0.64, -0.18], [0.6, -0.12], [0.57, 0.3], [0.5, 0.36], [0, 0.37]].map(([x, y]) => new Vector2(x, y)), 30);
    s.add(pot, (p) => (p.y < -0.12 ? '#8f99a6' : '#c3ccd6'));
    s.add(new RoundedBoxGeometry(0.62, 0.1, 0.15, 3, 0.045), '#3a2a22', { at: [0.9, 0.16, 0] });
    s.add(new SphereGeometry(0.07, 10, 8), '#8f99a6', { at: [0, 0.38, 0] });
  },

  cone: (s) => {
    s.add(new RoundedBoxGeometry(1.0, 0.09, 1.0, 3, 0.04), '#e2580c', { at: [0, -0.06, 0] });
    s.add(new CylinderGeometry(0.07, 0.36, 0.92, 24, 9), (p) => (p.y > -0.08 && p.y < 0.2 ? '#fffaf0' : '#ff7a1a'), { at: [0, 0.42, 0] });
  },

  laranja: (s) => {
    const peel = warp(new SphereGeometry(0.31, 22, 16), (p) => {
      p.multiplyScalar(1 + Math.sin(p.x * 60) * Math.sin(p.y * 60) * Math.sin(p.z * 60) * 0.02);
    });
    s.add(peel, (p) => mix('#f27a0c', '#ffa53a', (p.y + 0.3) * 1.4), { at: [0, 0.26, 0] });
    s.add(new CylinderGeometry(0.02, 0.025, 0.1, 6), '#5d3a22', { at: [0, 0.6, 0] });
    const leaf = warp(new SphereGeometry(0.16, 12, 8), (p) => {
      p.y = p.y * 0.12 + p.x * p.x * 1.2;
      p.z *= 0.55;
    });
    s.add(leaf, '#4fb23c', { at: [0.16, 0.6, 0], turn: [0, 0.4, 0.15] });
  },

  cangaceiro: (s) => {
    s.add(new SphereGeometry(0.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#8a4d1c', { at: [0, -0.12, 0], scale: [1, 0.75, 1] });
    // Meia-lua dobrada para cima na frente e atrás.
    const moon = new Shape();
    moon.moveTo(-0.92, -0.06);
    moon.quadraticCurveTo(0, 1.02, 0.92, -0.06);
    moon.quadraticCurveTo(0, -0.34, -0.92, -0.06);
    const flap = new ExtrudeGeometry(moon, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 18 });
    s.add(flap, '#a8662c', { at: [0, 0, 0.36], turn: [0.12, 0, 0] });
    s.add(flap, '#8a4d1c', { at: [0, 0, -0.42], turn: [-0.12, 0, 0] });
    const star = new Shape();
    for (let i = 0; i < 10; i++) {
      const reach = i % 2 ? 0.055 : 0.13;
      const angle = Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) star.moveTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
      else star.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
    }
    const badge = new ExtrudeGeometry(star, { depth: 0.03, bevelEnabled: false });
    for (const [x, y] of [[-0.4, 0.1], [0, 0.27], [0.4, 0.1]] as const) s.add(badge, '#ffc71f', { at: [x, y, 0.45], turn: [0.12, 0, 0] });
  },

  coroa: (s) => {
    s.add(new CylinderGeometry(0.54, 0.5, 0.3, 30, 1), '#f7b500', { at: [0, 0.02, 0] });
    s.add(new SphereGeometry(0.46, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#b3123a', { at: [0, 0.14, 0], scale: [1, 0.5, 1] });
    s.add(new TorusGeometry(0.52, 0.055, 8, 30), '#d98f00', { at: [0, -0.12, 0], turn: [Math.PI / 2, 0, 0] });
    const gems = ['#f2385a', '#17c3cf', '#25b562'];
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const [x, z] = [Math.sin(angle), Math.cos(angle)];
      s.add(new ConeGeometry(0.17, 0.42, 8), '#f7b500', { at: [x * 0.5, 0.34, z * 0.5] });
      s.add(new SphereGeometry(0.075, 10, 8), '#ffe08a', { at: [x * 0.5, 0.56, z * 0.5] });
      s.add(new SphereGeometry(0.06, 10, 8), gems[i % 3] as string, { at: [x * 0.53, 0.02, z * 0.53] });
    }
  },
};

const built = new Map<string, BufferGeometry>();

/** Malha do chapéu, ou null para "sem chapéu". */
export function hatGeometry(id: string): BufferGeometry | null {
  if (!(id in RECIPES)) return null;
  let geometry = built.get(id);
  if (!geometry) {
    const s = new Sculpture();
    RECIPES[id as keyof typeof RECIPES](s);
    built.set(id, (geometry = s.build()));
  }
  return geometry;
}
