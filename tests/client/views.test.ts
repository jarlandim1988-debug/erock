import { expect, test } from 'vitest';
import { MINIGAMES } from '../../src/minigames/catalog.ts';
import { treino } from '../../src/minigames/treino/logic.ts';
import { VIEWS } from '../../src/minigames/views.ts';
import { floorCells } from '../../src/minigames/pista-insana/view.ts';

test('todo minigame do catálogo tem uma view registrada, e não sobra view órfã', () => {
  // O treino do tutorial tem view, mas não entra no sorteio.
  expect(Object.keys(VIEWS).sort()).toEqual([...MINIGAMES, treino].map((m) => m.id).sort());
});

test('o piso desenhado da corrida cobre exatamente o que não é buraco', () => {
  const holes = [{ x: 4, y: 0, w: 2, h: 3 }, { x: 4, y: 5, w: 2, h: 5 }];
  const cells = floorCells(10, 10, holes);
  const area = cells.reduce((sum, c) => sum + c.w * c.h, 0);
  expect(area).toBe(100 - 6 - 10);
  const covered = (x: number, y: number) => cells.filter((c) => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h).length;
  expect(covered(5, 4)).toBe(1); // ponte entre os buracos
  expect(covered(5, 1)).toBe(0);
  expect(covered(5, 9)).toBe(0);
  expect(covered(1, 1)).toBe(1);
});
