import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { pistaInsana, type PistaLayout } from '../../src/minigames/pista-insana/logic.ts';
import { player } from '../helpers/plain-game.ts';
import { advance, ids, playWithBots } from '../helpers/minigame.ts';

const layoutOf = (round: Round) => round.game.layout() as PistaLayout;

describe('Pista Insana', () => {
  test('cair não elimina: devolve ao último ponto de controle', () => {
    const round = new Round(pistaInsana, ids(3), 4);
    const p = player(round, 'p1');
    const second = layoutOf(round).segments[1] as { x: number };
    Object.assign(p, { x: second.x + 3, y: 5, z: -3, status: 'falling' });
    const events = advance(round, 1.2);
    expect(events.some((e) => e.k === 'respawn' && e.id === 'p1')).toBe(true);
    expect(p.status).toBe('active');
    expect(p.x).toBeGreaterThanOrEqual(second.x);
    expect(p.x).toBeLessThan(second.x + 2);
  });

  test('classifica pela ordem de chegada e, para quem não chegou, por quem foi mais longe', () => {
    const round = new Round(pistaInsana, ids(4), 4);
    const { finishX } = layoutOf(round);
    const put = (id: string, x: number) => Object.assign(player(round, id), { x, y: 5.5, vx: 0, vy: 0 });
    put('p3', finishX + 0.1);
    advance(round, 0.1);
    put('p1', finishX + 0.1);
    advance(round, 0.1);
    put('p4', 3.5);
    put('p2', 1.5);
    advance(round, 0.05);
    expect(round.ranking()).toEqual([['p3'], ['p1'], ['p4'], ['p2']]);
  });

  test('a primeira chegada dispara a contagem final para os outros', () => {
    const round = new Round(pistaInsana, ids(3), 4);
    const { finishX } = layoutOf(round);
    Object.assign(player(round, 'p1'), { x: finishX + 0.1, y: 5.5 });
    const events = advance(round, 0.1);
    expect(events.some((e) => e.k === 'finish' && e.id === 'p1' && e.place === 1)).toBe(true);
    expect(round.finished).toBe(false);
    advance(round, 12);
    expect(round.finished).toBe(true);
    expect(round.world.time).toBeLessThan(15);
  });

  test('a pista muda de uma semente para outra', () => {
    const kinds = (seed: number) => layoutOf(new Round(pistaInsana, ids(2), seed)).segments.map((s) => s.kind).join();
    const variety = new Set([1, 2, 3, 4, 5, 6].map(kinds));
    expect(variety.size).toBeGreaterThanOrEqual(4);
  });

  test('bots conseguem completar: a pista é possível em várias sementes', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { events } = playWithBots(pistaInsana, 6, seed);
      expect(events.filter((e) => e.k === 'finish').length, `semente ${seed}`).toBeGreaterThanOrEqual(1);
    }
  });
});
