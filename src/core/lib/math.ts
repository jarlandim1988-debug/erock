/** Matemática pequena usada em toda parte. Sem estado, sem dependências. */

export const TAU = Math.PI * 2;

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);

export const clamp01 = (v: number): number => clamp(v, 0, 1);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Aproxima `current` de `target` de forma independente da taxa de quadros.
 * `rate` maior = chega mais rápido (é o "grip" dos pisos: 13 gruda, 1.5 escorrega).
 */
export const approach = (current: number, target: number, rate: number, dt: number): number =>
  target + (current - target) * Math.exp(-rate * dt);

/** Menor diferença entre dois ângulos, em (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

/**
 * Arredonda para 2 casas: encolhe as mensagens de rede sem diferença visível.
 * O `|| 0` troca -0 por 0, que é no que o JSON o transformaria de qualquer jeito.
 */
export const round2 = (v: number): number => Math.round(v * 100) / 100 || 0;

/** Três casas, para cronômetros: preserva em que passo da simulação cada um termina. */
export const round3 = (v: number): number => Math.round(v * 1000) / 1000 || 0;

export interface Vec {
  x: number;
  y: number;
}

/** Vetor unitário; devolve (0,0) para vetor nulo em vez de NaN. */
export function normalize(x: number, y: number): Vec {
  const len = Math.hypot(x, y);
  return len < 1e-6 ? { x: 0, y: 0 } : { x: x / len, y: y / len };
}

/** Limita o vetor ao tamanho 1 (entrada analógica pode vir menor que 1). */
export function clampToUnit(x: number, y: number): Vec {
  const len = Math.hypot(x, y);
  return len <= 1 ? { x, y } : { x: x / len, y: y / len };
}

export const distance = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);
