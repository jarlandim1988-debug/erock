import { BotDriver } from '../../src/core/bots/driver.ts';
import { Rng } from '../../src/core/lib/rng.ts';
import type { MinigameDef } from '../../src/core/minigame/minigame.ts';
import { Round } from '../../src/core/minigame/round.ts';
import { TICK } from '../../src/core/sim/tuning.ts';
import type { GameEvent } from '../../src/core/sim/types.ts';

export const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** Joga uma rodada inteira só com bots e devolve o que aconteceu. `each` roda depois de cada passo. */
export function playWithBots(def: MinigameDef, players: number, seed: number, each?: (round: Round) => void) {
  const names = ids(players);
  const round = new Round(def, names, seed);
  const bots = new BotDriver(names, new Rng(seed + 1));
  const events: GameEvent[] = [];
  const maxTicks = Math.ceil(def.seconds / TICK) + 5;
  let ticks = 0;
  while (!round.finished && ticks < maxTicks) {
    bots.step(round, TICK);
    round.step(TICK);
    events.push(...round.world.drainEvents());
    ticks++;
    each?.(round);
  }
  return { round, events, seconds: ticks * TICK, players: names };
}

/** Uma cópia feita só com o que passa pela rede, como a que a tela usa para prever. */
export function mirrorOf(round: Round): Round {
  const mirror = new Round(round.def, round.world.players.map((p) => p.id), 999);
  mirror.restore(JSON.parse(JSON.stringify(round.snapshot())), JSON.parse(JSON.stringify(round.game.layout())));
  return mirror;
}

/** Texto que é mapa (um caractere por ladrilho), e não rótulo. */
const isMap = (text: string): boolean => /^[#.a-zA-E]{20,}$/.test(text);

/** Letras são uma escala (quanto falta para cair ou voltar): só trocar de situação conta como erro. */
const letterGap = (a = '.', b = '.'): number => (kindOf(a) === kindOf(b) ? 0 : 1);
const kindOf = (letter: string): string => (letter === '#' ? '#' : letter >= 'a' ? 'x' : '.');

/**
 * Quanto dois estados diferem: soma das diferenças entre números, mais a dos
 * mapas de ladrilhos. Itens de lista são comparados pelo `id`. Rótulos (modo,
 * dono da bomba, vidas) mudam de surpresa e só contam com `labels`.
 */
export function difference(a: unknown, b: unknown, labels = false): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (typeof a === 'string' && typeof b === 'string' && isMap(a) && isMap(b)) {
    return [...b].reduce((sum, letter, i) => sum + letterGap(a[i], letter), 0);
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const key = (item: unknown, i: number): unknown => (item as { id?: unknown } | null)?.id ?? i;
    const known = new Map(a.map((item, i) => [key(item, i), item]));
    return b.reduce((sum: number, item, i) => sum + (known.has(key(item, i)) ? difference(known.get(key(item, i)), item, labels) : 0), 0);
  }
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null) {
    return Object.keys(b).reduce((sum, k) => sum + difference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], labels), 0);
  }
  return a === b || !labels ? 0 : 1;
}

/** Avança sem bots: cada um só faz o que o teste mandar. */
export function advance(round: Round, seconds: number, each?: () => void): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    each?.();
    round.step(TICK);
    events.push(...round.world.drainEvents());
  }
  return events;
}
