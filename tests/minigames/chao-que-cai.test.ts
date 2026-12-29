import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { chaoQueCai, type ChaoLayout, type ChaoState } from '../../src/minigames/chao-que-cai/logic.ts';
import { player, hold } from '../helpers/plain-game.ts';
import { advance, ids } from '../helpers/minigame.ts';

const stateOf = (round: Round) => round.game.state() as ChaoState;
const layoutOf = (round: Round) => round.game.layout() as ChaoLayout;

const tileAt = (round: Round, x: number, y: number): string => {
  const { cols, size } = layoutOf(round);
  return stateOf(round).tiles[Math.floor(y / size) * cols + Math.floor(x / size)] as string;
};

/** Passa do respiro inicial, em que nada racha. */
const settle = (round: Round) => advance(round, 1);

describe('Chão que Cai', () => {
  test('no primeiro instante nada racha: dá tempo de reagir ao VALENDO', () => {
    const round = new Round(chaoQueCai, ids(4), 1);
    advance(round, 0.8);
    expect(stateOf(round).tiles).not.toMatch(/[a-z.]/);
  });

  test('pisar racha o ladrilho na hora e ele some logo depois', () => {
    const round = new Round(chaoQueCai, ids(4), 1);
    const { x, y } = player(round, 'p1');
    settle(round);
    expect(tileAt(round, x, y)).toBe('#');
    advance(round, 0.1);
    const cracked = tileAt(round, x, y);
    expect(cracked).toMatch(/[a-z]/);
    // A letra diz quanto falta: vai voltando no alfabeto até cair.
    advance(round, 0.3);
    expect(tileAt(round, x, y) < cracked).toBe(true);
    advance(round, 0.7);
    expect(tileAt(round, x, y)).toBe('.');
  });

  test('quem fica parado cai; quem continua andando segue vivo', () => {
    const round = new Round(chaoQueCai, ids(3), 1);
    const runner = player(round, 'p1');
    settle(round);
    let t = 0;
    advance(round, 2.2, () => {
      t += 1 / 60;
      hold(runner, Math.cos(t * 1.6), Math.sin(t * 1.6));
    });
    expect(player(round, 'p2').status).not.toBe('active');
    expect(player(round, 'p3').status).not.toBe('active');
    expect(runner.status).toBe('active');
  });

  test('equilibrar-se na quina de quatro ladrilhos não é um esconderijo', () => {
    const round = new Round(chaoQueCai, ids(3), 1);
    const { size } = layoutOf(round);
    const camper = player(round, 'p1');
    Object.assign(camper, { x: size * 4, y: size * 2 });
    settle(round);
    advance(round, 3);
    expect(camper.status).not.toBe('active');
  });

  test('no começo o ladrilho volta; na reta final, não volta mais', () => {
    const round = new Round(chaoQueCai, ids(4), 1);
    const { x, y } = player(round, 'p1');
    // Todos fora do caminho: só interessa o ladrilho.
    settle(round);
    advance(round, 1.2);
    expect(tileAt(round, x, y)).toBe('.');
    for (const p of round.world.players) Object.assign(p, { status: 'active', z: 50, vz: 0 });
    advance(round, 5, () => round.world.players.forEach((p) => Object.assign(p, { z: 50, vz: 0 })));
    expect(tileAt(round, x, y)).toBe('#');

    round.world.time = 40;
    advance(round, 14, () => round.world.players.forEach((p) => Object.assign(p, { z: 50, vz: 0 })));
    const gone = [...stateOf(round).tiles].filter((c) => c === '.').length;
    expect(gone).toBeGreaterThan(stateOf(round).tiles.length * 0.6);
  });

  test('a arena cresce com o número de jogadores', () => {
    const area = (n: number) => {
      const { width, height } = new Round(chaoQueCai, ids(n), 1).game.arena;
      return width * height;
    };
    expect(area(8)).toBeGreaterThan(area(3));
  });
});
