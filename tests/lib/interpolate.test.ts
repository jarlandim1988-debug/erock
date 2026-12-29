import { describe, expect, test } from 'vitest';
import { interpolate } from '../../src/core/lib/interpolate.ts';

describe('interpolate', () => {
  test('números são misturados na proporção pedida', () => {
    expect(interpolate({ x: 0, y: 10 }, { x: 10, y: 20 }, 0.25)).toEqual({ x: 2.5, y: 12.5 });
  });

  test('textos e booleanos usam sempre o valor mais novo', () => {
    expect(interpolate({ s: 'a', on: false }, { s: 'b', on: true }, 0.1)).toEqual({ s: 'b', on: true });
  });

  test('listas de objetos com id são casadas pelo id, não pela posição', () => {
    const before = [
      { id: 1, x: 0 },
      { id: 2, x: 100 },
    ];
    const after = [{ id: 2, x: 200 }];
    expect(interpolate(before, after, 0.5)).toEqual([{ id: 2, x: 150 }]);
  });

  test('objeto que acabou de nascer aparece já na posição nova', () => {
    expect(interpolate([{ id: 1, x: 0 }], [{ id: 1, x: 2 }, { id: 9, x: 7 }], 0.5)).toEqual([
      { id: 1, x: 1 },
      { id: 9, x: 7 },
    ]);
  });

  test('listas simples do mesmo tamanho são misturadas; de tamanho diferente, vale a nova', () => {
    expect(interpolate([0, 10], [10, 20], 0.5)).toEqual([5, 15]);
    expect(interpolate([0], [10, 20], 0.5)).toEqual([10, 20]);
  });

  test('null de um lado só não quebra', () => {
    expect(interpolate({ dono: null }, { dono: 3 }, 0.5)).toEqual({ dono: 3 });
    expect(interpolate({ dono: 3 }, { dono: null }, 0.5)).toEqual({ dono: null });
  });
});
