import {
  BufferAttribute, Color, Euler, LatheGeometry, Matrix4, Quaternion, SplineCurve, Vector2, Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Modelagem por código. Um personagem inteiro (corpo, orelhas, granulado...)
 * vira UMA malha com cor por vértice: 8 jogadores custam poucas chamadas de
 * desenho, e não há arquivo de modelo para baixar.
 */

export type Triple = readonly [number, number, number];

/** Cor fixa ou função da posição (antes de encaixar a peça no lugar). */
export type Paint = string | ((p: Vector3) => string);

export interface Placement {
  at?: Triple;
  /** Rotação em radianos (x, y, z). */
  turn?: Triple;
  scale?: Triple | number;
  /** Alinha o eixo Y da peça com esta direção (para espetar coisas numa superfície). */
  along?: Vector3;
}

const UP = new Vector3(0, 1, 0);

export class Sculpture {
  private readonly parts: BufferGeometry[] = [];

  add(geometry: BufferGeometry, paint: Paint, placement: Placement = {}): this {
    const part = geometry.clone();
    paintVertices(part, paint);
    part.deleteAttribute('uv');
    if (!part.index) part.setIndex(Array.from({ length: part.getAttribute('position').count }, (_, i) => i));

    const { at = [0, 0, 0], turn = [0, 0, 0], scale = 1, along } = placement;
    const rotation = new Quaternion().setFromEuler(new Euler(...turn));
    if (along) rotation.premultiply(new Quaternion().setFromUnitVectors(UP, along));
    const size = typeof scale === 'number' ? new Vector3(scale, scale, scale) : new Vector3(...scale);
    part.applyMatrix4(new Matrix4().compose(new Vector3(...at), rotation, size));
    this.parts.push(part);
    return this;
  }

  /** Mesma peça espelhada dos dois lados do corpo (orelhas, asas, botões). */
  addPair(geometry: BufferGeometry, paint: Paint, placement: Placement): this {
    const { at = [0, 0, 0], turn = [0, 0, 0] } = placement;
    this.add(geometry, paint, placement);
    return this.add(geometry, paint, { ...placement, at: [-at[0], at[1], at[2]], turn: [turn[0], -turn[1], -turn[2]] });
  }

  build(): BufferGeometry {
    const merged = mergeGeometries(this.parts);
    if (!merged) throw new Error('Sculpture: peças com atributos incompatíveis');
    merged.computeBoundingSphere();
    return merged;
  }
}

function paintVertices(geometry: BufferGeometry, paint: Paint): void {
  const position = geometry.getAttribute('position');
  const colors = new Float32Array(position.count * 3);
  const color = new Color();
  const p = new Vector3();
  if (typeof paint === 'string') color.set(paint);
  for (let i = 0; i < position.count; i++) {
    if (typeof paint !== 'string') color.set(paint(p.fromBufferAttribute(position, i)));
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
}

/** Move cada vértice por uma função e refaz a iluminação da superfície. */
export function warp<G extends BufferGeometry>(geometry: G, move: (p: Vector3) => void): G {
  const position = geometry.getAttribute('position');
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    move(p.fromBufferAttribute(position, i));
    position.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Silhueta lisa de um sólido de revolução: pares [raio, altura], de baixo para cima. */
export class Silhouette {
  readonly points: Vector2[];

  constructor(outline: readonly (readonly [number, number])[], detail = 5) {
    const curve = new SplineCurve(outline.map(([r, y]) => new Vector2(r, y)));
    this.points = curve.getPoints((outline.length - 1) * detail).map((p) => new Vector2(Math.max(0, p.x), p.y));
  }

  /** Corpo inteiro. A frente é +Z; a emenda da volta fica nas costas, longe do rosto. */
  body(segments = 28): LatheGeometry {
    return new LatheGeometry(this.points, segments, Math.PI);
  }

  /** Recorte frontal ligeiramente à frente do corpo: é onde o rosto é colado. */
  patch(centerY: number, height: number, lift = 0.012): LatheGeometry {
    const rows = 10;
    const points = Array.from({ length: rows + 1 }, (_, i) => {
      const y = centerY - height / 2 + (height * i) / rows;
      return new Vector2(this.radiusAt(y) + lift, y);
    });
    const width = height / Math.max(0.2, this.radiusAt(centerY));
    return new LatheGeometry(points, 14, -width / 2, width);
  }

  radiusAt(y: number): number {
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1] as Vector2;
      const b = this.points[i] as Vector2;
      if (y <= b.y) return a.x + (b.x - a.x) * Math.min(1, Math.max(0, (y - a.y) / Math.max(1e-5, b.y - a.y)));
    }
    return 0;
  }

  /** Ponto na superfície: `angle` 0 = frente, positivo = lado direito (+X). */
  at(angle: number, y: number): { at: Triple; along: Vector3 } {
    const r = this.radiusAt(y);
    const slope = (this.radiusAt(y + 0.03) - this.radiusAt(y - 0.03)) / 0.06;
    const along = new Vector3(Math.sin(angle), -slope, Math.cos(angle)).normalize();
    return { at: [Math.sin(angle) * r, y, Math.cos(angle) * r], along };
  }
}

/** Ruído barato e fixo, para textura orgânica sem Math.random. */
export const wobbleNoise = (x: number, y: number, z: number): number =>
  Math.sin(x * 5.1 + 1.3) * Math.sin(y * 4.7 + 2.1) * Math.sin(z * 5.6 + 0.7);

/** Mistura duas cores em hexadecimal. */
const mixA = new Color();
const mixB = new Color();
export const mix = (a: string, b: string, t: number): string =>
  `#${mixA.set(a).lerp(mixB.set(b), Math.min(1, Math.max(0, t))).getHexString()}`;
