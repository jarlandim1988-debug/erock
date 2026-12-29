import { describe, expect, test } from 'vitest';
import { FLOOR, hold, plainRound, player, run } from '../helpers/plain-game.ts';

const ledge = { ground: (x: number) => (x < 7 ? FLOOR : null) };
const column = [{ x: 5, y: 4 }, { x: 5, y: 8 }, { x: 5, y: 12 }, { x: 5, y: 16 }];

describe('Round (loop base de qualquer minigame)', () => {
  test('termina quando sobra um, e a classificação é a ordem inversa das quedas', () => {
    const round = plainRound(['a', 'b', 'c'], { ...ledge, spawns: column });
    hold(player(round, 'b'), 1, 0);
    run(round, 1.5);
    expect(round.finished).toBe(false);
    hold(player(round, 'c'), 1, 0);
    run(round, 1.5);
    expect(round.finished).toBe(true);
    expect(round.ranking()).toEqual([['a'], ['c'], ['b']]);
  });

  test('quem cai no mesmo instante empata', () => {
    const round = plainRound(['a', 'b', 'c'], { ...ledge, spawns: column });
    hold(player(round, 'b'), 1, 0);
    hold(player(round, 'c'), 1, 0);
    run(round, 2);
    expect(round.ranking()).toEqual([['a'], ['b', 'c']]);
  });

  test('o tempo limite encerra a rodada com os sobreviventes empatados em primeiro', () => {
    const round = plainRound(['a', 'b'], { seconds: 2 });
    run(round, 1.9);
    expect(round.finished).toBe(false);
    run(round, 0.2);
    expect(round.finished).toBe(true);
    expect(round.ranking()).toEqual([['a', 'b']]);
  });

  test('depois do fim ninguém mais é eliminado (o vencedor pode comemorar em paz)', () => {
    const round = plainRound(['a', 'b'], { ...ledge, spawns: column });
    hold(player(round, 'b'), 1, 0);
    run(round, 1.5);
    expect(round.finished).toBe(true);
    hold(player(round, 'a'), 1, 0);
    run(round, 3);
    expect(round.ranking()).toEqual([['a'], ['b']]);
  });

  test('mesma semente e mesmas entradas dão exatamente o mesmo resultado', () => {
    const play = () => {
      const round = plainRound(['a', 'b', 'c']);
      run(round, 1, (t) => hold(player(round, 'a'), Math.cos(t * 5), Math.sin(t * 5)));
      return JSON.stringify(round.snapshot());
    };
    expect(play()).toBe(play());
  });

  test('o estado enviado pela rede sobrevive a JSON sem perder nada', () => {
    const round = plainRound(['a', 'b']);
    run(round, 0.5);
    const snap = round.snapshot();
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
    expect(snap.players.map((p) => p.id)).toEqual(['a', 'b']);
    expect(snap.left).toBeCloseTo(59.5, 1);
  });
});
