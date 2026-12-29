import { describe, expect, test } from 'vitest';
import { Round } from '../../src/core/minigame/round.ts';
import { treino } from '../../src/minigames/treino/logic.ts';
import { advance } from '../helpers/minigame.ts';
import { hold, player, press } from '../helpers/plain-game.ts';

describe('Treino (tutorial)', () => {
  test('uma boa investida derruba o João-bobo: a última lição é possível', () => {
    const round = new Round(treino, ['eu', 'joao'], 1);
    const me = player(round, 'eu');
    Object.assign(me, { x: 9, y: 4.5 });
    hold(me, 1, 0);
    press(me);
    const events = advance(round, 1.5);
    expect(events.some((e) => e.k === 'fall' && e.id === 'joao')).toBe(true);
  });

  test('quem cai volta para a plataforma, sem perder', () => {
    const round = new Round(treino, ['eu', 'joao'], 1);
    const me = player(round, 'eu');
    Object.assign(me, { x: -3 });
    advance(round, 3);
    expect(me.status).toBe('active');
    expect(me.x).toBeGreaterThan(0);
    expect(round.finished).toBe(false);
  });
});
