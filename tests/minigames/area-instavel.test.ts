import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { areaInstavel, type AreaState } from '../../src/minigames/area-instavel/logic.ts';
import { player } from '../helpers/plain-game.ts';
import { advance, ids } from '../helpers/minigame.ts';

const stateOf = (round: Round) => round.game.state() as AreaState;

/** Mantém todo mundo colado no centro da área, para observar só a área. */
const pinToCenter = (round: Round) => () => {
  const { x, y } = stateOf(round);
  round.world.players.forEach((p, i) => Object.assign(p, { x: x + i * 0.01, y, vx: 0, vy: 0, z: 0, vz: 0 }));
};

describe('Área Instável', () => {
  test('sair da área é cair', () => {
    const round = new Round(areaInstavel, ids(3), 2);
    Object.assign(player(round, 'p1'), { x: 0.5, y: 0.5 });
    advance(round, 1.5);
    expect(player(round, 'p1').status).toBe('out');
  });

  test('a área anda, gira e encolhe ao longo da rodada', () => {
    const round = new Round(areaInstavel, ids(3), 2);
    const start = stateOf(round);
    const traveled = { x: 0, y: 0 };
    let turned = 0;
    let last = start;
    advance(round, 35, () => {
      pinToCenter(round)();
      const now = stateOf(round);
      traveled.x += Math.abs(now.x - last.x);
      traveled.y += Math.abs(now.y - last.y);
      turned += Math.abs(now.angle - last.angle);
      last = now;
    });
    expect(traveled.x).toBeGreaterThan(2);
    expect(traveled.y).toBeGreaterThan(1);
    expect(turned).toBeGreaterThan(2);
    expect(last.r).toBeLessThan(start.r * 0.75);
  });

  test('avisa cada mudança com um texto grande', () => {
    const round = new Round(areaInstavel, ids(3), 2);
    const says = advance(round, 25, pinToCenter(round)).filter((e) => e.k === 'say');
    expect(says.length).toBeGreaterThanOrEqual(3);
  });

  test('quando a área anda, leva junto quem está parado', () => {
    const round = new Round(areaInstavel, ids(2), 2);
    // Dentro da área o chão tem a velocidade dela.
    let checked = false;
    advance(round, 30, () => {
      const s = stateOf(round);
      const ground = round.game.surfaceAt(s.x + s.r * 0.5, s.y);
      if (ground && Math.hypot(ground.vx, ground.vy) > 1) checked = true;
      pinToCenter(round)();
    });
    expect(checked).toBe(true);
  });
});
