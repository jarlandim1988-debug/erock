import {
  CapsuleGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector3, type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DEFAULT_LOADOUT, type BodyId } from '../../meta/catalog.ts';
import type { FaceStyle } from './faces.ts';
import { INK } from './palette.ts';
import { Sculpture, Silhouette, mix, warp, wobbleNoise, type Paint } from './sculpt.ts';

/**
 * Elenco em 3D. Cada corpo é uma silhueta girada mais detalhes; olha para +Z,
 * tem os pés em y = 0, ~1.3 de largura e ~1.5 de altura.
 */
export interface BodyModel {
  geometry: BufferGeometry;
  /** Superfície que recebe a textura do rosto. */
  face: BufferGeometry;
  faceStyle: FaceStyle;
  /** Onde o chapéu assenta e a largura da cabeça ali. */
  crown: { y: number; r: number };
  feet: string;
}

interface BodyRecipe {
  outline: readonly (readonly [number, number])[];
  paint: Paint;
  /** Deforma o corpo e o rosto juntos (para deixar de ser um sólido perfeito). */
  bend?: (p: Vector3) => void;
  details?: (s: Sculpture, skin: Silhouette) => void;
  face: { y: number; h: number; style: FaceStyle };
  crown: { y: number; r: number };
  feet: string;
}

const ball = (r: number, detail = 14): SphereGeometry => new SphereGeometry(r, detail, Math.round(detail * 0.75));

/** Seção quase quadrada com cantos macios. */
const boxy = (power: number) => (p: Vector3): void => {
  const r = Math.hypot(p.x, p.z);
  if (r < 1e-4) return;
  const c = Math.abs(p.x) / r;
  const s = Math.abs(p.z) / r;
  const k = 1 / (c ** power + s ** power) ** (1 / power);
  p.x *= k;
  p.z *= k;
};

/** Distribui coisas pela superfície, sempre nos mesmos lugares (espiral áurea). */
function scatter(count: number, fromY: number, toY: number, put: (angle: number, y: number, i: number) => void): void {
  for (let i = 0; i < count; i++) put(i * 2.39996, fromY + ((i + 0.5) / count) * (toY - fromY), i);
}

const tube = (points: readonly (readonly [number, number, number])[], radius: number): TubeGeometry =>
  new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 14, radius, 8);

const RECIPES: Record<Exclude<BodyId, 'tv'>, BodyRecipe> = {
  'pao-de-queijo': {
    outline: [[0, 0.12], [0.36, 0.14], [0.63, 0.42], [0.66, 0.74], [0.53, 1.1], [0.27, 1.29], [0, 1.33]],
    bend: (p) => {
      const lump = 1 + wobbleNoise(p.x, p.y, p.z) * 0.1;
      p.x *= lump;
      p.z *= lump;
      p.y *= 1 + wobbleNoise(p.z, p.x, p.y) * 0.03;
    },
    paint: (p) => {
      const toast = wobbleNoise(p.x * 1.9, p.y * 2.1, p.z * 1.9);
      return toast > 0.3 ? mix('#ffcf5a', '#cf7d14', (toast - 0.3) * 2) : mix('#ffd668', '#f3b23a', 1 - p.y / 1.3);
    },
    face: { y: 0.86, h: 0.78, style: 'comum' },
    crown: { y: 1.28, r: 0.6 },
    feet: '#c98217',
  },

  coxinha: {
    outline: [[0, 0.12], [0.38, 0.13], [0.67, 0.38], [0.67, 0.66], [0.47, 1.0], [0.25, 1.3], [0.11, 1.54], [0, 1.74]],
    paint: (p) => mix('#d06a16', '#f59a37', p.y / 1.5 + wobbleNoise(p.x * 2, p.y * 2, p.z * 2) * 0.25),
    details: (s, skin) => {
      const crumb = new IcosahedronGeometry(0.045, 0);
      scatter(64, 0.2, 1.45, (angle, y, i) => {
        // Deixa o rosto limpo.
        const front = Math.abs(((angle + Math.PI) % (Math.PI * 2)) - Math.PI) < 0.75;
        if (front && y > 0.42 && y < 1.2) return;
        s.add(crumb, i % 3 ? '#ffb866' : '#b85a10', skin.at(angle, y));
      });
    },
    face: { y: 0.78, h: 0.76, style: 'comum' },
    crown: { y: 1.4, r: 0.3 },
    feet: '#a94f12',
  },

  brigadeiro: {
    outline: [[0, 0.16], [0.3, 0.2], [0.58, 0.48], [0.63, 0.78], [0.5, 1.12], [0.26, 1.32], [0, 1.37]],
    paint: (p) => mix('#4d2413', '#7d4226', p.y / 1.2),
    details: (s, skin) => {
      const sprinkle = new CapsuleGeometry(0.026, 0.1, 2, 6);
      const colors = ['#ffc71f', '#ff8ccb', '#8fce2e', '#17c3cf', '#fffaf0', '#f2385a'];
      scatter(74, 0.62, 1.34, (angle, y, i) => {
        const front = Math.abs(((angle + Math.PI) % (Math.PI * 2)) - Math.PI) < 0.72;
        if (front && y < 1.2) return;
        const spot = skin.at(angle, y);
        s.add(sprinkle, colors[i % colors.length] as string, { at: spot.at, along: spot.along, turn: [Math.PI / 2, 0, i * 1.7] });
      });
      // Forminha de papel: um cilindro aberto com o raio ondulado.
      const cup = warp(new CylinderGeometry(0.7, 0.5, 0.46, 64, 3, true), (p) => {
        const pleat = 1 + Math.cos(Math.atan2(p.x, p.z) * 16) * 0.045;
        p.x *= pleat;
        p.z *= pleat;
      });
      s.add(cup, (p) => (Math.cos(Math.atan2(p.x, p.z) * 16) > 0 ? '#ff5b78' : '#d92750'), { at: [0, 0.34, 0] });
      s.add(new CylinderGeometry(0.5, 0.5, 0.02, 24), '#b01c40', { at: [0, 0.12, 0] });
    },
    face: { y: 0.93, h: 0.68, style: 'claro' },
    crown: { y: 1.32, r: 0.56 },
    feet: '#5a2c18',
  },

  caramelo: {
    outline: [[0, 0.12], [0.36, 0.13], [0.6, 0.38], [0.56, 0.72], [0.55, 0.98], [0.42, 1.26], [0.19, 1.39], [0, 1.41]],
    paint: (p) => (p.z > 0.2 && p.y < 0.66 && Math.abs(p.x) < 0.36 ? '#f7dcae' : mix('#c97a26', '#e8a24b', p.y)),
    details: (s) => {
      s.addPair(ball(0.2), '#8f4f17', { at: [0.52, 1.02, 0.02], scale: [0.55, 1.5, 0.95], turn: [0, 0, 0.32] });
      s.add(ball(0.24), '#f7dcae', { at: [0, 0.84, 0.5], scale: [1.05, 0.78, 0.9] });
      s.add(ball(0.09), INK, { at: [0, 0.96, 0.7], scale: [1.25, 0.9, 0.8] });
      s.add(ball(0.09), '#f2567a', { at: [0.05, 0.68, 0.66], scale: [0.85, 1.3, 0.45] });
      s.add(new TorusGeometry(0.55, 0.055, 8, 30), '#f2385a', { at: [0, 0.62, 0], turn: [Math.PI / 2, 0, 0] });
      s.add(new CylinderGeometry(0.09, 0.09, 0.03, 16), '#ffc71f', { at: [0, 0.53, 0.6], turn: [Math.PI / 2, 0, 0] });
      s.add(tube([[0, 0.34, -0.5], [0, 0.5, -0.78], [0.06, 0.82, -0.86], [0.12, 1.04, -0.74]], 0.075), '#c97a26');
      s.add(ball(0.09), '#f7dcae', { at: [0.13, 1.08, -0.72] });
    },
    face: { y: 1.08, h: 0.62, style: 'focinho' },
    crown: { y: 1.36, r: 0.5 },
    feet: '#f7dcae',
  },

  capivara: {
    outline: [[0, 0.12], [0.4, 0.13], [0.6, 0.36], [0.6, 0.8], [0.54, 1.12], [0.35, 1.3], [0, 1.34]],
    bend: boxy(3.4),
    paint: (p) => mix('#8a5936', '#bb8453', p.y / 1.2 + wobbleNoise(p.x * 3, p.y * 6, p.z * 3) * 0.2),
    details: (s) => {
      s.addPair(ball(0.12), '#7d5030', { at: [0.36, 1.3, -0.1], scale: [1, 1.05, 0.7] });
      s.addPair(ball(0.065), '#5d3a22', { at: [0.37, 1.3, -0.03], scale: [1, 1, 0.6] });
      s.add(new RoundedBoxGeometry(0.62, 0.46, 0.5, 4, 0.17), '#8d5d39', { at: [0, 0.72, 0.52] });
      s.add(new RoundedBoxGeometry(0.44, 0.16, 0.1, 3, 0.05), '#5d3a22', { at: [0, 0.86, 0.76] });
      s.addPair(ball(0.035), INK, { at: [0.1, 0.88, 0.8] });
      s.add(new RoundedBoxGeometry(0.2, 0.03, 0.04, 2, 0.012), INK, { at: [0, 0.6, 0.77] });
    },
    face: { y: 1.1, h: 0.56, style: 'sonolento' },
    crown: { y: 1.3, r: 0.58 },
    feet: '#5d3a22',
  },

  abacaxi: {
    outline: [[0, 0.12], [0.34, 0.14], [0.6, 0.42], [0.62, 0.78], [0.5, 1.12], [0.27, 1.3], [0, 1.34]],
    paint: (p) => {
      const angle = Math.atan2(p.x, p.z);
      // O miolo do rosto é liso; o resto tem a trama de losangos.
      if (Math.abs(angle) < 0.74 && p.y > 0.46 && p.y < 1.2) return '#ffd257';
      return mix('#f0a11d', '#ffc63d', p.y / 1.2);
    },
    details: (s, skin) => {
      const scale = new ConeGeometry(0.075, 0.09, 4);
      for (let row = 0; row < 9; row++) {
        const count = 14;
        for (let i = 0; i < count; i++) {
          const angle = ((i + (row % 2) / 2) / count) * Math.PI * 2;
          const y = 0.24 + row * 0.122;
          const front = Math.abs(((angle + Math.PI) % (Math.PI * 2)) - Math.PI) < 0.78;
          if (front && y > 0.42 && y < 1.2) continue;
          s.add(scale, row % 2 ? '#d9820f' : '#c96f08', skin.at(angle, y));
        }
      }
      const leaf = warp(new ConeGeometry(0.12, 0.62, 6, 4), (p) => {
        p.z = p.z * 0.35 - ((p.y + 0.31) / 0.62) ** 2 * 0.2;
      });
      for (let ring = 0; ring < 3; ring++) {
        const count = 7 - ring * 2;
        for (let i = 0; i < count; i++) {
          const angle = ((i + ring * 0.5) / count) * Math.PI * 2;
          const lean = 0.75 - ring * 0.3;
          s.add(leaf, ring % 2 ? '#5cc046' : '#3b9a34', {
            at: [Math.sin(angle) * (0.2 - ring * 0.06), 1.46 + ring * 0.13, Math.cos(angle) * (0.2 - ring * 0.06)],
            along: new Vector3(Math.sin(angle) * lean, 1, Math.cos(angle) * lean).normalize(),
          });
        }
      }
    },
    face: { y: 0.85, h: 0.74, style: 'comum' },
    crown: { y: 1.36, r: 0.5 },
    feet: '#3b9a34',
  },

  tucano: {
    outline: [[0, 0.12], [0.34, 0.13], [0.59, 0.4], [0.57, 0.74], [0.48, 1.04], [0.42, 1.28], [0.24, 1.45], [0, 1.49]],
    paint: (p) => {
      const angle = Math.abs(Math.atan2(p.x, p.z));
      if (angle < 0.85 && p.y > 0.56 && p.y < 1.04) return '#fff3d6';
      if (angle < 0.8 && p.y > 0.44 && p.y <= 0.56) return '#f2385a';
      return mix('#221a2e', '#453b55', p.y / 1.4);
    },
    details: (s) => {
      // Bico: elipsoide comprido, curvado para baixo na ponta.
      const beak = warp(new SphereGeometry(1, 22, 14), (p) => {
        const z = (p.z + 1) / 2;
        p.x *= 0.17 * (1 - z * 0.35);
        p.y = p.y * 0.2 * (1 - z * 0.3) - z * z * 0.2;
        p.z = z * 0.98;
      });
      s.add(beak, (p) => (p.z > 0.82 ? INK : p.y > 0.03 - p.z * p.z * 0.2 ? '#ff9a1f' : '#ffc23d'), { at: [0, 1.06, 0.3] });
      const wing = warp(new SphereGeometry(1, 16, 12), (p) => {
        p.x *= 0.11;
        p.z = p.z * 0.26 - (p.y < 0 ? p.y * p.y * 0.14 : 0);
        p.y *= 0.36;
      });
      s.addPair(wing, '#1b1526', { at: [0.57, 0.66, -0.04], turn: [0, 0, 0.14] });
      s.add(new RoundedBoxGeometry(0.34, 0.08, 0.44, 3, 0.035), '#1b1526', { at: [0, 0.32, -0.66], turn: [-0.4, 0, 0] });
      s.add(ball(0.07), '#453b55', { at: [0, 1.5, -0.08], scale: [0.6, 1.5, 1] });
    },
    face: { y: 1.2, h: 0.54, style: 'bico' },
    crown: { y: 1.44, r: 0.46 },
    feet: '#2b7de9',
  },

  onca: {
    outline: [[0, 0.12], [0.38, 0.13], [0.62, 0.38], [0.6, 0.74], [0.56, 1.02], [0.4, 1.27], [0.17, 1.38], [0, 1.4]],
    paint: (p) => (p.z > 0.24 && p.y < 0.62 && Math.abs(p.x) < 0.34 ? '#fff1cf' : mix('#e08c14', '#ffbf46', p.y / 1.2)),
    details: (s, skin) => {
      s.addPair(ball(0.19), '#f0a22a', { at: [0.4, 1.34, -0.04], scale: [1, 1, 0.6] });
      s.addPair(ball(0.11), INK, { at: [0.41, 1.35, 0.05], scale: [1, 1, 0.45] });
      const ring = new TorusGeometry(0.075, 0.026, 6, 12);
      const core = new CylinderGeometry(0.05, 0.05, 0.02, 10);
      scatter(34, 0.26, 1.28, (angle, y) => {
        const front = Math.abs(((angle + Math.PI) % (Math.PI * 2)) - Math.PI) < 0.95;
        if (front && y < 1.2) return;
        const spot = skin.at(angle, y);
        s.add(ring, INK, { at: spot.at, along: spot.along, turn: [Math.PI / 2, 0, 0], scale: [1.15, 1, 0.9] });
        s.add(core, '#b96a0c', spot);
      });
      s.add(ball(0.23), '#fff3d6', { at: [0, 0.8, 0.5], scale: [1.15, 0.72, 0.8] });
      s.add(ball(0.075), '#c2456b', { at: [0, 0.9, 0.68], scale: [1.3, 0.8, 0.7] });
      s.addPair(new ConeGeometry(0.035, 0.1, 6), '#fffaf0', { at: [0.085, 0.66, 0.62], turn: [Math.PI, 0, 0] });
      s.add(tube([[0, 0.3, -0.52], [0, 0.28, -0.84], [0.1, 0.56, -1.0], [0.16, 0.84, -0.88]], 0.07), '#e9a02c');
      s.add(ball(0.1), INK, { at: [0.17, 0.9, -0.85] });
    },
    face: { y: 1.09, h: 0.62, style: 'felino' },
    crown: { y: 1.35, r: 0.52 },
    feet: '#fff1cf',
  },

  et: {
    outline: [[0, 0.1], [0.27, 0.11], [0.35, 0.28], [0.29, 0.46], [0.27, 0.56], [0.4, 0.7], [0.56, 0.92], [0.62, 1.16], [0.56, 1.4], [0.34, 1.58], [0, 1.63]],
    bend: (p) => {
      if (p.y > 0.56) p.x *= 1 + Math.min(1, (p.y - 0.56) * 2.2) * 0.12;
    },
    paint: (p) => mix('#7d5231', '#bd8a5c', p.y / 1.35 + wobbleNoise(p.x * 2, p.y * 3, p.z * 2) * 0.15),
    details: (s) => {
      for (const x of [-0.3, 0, 0.3]) {
        s.add(ball(0.12), '#d3a271', { at: [x, 1.57 - Math.abs(x) * 0.28, 0.06], scale: [0.95, 1.1, 0.95] });
      }
    },
    face: { y: 1.08, h: 0.8, style: 'et' },
    crown: { y: 1.6, r: 0.58 },
    feet: '#6b4527',
  },
};

/** A TV é a única que não nasce de uma silhueta girada: é um caixote com tela. */
function buildTv(): BodyModel {
  const s = new Sculpture();
  s.add(new RoundedBoxGeometry(1.36, 1.1, 0.94, 5, 0.13), (p) => mix('#8d4a26', '#b96d3d', 0.5 + Math.sin(p.y * 38 + Math.sin(p.x * 5) * 1.6) * 0.3), { at: [0, 0.72, 0] });
  s.add(new RoundedBoxGeometry(1.08, 0.78, 0.1, 4, 0.05), '#3a2a22', { at: [0, 0.84, 0.46] });
  s.add(new RoundedBoxGeometry(0.96, 0.66, 0.12, 5, 0.06), '#86ecdb', { at: [0, 0.84, 0.48] });
  s.addPair(new CylinderGeometry(0.055, 0.055, 0.06, 14), '#ffc71f', { at: [0.18, 0.32, 0.49], turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) s.add(new RoundedBoxGeometry(0.7, 0.05, 0.04, 2, 0.015), '#5d2f16', { at: [0, 0.55 + i * 0.14, -0.47] });
  for (const [x, lean] of [[-0.3, 0.55], [0.26, -0.45]] as const) {
    s.add(new CylinderGeometry(0.022, 0.022, 0.62, 8), '#d5dbe3', { at: [x * 0.55, 1.52, -0.12], turn: [0, 0, lean] });
    s.add(ball(0.065), '#f2385a', { at: [x * 0.55 - Math.sin(lean) * 0.31, 1.52 + Math.cos(lean) * 0.31, -0.12] });
  }
  s.add(ball(0.12), '#3a2a22', { at: [0, 1.27, -0.12], scale: [1.2, 0.7, 1] });
  const face = new Silhouette([[0.6, 0], [0.6, 2]]).patch(0.84, 0.6);
  // Achata o recorte curvo para acompanhar a tela.
  warp(face, (p) => {
    p.z = 0.555 + (p.z - 0.6) * 0.1;
    p.x *= 1.1;
  });
  return { geometry: s.build(), face, faceStyle: 'comum', crown: { y: 1.27, r: 0.62 }, feet: '#3a2a22' };
}

function build(recipe: BodyRecipe): BodyModel {
  const skin = new Silhouette(recipe.outline);
  const body = skin.body();
  const face = skin.patch(recipe.face.y, recipe.face.h);
  if (recipe.bend) {
    warp(body, recipe.bend);
    warp(face, recipe.bend);
  }
  const s = new Sculpture().add(body, recipe.paint);
  recipe.details?.(s, skin);
  return { geometry: s.build(), face, faceStyle: recipe.face.style, crown: recipe.crown, feet: recipe.feet };
}

const models = new Map<string, BodyModel>();

/** Modelo de um corpo; construído na primeira vez e reaproveitado por todos. */
export function bodyModel(id: string): BodyModel {
  const known = (id === 'tv' || id in RECIPES ? id : DEFAULT_LOADOUT.body) as BodyId;
  let model = models.get(known);
  if (!model) models.set(known, (model = known === 'tv' ? buildTv() : build(RECIPES[known])));
  return model;
}
