import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { bombaCaotica, type BombaState } from '../../src/minigames/bomba-caotica/logic.ts';
import { player } from '../helpers/plain-game.ts';
import { advance, ids } from '../helpers/minigame.ts';

const stateOf = (round: Round) => round.game.state() as BombaState;
const holders = (round: Round): string[] => stateOf(round).bombs.map((b) => b.holder);

/** Avança até existir bomba na arena. */
const untilBomb = (round: Round) => {
  for (let i = 0; i < 200 && holders(round).length === 0; i++) advance(round, 1 / 60);
  expect(holders(round).length).toBeGreaterThan(0);
};

const other = (round: Round, id: string) => {
  const found = round.world.players.find((p) => p.id !== id && p.status === 'active');
  if (!found) throw new Error('não sobrou ninguém');
  return found;
};

describe('Bomba Caótica', () => {
  test('quem está com a bomba quando o tempo acaba é eliminado, e só ele', () => {
    const round = new Round(bombaCaotica, ids(4), 3);
    untilBomb(round);
    const victim = holders(round)[0] as string;
    const events = advance(round, 14);
    const outs = events.filter((e) => e.k === 'out');
    expect(outs[0]).toMatchObject({ id: victim, how: 'bomb' });
    expect(events.some((e) => e.k === 'boom')).toBe(true);
  });

  test('encostar em alguém passa a bomba, e ela não volta no mesmo instante', () => {
    const round = new Round(bombaCaotica, ids(3), 3);
    untilBomb(round);
    advance(round, 0.6);
    const giver = player(round, holders(round)[0] as string);
    const receiver = other(round, giver.id);
    Object.assign(receiver, { x: giver.x + 1, y: giver.y, vx: 0, vy: 0 });
    advance(round, 0.05);
    expect(holders(round)).toEqual([receiver.id]);
    Object.assign(receiver, { x: giver.x + 1, y: giver.y, vx: 0, vy: 0 });
    advance(round, 0.1);
    expect(holders(round)).toEqual([receiver.id]);
  });

  test('sala cheia começa com duas bombas; duelo final, com uma', () => {
    const full = new Round(bombaCaotica, ids(8), 3);
    untilBomb(full);
    expect(holders(full)).toHaveLength(2);
    const small = new Round(bombaCaotica, ids(3), 3);
    untilBomb(small);
    expect(holders(small)).toHaveLength(1);
  });

  test('depois da primeira explosão a velocidade do jogo varia', () => {
    const round = new Round(bombaCaotica, ids(8), 3);
    const seen = new Set<string>();
    advance(round, 45, () => {
      seen.add(stateOf(round).mode);
    });
    expect(seen.has('normal')).toBe(true);
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });

  test('quem carrega a bomba corre um pouco mais que os outros', () => {
    const round = new Round(bombaCaotica, ids(3), 3);
    untilBomb(round);
    const holder = player(round, holders(round)[0] as string);
    expect(holder.pace).toBeGreaterThan(other(round, holder.id).pace);
  });
});
