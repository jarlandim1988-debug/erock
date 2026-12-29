import { describe, expect, test } from 'vitest';
import { Rng } from '../../src/core/lib/rng.ts';
import { buildPlaylist } from '../../src/core/match/rotation.ts';

const pool = ['a', 'b', 'c', 'd', 'e'];

describe('rotação de minigames', () => {
  test('joga todos antes de repetir qualquer um', () => {
    for (let seed = 0; seed < 20; seed++) {
      expect(new Set(buildPlaylist(pool, 5, new Rng(seed))).size).toBe(5);
    }
  });

  test('nunca repete o mesmo em duas rodadas seguidas, nem na virada do sorteio', () => {
    for (let seed = 0; seed < 50; seed++) {
      const list = buildPlaylist(pool, 15, new Rng(seed));
      expect(list).toHaveLength(15);
      list.slice(1).forEach((id, i) => expect(id).not.toBe(list[i]));
    }
  });

  test('com um único minigame, repete em vez de travar', () => {
    expect(buildPlaylist(['a'], 3, new Rng(1))).toEqual(['a', 'a', 'a']);
  });
});
