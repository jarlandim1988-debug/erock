/**
 * Mistura dois estados serializáveis (a = antigo, b = novo) na proporção `t`.
 *
 * É o que deixa o movimento liso mesmo com a rede entregando 30 estados por
 * segundo. Funciona para o estado de QUALQUER minigame, sem código extra, se
 * ele seguir três regras:
 *   1. número = coisa contínua (posição, raio, ângulo que não dá a volta);
 *   2. estado discreto = texto ou booleano (nunca 0/1/2);
 *   3. listas de coisas que nascem e morrem têm `id` em cada item.
 */
export function interpolate<T>(a: T, b: T, t: number): T {
  return mix(a, b, t) as T;
}

function mix(a: unknown, b: unknown, t: number): unknown {
  if (typeof b === 'number') return typeof a === 'number' ? a + (b - a) * t : b;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return b;
  if (Array.isArray(b)) return Array.isArray(a) ? mixList(a, b, t) : b;
  if (Array.isArray(a)) return b;

  const from = a as Record<string, unknown>;
  const to = b as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(to)) out[key] = key === 'id' ? to[key] : mix(from[key], to[key], t);
  return out;
}

function mixList(a: unknown[], b: unknown[], t: number): unknown[] {
  if (b.some(hasId)) {
    const previous = new Map(a.filter(hasId).map((item) => [item.id, item]));
    return b.map((item) => (hasId(item) ? mix(previous.get(item.id) ?? item, item, t) : item));
  }
  return a.length === b.length ? b.map((item, i) => mix(a[i], item, t)) : b;
}

const hasId = (item: unknown): item is { id: string | number } =>
  typeof item === 'object' && item !== null && 'id' in item;
