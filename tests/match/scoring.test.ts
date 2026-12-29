import { describe, expect, test } from 'vitest';
import { scoreRound, standings } from '../../src/core/match/scoring.ts';

describe('pontos da rodada', () => {
  test('quanto melhor a colocação, mais pontos', () => {
    expect(scoreRound([['a'], ['b'], ['c']], 1)).toEqual([
      { id: 'a', place: 1, points: 10 },
      { id: 'b', place: 2, points: 7 },
      { id: 'c', place: 3, points: 5 },
    ]);
  });

  test('empate divide a colocação e pula a seguinte, como no pódio olímpico', () => {
    expect(scoreRound([['a', 'b'], ['c']], 1)).toEqual([
      { id: 'a', place: 1, points: 10 },
      { id: 'b', place: 1, points: 10 },
      { id: 'c', place: 3, points: 5 },
    ]);
  });

  test('rodada em dobro multiplica tudo', () => {
    expect(scoreRound([['a'], ['b']], 2).map((r) => r.points)).toEqual([20, 14]);
  });

  test('sala cheia: o último não pontua e ninguém fica negativo', () => {
    const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => [id]);
    const points = scoreRound(eight, 1).map((r) => r.points);
    expect(points[7]).toBe(0);
    expect([...points].sort((x, y) => y - x)).toEqual(points);
  });
});

describe('classificação geral', () => {
  test('ordena por pontos e desempata por rodadas vencidas', () => {
    const table = standings({ a: 20, b: 30, c: 20 }, { a: 1, b: 0, c: 2 });
    expect(table).toEqual([
      { id: 'b', place: 1, points: 30 },
      { id: 'c', place: 2, points: 20 },
      { id: 'a', place: 3, points: 20 },
    ]);
  });

  test('empate total divide o lugar no pódio', () => {
    expect(standings({ a: 10, b: 10 }, { a: 1, b: 1 }).map((r) => r.place)).toEqual([1, 1]);
  });
});
