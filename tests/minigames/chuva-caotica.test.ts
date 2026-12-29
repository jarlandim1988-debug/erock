import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { chuvaCaotica, type ChuvaState } from '../../src/minigames/chuva-caotica/logic.ts';
import { player } from '../helpers/plain-game.ts';
import { advance, ids } from '../helpers/minigame.ts';

const stateOf = (round: Round) => round.game.state() as ChuvaState;

describe('Chuva Caótica', () => {
  test('a sombra avisa antes: ninguém é atingido no primeiro instante', () => {
    const round = new Round(chuvaCaotica, ids(8), 5);
    const early = advance(round, 0.8);
    expect(early.some((e) => e.k === 'hit' || e.k === 'out')).toBe(false);
  });

  test('a primeira pancada tira uma vida; a segunda elimina', () => {
    const round = new Round(chuvaCaotica, ids(2), 5);
    const p = player(round, 'p1');
    const lives: string[] = [stateOf(round).lives.p1 as string];
    // Fica parado sob a chuva até sair; o outro é mantido fora de perigo.
    advance(round, 70, () => {
      Object.assign(player(round, 'p2'), { z: 30, vz: 0 });
      if (p.status === 'active' && p.stun === 0) Object.assign(p, { x: 10, y: 6 });
      const now = stateOf(round).lives.p1 as string;
      if (now !== lives.at(-1)) lives.push(now);
    });
    expect(lives).toEqual(['2', '1', '0']);
    expect(p.status).toBe('out');
  });

  test('depois da pancada há um respiro sem tomar outra', () => {
    const round = new Round(chuvaCaotica, ids(8), 9);
    const lastHit = new Map<string, number>();
    advance(round, 40, () => {
      for (const p of round.world.players) {
        const life = stateOf(round).lives[p.id] as string;
        const key = `${p.id}:${life}`;
        if (!lastHit.has(key)) lastHit.set(key, round.world.time);
      }
    });
    for (const p of round.world.players) {
      const first = lastHit.get(`${p.id}:1`);
      const second = lastHit.get(`${p.id}:0`);
      if (first !== undefined && second !== undefined) expect(second - first).toBeGreaterThan(1);
    }
  });

  test('o ritmo aumenta: cai muito mais coisa no fim do que no começo', () => {
    const round = new Round(chuvaCaotica, ids(2), 5);
    const seen = new Set<number>();
    const lift = () => {
      round.world.players.forEach((p) => Object.assign(p, { z: 30, vz: 0 }));
      stateOf(round).hazards.forEach((h) => seen.add(h.id));
    };
    advance(round, 10, lift);
    const firstTen = seen.size;
    advance(round, 25, lift);
    const before = seen.size;
    advance(round, 10, lift);
    expect(seen.size - before).toBeGreaterThan(firstTen * 2);
  });
});
