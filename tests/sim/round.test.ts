import { describe, expect, test } from 'vitest';
import { mirrorOf } from '../helpers/minigame.ts';
import { FLOOR, hold, plainRound, player, press, run, type PlainGame } from '../helpers/plain-game.ts';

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

  test('a previsão continua de onde o servidor estava: mesmos comandos, mesmo caminho', () => {
    const real = plainRound(['a', 'b'], { spawns: [{ x: 5, y: 10 }, { x: 15, y: 10 }] });
    const steer = (round: ReturnType<typeof plainRound>, t: number) => hold(player(round, 'a'), Math.cos(t * 3), Math.sin(t * 3));
    run(real, 0.6, (t) => steer(real, t));
    const mirror = mirrorOf(real);
    // Inclui uma investida, que sobe, desce e tem cronômetros próprios.
    for (const round of [real, mirror]) {
      press(player(round, 'a'));
      for (let i = 0; i < 40; i++) {
        steer(round, 0.6 + i / 60);
        if (round === real) round.step(1 / 60);
        else round.foresee(1 / 60);
      }
    }
    const [a, b] = [real, mirror].map((round) => player(round, 'a'));
    expect(Math.hypot((a?.x ?? 0) - (b?.x ?? 9), (a?.y ?? 0) - (b?.y ?? 9))).toBeLessThan(0.05);
    expect(b?.cooldown).toBeCloseTo(a?.cooldown ?? 0, 2);
  });

  test('a previsão é só física: não elimina ninguém nem aplica regra do minigame', () => {
    const real = plainRound(['a', 'b'], { ...ledge, spawns: [{ x: 5, y: 10 }, { x: 5.6, y: 10 }] });
    const mirror = mirrorOf(real);
    hold(player(mirror, 'b'), 1, 0);
    for (let i = 0; i < 180; i++) mirror.foresee(1 / 60);
    expect(player(mirror, 'b').status).toBe('falling');
    expect(mirror.finished).toBe(false);
    expect((mirror.game as PlainGame).touches).toBe(0);
  });

  test('fim da rodada também é copiado: daí em diante os corpos só terminam de parar', () => {
    const real = plainRound(['a', 'b'], { seconds: 1 });
    run(real, 1.1, () => hold(player(real, 'a'), 1, 0));
    const mirror = mirrorOf(real);
    expect(mirror.finished).toBe(true);
    for (let i = 0; i < 60; i++) mirror.foresee(1 / 60);
    expect(Math.abs(player(mirror, 'a').vx)).toBeLessThan(0.05);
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
