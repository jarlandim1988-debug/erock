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

/**
 * Troca uma verdade velha por uma nova sem salto. `now` é o estado certo de
 * agora; `from` e `to` são o que a tela mostrava e o que deveria mostrar no
 * instante da troca. Com `k` indo de 1 a 0, a diferença some aos poucos.
 * Segue as mesmas regras de `interpolate`.
 */
export function carry<T>(now: T, from: T, to: T, k: number): T {
  return shift(now, from, to, k) as T;
}

function shift(now: unknown, from: unknown, to: unknown, k: number): unknown {
  if (typeof now === 'number') return typeof from === 'number' && typeof to === 'number' ? now + (from - to) * k : now;
  if (!isTree(now) || !isTree(from) || !isTree(to)) return now;
  if (Array.isArray(now)) {
    if (!Array.isArray(from) || !Array.isArray(to)) return now;
    if (now.some(hasId)) {
      const [before, after] = [from, to].map((list) => new Map(list.filter(hasId).map((item) => [item.id, item])));
      return now.map((item) => (hasId(item) ? shift(item, before?.get(item.id), after?.get(item.id), k) : item));
    }
    return now.length === from.length && now.length === to.length ? now.map((item, i) => shift(item, from[i], to[i], k)) : now;
  }
  const [a, b] = [from as Record<string, unknown>, to as Record<string, unknown>];
  return Object.fromEntries(Object.entries(now).map(([key, value]) => [key, key === 'id' ? value : shift(value, a[key], b[key], k)]));
}

const isTree = (v: unknown): v is object => typeof v === 'object' && v !== null;

const hasId = (item: unknown): item is { id: string | number } =>
  typeof item === 'object' && item !== null && 'id' in item;
