import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { TUNING } from '../../src/core/sim/tuning.ts';
import { MINIGAMES } from '../../src/minigames/catalog.ts';
import { ids, playWithBots } from '../helpers/minigame.ts';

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
