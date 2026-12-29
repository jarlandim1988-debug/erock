/**
 * Mede o ritmo dos minigames jogando centenas de rodadas só com bots, sem tela.
 * Use depois de mexer em regra ou em tuning.ts:  npm run balance
 */
import { BotDriver } from '../src/core/bots/driver.ts';
import { Rng } from '../src/core/lib/rng.ts';
import { Round } from '../src/core/minigame/round.ts';
import { TICK } from '../src/core/sim/tuning.ts';
import { MINIGAMES } from '../src/minigames/catalog.ts';

const ROUNDS = Number(process.argv[2] ?? 60);
const percentile = (sorted: number[], p: number): number => sorted[Math.floor((sorted.length - 1) * p)] ?? 0;

const rows: Record<string, string | number>[] = [];
for (const def of MINIGAMES) {
  for (const players of [2, 4, 8]) {
    const seconds: number[] = [];
    const firstOut: number[] = [];
    let timeouts = 0;
    let hits = 0;
    let credited = 0;
    let outs = 0;
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const ids = Array.from({ length: players }, (_, i) => `b${i}`);
      const round = new Round(def, ids, seed * 7919);
      const bots = new BotDriver(ids, new Rng(seed));
      let sawOut = false;
      while (!round.finished) {
        bots.step(round, TICK);
        round.step(TICK);
        for (const e of round.world.drainEvents()) {
          if (e.k === 'hit' && e.by) hits++;
          if (e.k === 'out') {
            outs++;
            if (e.by) credited++;
          }
          if ((e.k === 'out' || e.k === 'finish') && !sawOut) {
            sawOut = true;
            firstOut.push(round.world.time);
          }
        }
      }
      seconds.push(round.world.time);
      if (round.world.time >= def.seconds) timeouts++;
    }
    seconds.sort((a, b) => a - b);
    firstOut.sort((a, b) => a - b);
    rows.push({
      minigame: def.id,
      jogadores: players,
      'duração p10': percentile(seconds, 0.1).toFixed(1),
      mediana: percentile(seconds, 0.5).toFixed(1),
      p90: percentile(seconds, 0.9).toFixed(1),
      '1ª saída/chegada': percentile(firstOut, 0.5).toFixed(1),
      'empurrões/rodada': (hits / ROUNDS).toFixed(1),
      'tombos por empurrão': outs ? `${Math.round((credited / outs) * 100)}%` : '-',
      'fim por tempo': `${Math.round((timeouts / ROUNDS) * 100)}%`,
    });
  }
}
console.table(rows);
