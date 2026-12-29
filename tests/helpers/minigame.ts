import { BotDriver } from '../../src/core/bots/driver.ts';
import { Rng } from '../../src/core/lib/rng.ts';
import type { MinigameDef } from '../../src/core/minigame/minigame.ts';
import { Round } from '../../src/core/minigame/round.ts';
import { TICK } from '../../src/core/sim/tuning.ts';
import type { GameEvent } from '../../src/core/sim/types.ts';

export const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i + 1}`);

/** Joga uma rodada inteira só com bots e devolve o que aconteceu. */
export function playWithBots(def: MinigameDef, players: number, seed: number) {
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
  }
  return { round, events, seconds: ticks * TICK, players: names };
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
