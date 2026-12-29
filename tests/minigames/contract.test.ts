import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { TUNING } from '../../src/core/sim/tuning.ts';
import { MINIGAMES } from '../../src/minigames/catalog.ts';
import { TICK } from '../../src/core/sim/tuning.ts';
import { difference, ids, mirrorOf, playWithBots } from '../helpers/minigame.ts';

/** Ritmos (velocidade, giro, espera) servem para prever; na tela só aparecem posições e tamanhos. */
const RATES = new Set(['vx', 'vy', 'v', 'to', 'wait', 'spin', 'squeeze', 'speed']);
const visible = ({ state }: { state: unknown }): unknown =>
  JSON.parse(JSON.stringify(state, (key, value: unknown) => (RATES.has(key) ? undefined : value)));

/**
 * Vale para TODO minigame registrado. Ao criar um novo, basta colocá-lo no
 * catálogo: se ele quebrar o contrato (não termina, perde jogador na
 * classificação, manda NaN pela rede...), é aqui que aparece.
 */
describe.each(MINIGAMES.map((def) => [def.id, def] as const))('contrato: %s', (_id, def) => {
  test.each([2, 5, 8])('com %i jogadores, todos nascem em chão firme e sem se sobrepor', (n) => {
    const round = new Round(def, ids(n), 11);
    const list = round.world.players;
    for (const p of list) {
      expect(round.game.surfaceAt(p.x, p.y), `${p.id} nasceu no vazio`).not.toBeNull();
      for (const q of list) {
        if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(TUNING.radius * 2);
      }
    }
  });

  test.each([2, 5, 8])('com %i bots, a rodada termina e classifica cada um exatamente uma vez', (n) => {
    for (const seed of [1, 2, 3]) {
      const { round, players } = playWithBots(def, n, seed);
      expect(round.finished).toBe(true);
      expect(round.ranking().flat().sort()).toEqual([...players].sort());
      expect(round.ranking().every((group) => group.length > 0)).toBe(true);
    }
  });

  test('mapa e estado viajam em JSON sem perder nada (sem NaN, undefined ou classes)', () => {
    const { round } = playWithBots(def, 6, 5);
    const snap = round.snapshot();
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
    expect(JSON.stringify(snap)).not.toContain('null,null');
    const layout = round.game.layout();
    expect(JSON.parse(JSON.stringify(layout))).toEqual(layout);
  });

  test('a mesma semente repete a rodada inteira', () => {
    const a = playWithBots(def, 6, 77);
    const b = playWithBots(def, 6, 77);
    expect(a.seconds).toBe(b.seconds);
    expect(a.round.ranking()).toEqual(b.round.ranking());
  });

  // -------------------------------------------------------- previsão online

  test('a tela consegue refazer o cenário só com o que recebe pela rede', () => {
    let ticks = 0;
    playWithBots(def, 6, 3, (round) => {
      if (ticks++ % 90 !== 0) return;
      const mirror = mirrorOf(round);
      const when = `aos ${round.world.time.toFixed(1)} s`;
      expect(difference(mirror.snapshot().state, round.snapshot().state, true), `estado ${when}`).toBeLessThan(0.6);

      const { width, height } = round.game.arena;
      let wrong = 0;
      let points = 0;
      for (let x = 0.31; x < width; x += 0.83) {
        for (let y = 0.29; y < height; y += 0.79) {
          const [real, seen] = [round.game.surfaceAt(x, y), mirror.game.surfaceAt(x, y)];
          points++;
          if ((real === null) !== (seen === null) || (real && difference(real, seen) > 0.3)) wrong++;
        }
      }
      // A beirada pode divergir: a posição viaja arredondada em centésimos.
      expect(wrong / points, `chão ${when}`).toBeLessThan(0.02);
      expect(difference(mirror.game.obstacles(), round.game.obstacles()), `obstáculos ${when}`).toBeLessThan(0.6);
    });
  });

  test('prever 150 ms à frente acerta muito mais do que mostrar o último estado recebido', () => {
    const AHEAD = 9;
    const total = { players: 0, playersStale: 0, scenery: 0, sceneryStale: 0 };
    for (const seed of [2, 6]) {
      const waiting: { at: number; mirror: Round; before: ReturnType<Round['snapshot']> }[] = [];
      let ticks = 0;
      playWithBots(def, 6, seed, (round) => {
        ticks++;
        if (ticks % 7 === 0 && !round.finished) {
          const mirror = mirrorOf(round);
          for (let i = 0; i < AHEAD; i++) mirror.foresee(TICK);
          waiting.push({ at: ticks + AHEAD, mirror, before: round.snapshot() });
        }
        while (waiting[0] && waiting[0].at <= ticks) {
          const { at, mirror, before } = waiting.shift() as (typeof waiting)[number];
          if (at !== ticks || round.finished) continue;
          const now = round.snapshot();
          const guess = mirror.snapshot();
          total.scenery += difference(visible(guess), visible(now));
          total.sceneryStale += difference(visible(before), visible(now));
          now.players.forEach((p, i) => {
            const [old, next] = [before.players[i], guess.players[i]];
            if (p.status !== 'active' || old?.status !== 'active' || !next) return;
            total.players += Math.hypot(p.x - next.x, p.y - next.y);
            total.playersStale += Math.hypot(p.x - old.x, p.y - old.y);
          });
        }
      });
    }
    expect(total.players / total.playersStale, 'jogadores').toBeLessThan(0.35);
    if (total.sceneryStale > 1) expect(total.scenery / total.sceneryStale, 'cenário').toBeLessThan(0.3);
  });

  test('o anúncio cabe em uma frase curta', () => {
    expect(def.name.length).toBeGreaterThan(0);
    expect(def.rule.length).toBeLessThanOrEqual(70);
    expect(def.hint.length).toBeLessThanOrEqual(80);
  });
});

test('os ids do catálogo são únicos', () => {
  const all = MINIGAMES.map((def) => def.id);
  expect(new Set(all).size).toBe(all.length);
});
