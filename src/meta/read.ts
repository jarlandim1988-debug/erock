/** Leitura defensiva de JSON salvo: o que vier errado vira o valor padrão, nunca uma exceção. */

export type Loose = Record<string, unknown>;

export function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export const asRecord = (v: unknown): Loose =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : {};

export const asNumber = (v: unknown, fallback: number, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

/** Contador: inteiro, nunca negativo. */
export const asCount = (v: unknown, fallback = 0): number =>
  Math.floor(asNumber(v, fallback, 0, Number.MAX_SAFE_INTEGER));

export const asBoolean = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

export const asString = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);

export const asStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((item): item is string => typeof item === 'string') : [];

export const asChoice = <T extends string>(v: unknown, choices: readonly T[], fallback: T): T =>
  choices.includes(v as T) ? (v as T) : fallback;
